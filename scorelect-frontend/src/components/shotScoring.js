// src/components/shotScoring.js
// One set of scoring rules for Player Data, Team Trends and Team Details,
// so the same shots always give the same numbers on every page.
//
// GAA 2025 scoring rules:
// - Goal (under crossbar) = 3 points
// - Point from inside the 40m arc = 1 point
// - Point from outside the 40m arc = 2 points (the arc stops at the 20m line)
// - 45s are always 1 point
import { doc, getDoc, getDocs, collection } from 'firebase/firestore';
import { firestore } from '../firebase';
import { calculateXP, calculateXG } from './Model2026';
import EXAMPLE from './example_games.json';

export const DEFAULT_USER_ID = 'w9ZkqaYVM3dKSqqjWHLDVyh5sVg2';
export const PUBLIC_CONFIG_PATH = 'config/publicDataset';

export const GOAL_X = 145;
export const GOAL_Y = 44;
export const MIDLINE_X = 72.5;
export const ARC_DISTANCE_METERS = 40;
export const ARC_CUTOFF = 20;

const MISS_REGEX = /miss|wide|short|blocked|post/;
const POINT_SCORE_ACTIONS = ['point', 'free', 'fortyfive', '45', 'offensive mark', 'mark'];

/* ---------- small helpers ---------- */
export const actionOf = (shot) => String(shot?.action || '').toLowerCase().trim();
export const playerNameOf = (shot) => String(shot?.playerName ?? '').trim() || 'Unknown';
export const teamOf = (shot) => shot?.team || 'Unknown';

// Placed balls: frees, 45s, penalties and marks — any outcome
export const isPlacedBall = (act) => /free|fortyfive|\b45\b|penalty|pen miss|mark/.test(act);

// A game saved without a name is known by its id, which can start with the owner's account id
// ("abc123/bective_blackhall_..."). Drop that part so it's never shown or counted as a team.
export const cleanGameName = (name) => String(name || '').split('/').pop();

export function getMatchTeams(gameName = '') {
  const name = cleanGameName(gameName);
  const parts = name.split('_');
  return parts.length >= 2 ? `${parts[0]}_${parts[1]}` : name;
}

// One "game" = the two teams + the match date (same rule Player Data uses to count games)
export const matchKey = (shot) => `${getMatchTeams(shot.gameName || '')}__${shot.matchDate || ''}`;

const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const titleCase = (s) => String(s || '').replace(/\b\w/g, c => c.toUpperCase());

export function formatFixture(raw = '') {
  return String(raw).split('_').filter(Boolean).map(titleCase).join(' v ');
}

// The other team in a game name like "kerry_dublin_championship_2025-07-27"
export function opponentOf(gameName, team) {
  const [a, b] = cleanGameName(gameName).split('_');
  const t = squash(team);
  if (a && b) {
    if (squash(a) === t && squash(b) !== t) return titleCase(b);
    if (squash(b) === t && squash(a) !== t) return titleCase(a);
  }
  return formatFixture(getMatchTeams(gameName || '')) || 'Unknown';
}

/* ---------- filters (same as Player Data) ---------- */
export function matchesYear(shot, year) {
  if (!year || year === 'All') return true;
  return !!shot.matchDate && new Date(shot.matchDate).getFullYear().toString() === String(year);
}

export function matchesShotType(shot, shotType) {
  if (!shotType || shotType === 'all') return true;
  const placed = isPlacedBall(actionOf(shot));
  return shotType === 'placed' ? placed : !placed;
}

/* ---------- one shot ---------- */
// Distance to the nearer goal, and how far up the pitch from that end line
export function shotGeometry(shot) {
  const x = parseFloat(shot.x) || 0;
  const y = parseFloat(shot.y) || 0;
  const goalX = x <= MIDLINE_X ? 0 : GOAL_X;
  const dx = x - goalX;
  const dy = y - GOAL_Y;
  return {
    dist: Math.sqrt(dx * dx + dy * dy),
    fromEndline: x <= MIDLINE_X ? x : GOAL_X - x,
  };
}

export function evaluateShot(shot, calibrationModel) {
  const act = actionOf(shot);
  const typeLower = String(shot.type || '').toLowerCase();
  const { dist, fromEndline } = shotGeometry(shot);

  const isMiss = MISS_REGEX.test(act);
  const isGoalAttempt = act.includes('goal') || act === 'pen miss' || typeLower === 'goal' || typeLower === 'saved';
  const isFortyFive = act.includes('45') || act.includes('fortyfive');
  const twoPtZone = !isFortyFive && dist >= ARC_DISTANCE_METERS && fromEndline >= ARC_CUTOFF;

  // Expected values: every attempt contributes
  let xG = 0;
  let xP = 0;
  if (isGoalAttempt) {
    xG = Number(calculateXG(shot, null, calibrationModel)) || 0;
  } else {
    xP = (Number(calculateXP(shot, null, calibrationModel)) || 0) * (twoPtZone ? 2 : 1);
  }

  // Actual outcome
  let goals = 0;
  let points = 0;
  let scored = false;
  let miss = false;
  if (!isMiss && (act === 'goal' || act === 'penalty goal')) {
    goals = 1;
    scored = true;
  } else if (!isMiss && POINT_SCORE_ACTIONS.includes(act)) {
    points = twoPtZone ? 2 : 1;
    scored = true;
  } else if (isMiss) {
    miss = true;
  }

  return {
    act, dist, fromEndline, twoPtZone,
    isMiss, isGoalAttempt, isPlaced: isPlacedBall(act),
    xG, xP, goals, points, scored, miss,
    twoPointer: points === 2,
    onePointer: points === 1,
    value: goals * 3 + points,
  };
}

/* ---------- totals ---------- */
export function emptyTotals() {
  return {
    totalShots: 0, goals: 0, points: 0, xGoals: 0, xPoints: 0,
    twoPointers: 0, onePointers: 0, misses: 0, scored: 0, distAcc: 0,
  };
}

export function addToTotals(t, ev) {
  t.totalShots += 1;
  t.goals += ev.goals;
  t.points += ev.points;
  t.xGoals += ev.xG;
  t.xPoints += ev.xP;
  if (ev.twoPointer) t.twoPointers += 1;
  if (ev.onePointer) t.onePointers += 1;
  if (ev.miss) t.misses += 1;
  if (ev.scored) t.scored += 1;
  t.distAcc += ev.dist;
  return t;
}

export function finishTotals(t, games = 0) {
  const score = t.goals * 3 + t.points;
  const xScore = t.xPoints + t.xGoals * 3;
  return {
    ...t,
    games,
    score,
    xScore,
    diff: score - xScore,
    avgDist: t.totalShots > 0 ? t.distAcc / t.totalShots : 0,
    accuracy: t.totalShots > 0 ? (t.scored / t.totalShots) * 100 : 0,
  };
}

// Totals for any list of shots, counting games the same way Player Data does
export function totalsFor(shots, calibrationModel) {
  const t = emptyTotals();
  const games = new Set();
  shots.forEach(s => {
    games.add(matchKey(s));
    addToTotals(t, evaluateShot(s, calibrationModel));
  });
  return finishTotals(t, games.size);
}

/* ---------- loading ---------- */
// Which user's games, and which games: whatever Player Data passed, else the public dataset
export async function resolveSource({ userId, gameIds }) {
  let uid = userId;
  if (!uid) {
    const cfg = await getDoc(doc(firestore, PUBLIC_CONFIG_PATH));
    uid = (cfg.exists() && cfg.data().userId) || DEFAULT_USER_ID;
  }
  let ids = gameIds;
  if (!ids || ids.length === 0) {
    const snap = await getDocs(collection(firestore, `savedGames/${uid}/games`));
    ids = snap.docs.map(d => d.id);
  }
  return { userId: uid, gameIds: ids };
}

// Loads every game at the same time and flattens the shots (same fields as Player Data)
// The example season's games ("example/..." ids) ship with the app, so they aren't read from the database
const exampleGame = (id) => EXAMPLE.games.find((g) => g.gameId === id);

// Club games use "ownerUid/gameId" ids, because a club's games can come from more than one analyst
export async function loadShots(userId, gameIds) {
  const snaps = await Promise.all(
    gameIds.map(id => {
      const example = exampleGame(id);
      if (example) return { exists: () => true, data: () => example };
      const [owner, docId] = String(id).includes('/') ? String(id).split('/') : [userId, id];
      return getDoc(doc(firestore, `savedGames/${owner}/games`, docId));
    })
  );
  const shots = [];
  snaps.forEach((snap, i) => {
    if (!snap.exists()) return;
    const gameId = gameIds[i];
    const data = snap.data();
    const gd = data.gameData || [];
    const arr = Array.isArray(gd) ? gd : Object.values(gd);
    arr.forEach(shot => shots.push({
      ...shot,
      _gameId: gameId,
      gameId,
      gameName: data.gameName || cleanGameName(gameId),
      matchDate: shot.matchDate || data.matchDate || null,
    }));
  });
  return shots;
}
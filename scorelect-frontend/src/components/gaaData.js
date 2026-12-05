// src/components/gaaData.js
// Shared GAA data helpers: load saved/shared datasets, turn games into scored shots,
// and total them. Used by GAA Analysis and Home so the numbers always match.
import { doc, getDoc } from 'firebase/firestore';
import { firestore } from '../firebase';
import {
  evaluateShot, emptyTotals, addToTotals, finishTotals, matchKey,
  getMatchTeams, playerNameOf, teamOf,
} from './shotScoring';

export const PITCH_W = 145;
export const PITCH_H = 88;
export const HALF = PITCH_W / 2;
const LOAD_BATCH = 6; // games loaded at the same time
// Fields that may hold the account a shared dataset belongs to
const OWNER_KEYS = ['ownerId', 'ownerUid', 'owner', 'userId', 'uid', 'sharedBy', 'sharedFrom', 'sourceUserId', 'createdBy'];

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
export const scoreLine = (t) => `${t.goals}-${String(t.points).padStart(2, '0')}`;
export const madeOf = (made, att) => `${made}/${att}`;
export const madeWithPct = (made, att) => `${made}/${att} (${att ? Math.round((made / att) * 100) : 0}%)`;

// Saved game names look like "Bective_OmahonysCH_2nd_Championship_2026_09_05".
// Split them into the two teams, the extra words and the date.
export function parseGameName(gameName = '') {
  const raw = String(gameName || '').trim();
  if (!raw.includes('_')) return { teams: [], extra: '', date: null, raw };
  let parts = raw.split('_').filter(Boolean);
  let date = null;
  const n = parts.length;
  if (n >= 3 && /^\d{4}$/.test(parts[n - 3]) && /^\d{1,2}$/.test(parts[n - 2]) && /^\d{1,2}$/.test(parts[n - 1])) {
    date = new Date(Number(parts[n - 3]), Number(parts[n - 2]) - 1, Number(parts[n - 1]));
    parts = parts.slice(0, -3);
  } else if (n >= 1 && /^\d{4}-\d{2}-\d{2}$/.test(parts[n - 1])) {
    date = new Date(`${parts[n - 1]}T12:00:00`);
    parts = parts.slice(0, -1);
  }
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  // "OmahonysCH" -> "Omahonys" (drops a short code stuck on the end of a team name)
  const team = (t) => cap(t.replace(/([a-z])[A-Z]{2,3}$/, '$1'));
  return {
    teams: parts.slice(0, 2).map(team),
    extra: parts.slice(2).map(cap).join(' '),
    date: date && !Number.isNaN(date.getTime()) ? date : null,
    raw,
  };
}

// "Bective v Omahonys 2nd Championship 05/09/2026"
export function gameTitle(gameName, matchDate, { withDate = true } = {}) {
  const p = parseGameName(gameName);
  if (!p.teams.length) return p.raw;
  let d = matchDate ? new Date(matchDate) : null;
  if (!d || Number.isNaN(d.getTime())) d = p.date;
  const out = [p.teams.join(' v ')];
  if (p.extra) out.push(p.extra);
  if (withDate && d) out.push(d.toLocaleDateString('en-IE', { day: '2-digit', month: '2-digit', year: 'numeric' }));
  return out.join(' ');
}

// Name shown in lists where the date is shown separately
export function fixtureName(gameName = '') {
  return gameTitle(gameName, null, { withDate: false });
}

export function markerKind(ev) {
  if (ev.goals) return 'goal';
  if (ev.points) return 'point';
  if (ev.act.includes('block')) return 'blocked';
  return 'miss';
}

export function gameLabel(g) {
  return gameTitle(g.name || g.id, g.date);
}

// Every shot gets: scoring (shared rules), one-side position for the map, match info
export function normaliseGames(games = [], calibrationModel) {
  const shots = [];
  games.forEach((g, gi) => {
    const gameId = g.gameId || g.gameName || `game-${gi + 1}`;
    const gameName = g.gameName || gameId;
    const isVideo = g.analysisType === 'video';
    const raw = Array.isArray(g.gameData) ? g.gameData : Object.values(g.gameData || {});
    raw.forEach((s, si) => {
      if (!s || typeof s !== 'object') return;
      let x = num(s.x);
      let y = num(s.y);
      const noPos = x === null || y === null;
      x = x ?? 0;
      y = y ?? 0;
      if (isVideo && !noPos) {
        // Video tags are stored as percentages of the frame
        x = (x / 100) * PITCH_W;
        y = (y / 100) * PITCH_H;
      }
      const shot = {
        ...s,
        x, y,
        gameId,
        gameName,
        matchDate: s.matchDate || g.matchDate || null,
        team: teamOf(s),
        playerName: playerNameOf(s),
      };
      const ev = evaluateShot(shot, calibrationModel);
      const left = x <= HALF;
      const screenY = isVideo ? y : PITCH_H - y;
      shots.push({
        ...shot,
        ev,
        kind: markerKind(ev),
        matchTeams: getMatchTeams(gameName),
        fx: left ? x : PITCH_W - x, // metres out from the end line
        // Across the pitch, as drawn on screen. The tagging pitch saves y with 0 at the
        // bottom (it draws pitchHeight - y), so flip it to match; video tags are already
        // top-down. Right-half shots are then turned round so every shot faces the left goal.
        fy: left ? screenY : PITCH_H - screenY,
        _noPos: noPos,
        _id: `${gameId}#${si}`,
      });
    });
  });
  return shots;
}

export function filterShots(shots, f, use = ['matchTeams', 'game', 'team', 'player', 'action']) {
  return shots.filter((s) =>
    (!use.includes('matchTeams') || !f.matchTeams || s.matchTeams === f.matchTeams) &&
    (!use.includes('game') || !f.game || s.gameId === f.game) &&
    (!use.includes('team') || !f.team || s.team === f.team) &&
    (!use.includes('player') || !f.player || s.playerName === f.player) &&
    (!use.includes('action') || !f.action || s.action === f.action)
  );
}

// Totals (shared rules) plus attempts / scored for 2-pointers and placed balls
export function statsFor(shots) {
  const t = emptyTotals();
  const games = new Set();
  const x = { twoAtt: 0, twoMade: 0, freeAtt: 0, freeMade: 0, markAtt: 0, markMade: 0, ffAtt: 0, ffMade: 0 };
  shots.forEach((s) => {
    const ev = s.ev;
    games.add(matchKey(s));
    addToTotals(t, ev);
    if (ev.twoPtZone && !ev.isGoalAttempt) {
      x.twoAtt += 1;
      if (ev.twoPointer) x.twoMade += 1;
    }
    const is45 = ev.act.includes('45') || ev.act.includes('fortyfive');
    if (is45) { x.ffAtt += 1; if (ev.scored) x.ffMade += 1; }
    else if (ev.act.includes('free')) { x.freeAtt += 1; if (ev.scored) x.freeMade += 1; }
    else if (ev.act.includes('mark')) { x.markAtt += 1; if (ev.scored) x.markMade += 1; }
  });
  return { ...finishTotals(t, games.size), ...x };
}

export function groupStats(shots, keyFn) {
  const groups = new Map();
  shots.forEach((s) => {
    const k = keyFn(s);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  });
  return groups;
}

/* ---------- loading saved and shared games ---------- */
export const hasShots = (g) => !!g && (Array.isArray(g.gameData) ? g.gameData.length > 0 : !!g.gameData && Object.keys(g.gameData).length > 0);

export function ownerOf(...objs) {
  for (const o of objs) {
    if (!o) continue;
    for (const k of OWNER_KEYS) {
      const v = o[k];
      if (typeof v === 'string' && v.length >= 10) return v;
    }
  }
  return null;
}

// One game: your own saved games first, then the owner's saved games (shared datasets),
// then whatever came with the dataset list
export async function loadOneGame(g, ds, fetchFullGameData) {
  const id = g.docId || g.gameId || g.gameName;
  let lastError = null;
  // Club games already carry their shots
  if (!fetchFullGameData && hasShots(g)) return g;
  if (fetchFullGameData) {
    try {
      const full = await fetchFullGameData(id);
      if (hasShots(full)) return full;
    } catch (e) { lastError = e; }
  }
  const owner = ownerOf(g, ds);
  if (owner && id) {
    try {
      const snap = await getDoc(doc(firestore, `savedGames/${owner}/games`, id));
      if (snap.exists() && hasShots(snap.data())) return { gameId: id, ...snap.data() };
    } catch (e) { lastError = e; }
  }
  if (hasShots(g)) return g;
  throw lastError || new Error(`Game ${id} not found`);
}

export async function loadDatasetGames(ds, fetchFullGameData, isCancelled) {
  const list = ds.games || [];
  const games = [];
  const failed = [];
  for (let i = 0; i < list.length; i += LOAD_BATCH) {
    if (isCancelled()) return { games, failed };
    const batch = list.slice(i, i + LOAD_BATCH);
    // eslint-disable-next-line no-await-in-loop
    const results = await Promise.allSettled(batch.map((g) => loadOneGame(g, ds, fetchFullGameData)));
    results.forEach((r, j) => {
      const g = batch[j];
      if (r.status !== 'fulfilled') {
        failed.push(g.gameName || g.gameId);
        console.warn('[GAA dashboard] could not load game', g.gameId || g.gameName, r.reason);
        return;
      }
      const full = r.value;
      games.push({
        ...g,
        ...full,
        gameId: full.gameId || g.gameId || full.gameName || g.gameName,
        gameName: full.gameName || g.gameName,
        matchDate: full.matchDate || g.matchDate,
        analysisType: full.analysisType || g.analysisType || 'pitch',
      });
    });
  }
  return { games, failed };
}


// Shots from a saved game in the shape the pitch page expects (used by Saved Games and Home)
export function toPitchCoords(gameData) {
  const list = Array.isArray(gameData) ? gameData : Object.values(gameData || {});
  return list.map((item) => {
    let positionType = 'forward';
    if (typeof item.position === 'string') positionType = item.position;
    else if (item.position && item.position.type) positionType = item.position.type;
    let x = 50;
    let y = 50;
    if (item.x !== undefined && item.y !== undefined) {
      x = item.x; y = item.y;
    } else if (item.position && typeof item.position === 'object') {
      x = item.position.x || 50; y = item.position.y || 50;
    }
    return {
      ...item,
      action: item.action || 'point',
      team: item.team || 'Unknown',
      playerName: item.playerName || item.player || '',
      player: item.player || item.playerNumber || '',
      position: positionType,
      pressure: item.pressure || '0',
      foot: item.foot || 'Right',
      minute: item.minute || '',
      x,
      y,
      type: item.type || item.action || 'point',
      from: item.from || null,
      to: item.to || null,
    };
  });
}
// src/components/gameTools.js
// Rename saved games and join games (e.g. two halves) into one.
//
// Games live at savedGames/{uid}/games/{docId}; the doc id is usually the game name.
// Renaming writes the game under the new name and removes the old doc, so every
// page that looks games up by name keeps working.
//
// Joining puts the shots of several games into one game. Teams swap ends at half
// time, so for each later part we look at which end each team shot at and turn
// that team's shots around (180°) if it differs from the first part.
import { doc, getDoc, setDoc, deleteDoc } from 'firebase/firestore';
import { firestore } from '../firebase';

const PITCH = { w: 145, h: 88 };
const VIDEO = { w: 100, h: 100 }; // video tags are stored as percentages

const sizeOf = (g) => (g && g.analysisType === 'video' ? VIDEO : PITCH);
const shotsOf = (g) => (Array.isArray(g?.gameData) ? g.gameData : Object.values(g?.gameData || {}));
const num = (v) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) ? n : null;
};

/* ---------------- names ---------------- */

// Firestore ids can't contain '/', and we keep them tidy
export function safeDocId(name) {
  return String(name || '').trim().replace(/\//g, '-').replace(/\s+/g, ' ').slice(0, 140);
}

const HALF_PATTERNS = [
  { re: /[\s_-]*(1st|first)([\s_-]*half)?$/i, half: 1 },
  { re: /[\s_-]*(2nd|second)([\s_-]*half)?$/i, half: 2 },
  { re: /[\s_-]*h([12])$/i, half: null },
  { re: /[\s_-]*(half|pt|part)[\s_-]*([12])$/i, half: null },
];

// 1 or 2 if the name says which half it is, otherwise null
export function halfOf(name) {
  const s = String(name || '').trim();
  for (const p of HALF_PATTERNS) {
    const m = s.match(p.re);
    if (m) return p.half || Number(m[m.length - 1]);
  }
  return null;
}

export function stripHalf(name) {
  let s = String(name || '').trim();
  HALF_PATTERNS.forEach((p) => { s = s.replace(p.re, ''); });
  return s.replace(/[\s_-]+$/, '');
}

// bective_v_omahonysCH_1st + bective_v_omahonysCH_2nd -> bective_v_omahonysCH
export function suggestJoinedName(names) {
  const bases = names.map(stripHalf).filter(Boolean);
  if (!bases.length) return '';
  // if the names differ, start from the first game's name
  return bases[0];
}

// Halves first by the name (1st/2nd, h1/h2), then by date, then by the order picked
export function orderParts(games) {
  return games
    .map((g, i) => ({ g, i, h: halfOf(g.gameName), d: g.matchDate ? new Date(g.matchDate).getTime() || 0 : 0 }))
    .sort((a, b) => ((a.h || 9) - (b.h || 9)) || (a.d - b.d) || (a.i - b.i))
    .map((p) => p.g);
}

/* ---------------- joining the shots ---------------- */

function rotate(shot, size) {
  const out = { ...shot };
  const x = num(shot.x);
  const y = num(shot.y);
  if (x !== null) out.x = size.w - x;
  if (y !== null) out.y = size.h - y;
  if (shot.position && typeof shot.position === 'object') {
    const px = num(shot.position.x);
    const py = num(shot.position.y);
    out.position = { ...shot.position, ...(px !== null ? { x: size.w - px } : {}), ...(py !== null ? { y: size.h - py } : {}) };
  }
  return out;
}

// Which end a team shot at in one game: 'right', 'left' or null when unclear
function endsByTeam(shots, size) {
  const tally = new Map();
  shots.forEach((s) => {
    const x = num(s.x);
    if (x === null) return;
    const team = s.team || 'Unknown';
    const t = tally.get(team) || { right: 0, n: 0 };
    t.n += 1;
    if (x > size.w / 2) t.right += 1;
    tally.set(team, t);
  });
  const out = new Map();
  tally.forEach((t, team) => {
    const share = t.right / t.n;
    let end = null;
    if (t.n >= 2 && share >= 0.65) end = 'right';
    else if (t.n >= 2 && share <= 0.35) end = 'left';
    else if (t.n === 1) end = share === 1 ? 'right' : 'left';
    out.set(team, { end, n: t.n, sure: t.n >= 2 && end !== null });
  });
  return out;
}

/**
 * parts: full games in order (first half first).
 * Returns { shots, notes, teams } where notes says what was turned around.
 */
export function alignParts(parts) {
  if (!parts.length) return { shots: [], notes: [], teams: [] };
  const size = sizeOf(parts[0]);
  const home = new Map(); // team -> end in the first part they appear in (the reference)
  const shots = [];
  const notes = [];
  const teamCount = new Map();

  parts.forEach((g, pi) => {
    const list = shotsOf(g);
    const ends = endsByTeam(list, size);

    // decide per team; teams with too few shots follow the rest of this part
    const decisions = new Map();
    const sureVotes = [];
    ends.forEach((info, team) => {
      if (!home.has(team) || !info.end) return;
      const flip = info.end !== home.get(team);
      if (info.sure) sureVotes.push(flip);
      decisions.set(team, flip);
    });
    const partFlip = sureVotes.length ? sureVotes.filter(Boolean).length > sureVotes.length / 2 : false;
    ends.forEach((info, team) => {
      if (!home.has(team)) {
        // first time we see this team: its end (after any flip of this part) is the reference
        const flip = pi === 0 ? false : partFlip;
        decisions.set(team, flip);
        const end = info.end || 'left';
        home.set(team, flip ? (end === 'right' ? 'left' : 'right') : end);
      } else if (!info.sure) {
        decisions.set(team, partFlip);
      }
    });

    const turned = [];
    list.forEach((s) => {
      const team = s.team || 'Unknown';
      const flip = !!decisions.get(team);
      const shot = flip ? rotate(s, size) : { ...s };
      if (shot.half === undefined || shot.half === null || shot.half === '') shot.half = pi + 1;
      shot.joinedFrom = g.gameName || '';
      shots.push(shot);
      teamCount.set(team, (teamCount.get(team) || 0) + 1);
      if (flip && !turned.includes(team)) turned.push(team);
    });
    if (pi > 0) notes.push({ part: pi + 1, name: g.gameName, turned, shots: list.length });
  });

  const teams = [...teamCount.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n, end: home.get(name) }));
  return { shots, notes, teams };
}

/* ---------------- Firestore ---------------- */

const gameRef = (uid, id) => doc(firestore, `savedGames/${uid}/games`, id);

async function readDoc(uid, game) {
  const ids = [game.docId, game.gameId, game.gameName].filter(Boolean);
  for (const id of ids) {
    // eslint-disable-next-line no-await-in-loop
    const snap = await getDoc(gameRef(uid, id));
    if (snap.exists()) return { id, data: snap.data() };
  }
  throw new Error(`Couldn't find "${game.gameName}" in your saved games.`);
}

async function assertFree(uid, id) {
  const snap = await getDoc(gameRef(uid, id));
  if (snap.exists()) throw new Error('You already have a game with that name. Pick another name.');
}

const withName = (shots, name) => shots.map((s) => (s && s.gameName !== undefined ? { ...s, gameName: name } : s));

export async function renameGame(uid, game, newName) {
  const name = String(newName || '').trim();
  if (!uid) throw new Error('Please sign in again.');
  if (!name) throw new Error('Give the game a name.');
  const { id, data } = await readDoc(uid, game);
  const newId = safeDocId(name);
  if (newId === id) {
    await setDoc(gameRef(uid, id), { gameName: name, gameData: withName(shotsOf(data), name) }, { merge: true });
    return { id, name };
  }
  await assertFree(uid, newId);
  await setDoc(gameRef(uid, newId), {
    ...data,
    gameName: name,
    gameData: withName(shotsOf(data), name),
    renamedFrom: data.gameName || id,
    renamedAt: new Date().toISOString(),
  });
  await deleteDoc(gameRef(uid, id));
  return { id: newId, oldId: id, name };
}

/**
 * games: the games to join, in order. Each is a list entry (gameName / gameId / docId).
 * Reads them fresh from Firestore, joins them, writes the new game, and removes the
 * originals if removeOriginals is true.
 */
export async function joinGames(uid, games, { name, datasetName, removeOriginals }) {
  const title = String(name || '').trim();
  if (!uid) throw new Error('Please sign in again.');
  if (games.length < 2) throw new Error('Pick at least two games to join.');
  if (!title) throw new Error('Give the joined game a name.');

  const docs = [];
  for (const g of games) {
    // eslint-disable-next-line no-await-in-loop
    docs.push(await readDoc(uid, g));
  }
  const types = new Set(docs.map((d) => d.data.analysisType === 'video' ? 'video' : 'pitch'));
  if (types.size > 1) throw new Error('A video game and a pitch game can’t be joined.');

  const parts = docs.map((d) => ({ ...d.data, gameName: d.data.gameName || d.id }));
  const { shots } = alignParts(parts);

  const newId = safeDocId(title);
  const oldIds = docs.map((d) => d.id);
  if (!oldIds.includes(newId)) await assertFree(uid, newId);

  const first = parts[0];
  const dates = parts.map((p) => p.matchDate).filter(Boolean).sort();
  const joined = {
    ...first,
    gameName: title,
    datasetName: datasetName || first.datasetName || '',
    matchDate: dates[0] || first.matchDate || null,
    gameData: withName(shots, title),
    joinedFrom: parts.map((p) => p.gameName),
    joinedAt: new Date().toISOString(),
  };
  delete joined.gameId;
  delete joined.docId;

  await setDoc(gameRef(uid, newId), joined);
  if (removeOriginals) {
    for (const id of oldIds) {
      // eslint-disable-next-line no-await-in-loop
      if (id !== newId) await deleteDoc(gameRef(uid, id));
    }
  }
  return { id: newId, name: title, shots: shots.length, removed: removeOriginals ? oldIds.filter((i) => i !== newId) : [] };
}
// src/components/scouting.js
// Our games v scouting games, and team names.
//
// Settings live on the club (clubs/{id}.scouting) when you're in a club, otherwise
// on your user doc (users/{uid}.scouting):
//   ourNames:   names you tag your own team as, e.g. ['Bective', 'Bective GAA']
//   aliases:    { 'omahonys': "Navan O'Mahonys" } (squashed name -> the name it shows as)
//   gameTypes:  { '<game key>': 'ours' | 'scouting' } overrides for single games
//   playersSee: players can see scouting games and Opposition (default true)
// A game with one of our names in it is "ours"; a game without is "scouting".
import { doc, updateDoc, setDoc } from 'firebase/firestore';
import { firestore } from '../firebase';

export const SCOUTING_DEFAULTS = { ourNames: [], aliases: {}, gameTypes: {}, playersSee: true };

// "Navan O’Mahonys GAA" -> "navan omahonys gaa"
export const squashName = (s) => String(s || '')
  .toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[’'`]/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const SUFFIX = /\s(gaa|gfc|clg|cumann|club|hc|lgfa)$/;
const core = (s) => squashName(s).replace(SUFFIX, '');

// Firestore map keys: keep them plain
export const keyOf = (s) => String(s || '').replace(/[.~*/[\]]/g, '_');

// "Bective GAA" -> ['Bective GAA', 'Bective']
export function namesFromClub(clubName) {
  const name = String(clubName || '').trim();
  if (!name) return [];
  const short = name.replace(/\s+(GAA|GFC|CLG|LGFA)$/i, '').trim();
  return short && short !== name ? [name, short] : [name];
}

export function settingsFor(raw, club) {
  const s = { ...SCOUTING_DEFAULTS, ...(raw || {}) };
  s.ourNames = Array.isArray(s.ourNames) ? s.ourNames.filter(Boolean) : [];
  if (!s.ourNames.length && club) s.ourNames = namesFromClub(club.name);
  s.aliases = s.aliases || {};
  s.gameTypes = s.gameTypes || {};
  s.playersSee = s.playersSee !== false;
  return s;
}

/* ---------------- teams ---------------- */

export function canonTeam(name, settings) {
  const k = squashName(name);
  return (settings && settings.aliases && settings.aliases[k]) || name;
}

export function isOurTeam(name, settings) {
  if (!settings || !settings.ourNames.length) return false;
  const c = core(canonTeam(name, settings));
  return settings.ourNames.some((o) => core(o) === c);
}

const shotsOf = (g) => (Array.isArray(g?.gameData) ? g.gameData : Object.values(g?.gameData || {}));

export function teamsInGame(g) {
  const set = new Set();
  shotsOf(g).forEach((s) => { if (s && s.team) set.add(s.team); });
  return [...set];
}

export const gameKeyOf = (g) => keyOf(g?.gameId || g?.docId || g?.gameName || '');

/** 'ours' or 'scouting' */
export function classifyGame(g, settings) {
  if (!settings) return 'ours';
  const override = settings.gameTypes[gameKeyOf(g)];
  if (override === 'ours' || override === 'scouting') return override;
  if (!settings.ourNames.length) return 'ours';
  const teams = teamsInGame(g);
  if (teams.length) return teams.some((t) => isOurTeam(t, settings)) ? 'ours' : 'scouting';
  // no shots loaded yet: go by the game's name
  const name = ` ${squashName(g?.gameName)} `;
  return settings.ourNames.some((o) => {
    const c = core(o);
    return c && name.includes(` ${c} `);
  }) ? 'ours' : 'scouting';
}

/** Team names that look like the same team, e.g. "O'Mahonys" and "Navan O'Mahonys" */
export function likelySame(names, settings) {
  const pairs = [];
  const list = names.map((n) => ({ n, c: core(n) })).filter((x) => x.c.length >= 4);
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i];
      const b = list[j];
      if (canonTeam(a.n, settings) === canonTeam(b.n, settings)) continue;
      const wa = ` ${a.c} `;
      const wb = ` ${b.c} `;
      if (wa.includes(wb) || wb.includes(wa) || a.c.replace(/ /g, '') === b.c.replace(/ /g, '')) pairs.push([a.n, b.n]);
    }
  }
  return pairs;
}

/* ---------------- saving ---------------- */

const clean = (s) => ({
  ourNames: s.ourNames || [],
  aliases: s.aliases || {},
  gameTypes: s.gameTypes || {},
  playersSee: s.playersSee !== false,
});

export async function saveScoutingSettings({ clubId, uid }, settings) {
  const data = clean(settings);
  if (clubId) {
    await updateDoc(doc(firestore, 'clubs', clubId), { scouting: data });
    return data;
  }
  if (!uid) throw new Error('Please sign in again.');
  const ref = doc(firestore, 'users', uid);
  try {
    await updateDoc(ref, { scouting: data });
  } catch (e) {
    await setDoc(ref, { scouting: data }, { merge: true });
  }
  return data;
}
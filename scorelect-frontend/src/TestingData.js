// src/TestingData.js
// Everything the Testing page knows about tests, players and results.
//
// SAVING. TESTING_IN_FIREBASE decides where results live:
//   false  this browser's localStorage, so results stay on one device
//   true   the club's records in Firestore, so the whole club sees them and players can submit
//          their own results for an analyst to approve. Turn it on once the database rules are live.
// People without a club always use localStorage.
//
// Shape of the data:
// {
//   players: [{ id, name, memberUid? }],   // memberUid: the player's own account, set on first approval
//   tests:   [{ id, group: 'strength' | 'fitness', name, measure, reps, unit, better: 'higher' | 'lower', notes }],
//   results: [{ id, testId, playerId, date: 'YYYY-MM-DD', value, submittedBy? }]   // times are saved in seconds
// }
// In Firestore: clubs/{clubId}/testPlayers, tests, testResults, and testSubmissions:
//   { uid, name, testId, date, value, status: 'pending' | 'approved' | 'declined', createdAt, reviewedBy, reviewedAt }
import {
  collection, deleteDoc, doc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { firestore } from './firebase';

export const TESTING_IN_FIREBASE = false;

const STORAGE_KEY = 'scorelect.testing.v1';
export const EMPTY = { players: [], tests: [], results: [] };

const FOLDERS = { players: 'testPlayers', tests: 'tests', results: 'testResults' };
const FIELDS = {
  players: ['name', 'memberUid'],
  tests: ['group', 'name', 'measure', 'reps', 'unit', 'better', 'notes'],
  results: ['testId', 'playerId', 'date', 'value', 'submittedBy'],
};
const folder = (clubId, name) => collection(firestore, 'clubs', clubId, name);
const pick = (item, fields) => Object.fromEntries(fields.filter((f) => item[f] !== undefined).map((f) => [f, item[f]]));

// Results saved in this browser
export function loadFromBrowser() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return EMPTY;
  const data = JSON.parse(raw);
  return { players: data.players || [], tests: data.tests || [], results: data.results || [] };
}

export async function loadTesting(clubId) {
  if (!clubId) return loadFromBrowser();
  const kinds = Object.keys(FOLDERS);
  const snaps = await Promise.all(kinds.map((k) => getDocs(folder(clubId, FOLDERS[k]))));
  return Object.fromEntries(kinds.map((k, i) => [k, snaps[i].docs.map((d) => ({ id: d.id, ...pick(d.data(), FIELDS[k]) }))]));
}

// Writes only what changed, so two analysts working at once don't undo each other
async function writeChanges(clubId, before, after, uid, extra) {
  const jobs = [];
  Object.entries(FOLDERS).forEach(([kind, name]) => {
    const old = new Map(before[kind].map((item) => [item.id, item]));
    after[kind].forEach((item) => {
      const was = old.get(item.id);
      old.delete(item.id);
      if (was === item) return;
      const created = kind === 'results' && !was ? { createdBy: uid, createdAt: serverTimestamp() } : {};
      jobs.push((b) => b.set(doc(firestore, 'clubs', clubId, name, item.id), { ...pick(item, FIELDS[kind]), ...created }, { merge: true }));
    });
    old.forEach((_, id) => jobs.push((b) => b.delete(doc(firestore, 'clubs', clubId, name, id))));
  });
  if (extra) jobs.push(extra);
  for (let i = 0; i < jobs.length; i += 400) {   // Firestore takes 500 changes at a time
    const batch = writeBatch(firestore);
    jobs.slice(i, i + 400).forEach((job) => job(batch));
    // eslint-disable-next-line no-await-in-loop
    await batch.commit();
  }
}

export async function saveTesting(next, { clubId, before = EMPTY, uid } = {}) {
  if (!clubId) { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); return; }
  await writeChanges(clubId, before, next, uid);
}

/* ============================== results players submit (Firestore only) ============================== */
// Analysts get everything waiting for approval; a player gets their own
export async function loadSubmissions(clubId, uid, isEditor) {
  const mine = isEditor ? where('status', '==', 'pending') : where('uid', '==', uid);
  const snap = await getDocs(query(folder(clubId, 'testSubmissions'), mine));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.date < b.date ? 1 : -1));
}

export async function submitResult(clubId, { uid, name, testId, date, value }) {
  const entry = { uid, name, testId, date, value, status: 'pending' };
  const id = newId();
  await setDoc(doc(firestore, 'clubs', clubId, 'testSubmissions', id), { ...entry, createdAt: serverTimestamp() });
  return { id, ...entry };
}

export const removeSubmission = (clubId, id) => deleteDoc(doc(firestore, 'clubs', clubId, 'testSubmissions', id));

export const declineSubmission = (clubId, id, uid) => updateDoc(doc(firestore, 'clubs', clubId, 'testSubmissions', id), {
  status: 'declined', reviewedBy: uid, reviewedAt: serverTimestamp(),
});

// Adds the result, links the player to their account, and marks the submission approved, all together.
// playerId: an existing player, or 'new' to add them. Returns the new data.
export async function approveSubmission(clubId, sub, playerId, data, uid) {
  const id = playerId === 'new' ? newId() : playerId;
  const players = playerId === 'new'
    ? [...data.players, { id, name: sub.name, memberUid: sub.uid }]
    : data.players.map((p) => (p.id === id && p.memberUid !== sub.uid ? { ...p, memberUid: sub.uid } : p));
  const old = data.results.find((r) => r.testId === sub.testId && r.playerId === id && r.date === sub.date);
  const result = { id: old ? old.id : newId(), testId: sub.testId, playerId: id, date: sub.date, value: sub.value, submittedBy: sub.uid };
  const next = { ...data, players, results: [...data.results.filter((r) => r !== old), result] };
  await writeChanges(clubId, data, next, uid, (b) => b.update(doc(firestore, 'clubs', clubId, 'testSubmissions', sub.id), {
    status: 'approved', reviewedBy: uid, reviewedAt: serverTimestamp(),
  }));
  return next;
}

// Which player a submission is probably from: their linked account, or the only matching name
// ("Conor Nolan" matches "C. Nolan"). The analyst can always pick someone else.
export function guessPlayer(players, sub) {
  const linked = players.find((p) => p.memberUid === sub.uid);
  if (linked) return linked.id;
  const parts = (name) => String(name || '').toLowerCase().replace(/[.]/g, ' ').split(/\s+/).filter(Boolean);
  const theirs = parts(sub.name);
  if (theirs.length < 2) return '';
  const matches = players.filter((p) => {
    if (p.memberUid) return false;
    const name = parts(p.name);
    if (name.length < 2 || name.slice(1).join(' ') !== theirs.slice(1).join(' ')) return false;
    const initialOnly = name[0].length === 1 || theirs[0].length === 1;
    return name[0] === theirs[0] || (initialOnly && name[0][0] === theirs[0][0]);
  });
  return matches.length === 1 ? matches[0].id : '';
}

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/* ============================== types of test ============================== */
export const MEASURES = {
  weight: { label: 'Weight', units: ['kg', 'lb'] },
  reps: { label: 'Reps', units: ['reps'] },
  time: { label: 'Time', units: ['min:sec', 'seconds'] },
  distance: { label: 'Distance', units: ['m', 'km'] },
  height: { label: 'Height', units: ['cm', 'in'] },
};
export const GROUPS = {
  strength: { label: 'Strength', measures: ['weight', 'reps', 'time', 'distance'] },
  fitness: { label: 'Fitness', measures: ['time', 'distance', 'reps', 'height'] },
};
// A lower time is better in a run, but a longer hold is better in a strength test such as a plank
export const usualBetter = (group, measure) => (group === 'fitness' && measure === 'time' ? 'lower' : 'higher');

export function testDetail(test) {
  if (test.measure === 'weight') return test.reps ? `${test.reps} rep max, in ${test.unit}` : `Weight, in ${test.unit}`;
  if (test.measure === 'reps') return 'Most reps';
  return `${MEASURES[test.measure].label}, in ${test.unit}`;
}
export const testLabel = (test) => (test.measure === 'weight' && test.reps ? `${test.name}, ${test.reps} rep max` : test.name);

/* ============================== results: reading and writing ============================== */
const tidy = (v) => Math.round(v * 100) / 100;

function clock(seconds) {
  const tenths = Math.round(seconds * 10);
  const mins = Math.floor(tenths / 600);
  const secs = (tenths - mins * 600) / 10;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function formatValue(test, value, { unit = true } = {}) {
  if (test.unit === 'min:sec') return clock(value);
  const n = String(tidy(value));
  if (!unit) return n;
  if (test.unit === 'seconds') return `${n}s`;
  if (test.unit === 'reps') return `${n} ${tidy(value) === 1 ? 'rep' : 'reps'}`;
  return `${n} ${test.unit}`;
}

export function formatAverage(test, value, options) {
  if (test.unit === 'min:sec') return clock(Math.round(value));
  return formatValue(test, test.unit === 'seconds' ? value : Math.round(value * 10) / 10, options);
}

// Turns what was typed into a number. Returns { value } or { error }.
export function parseValue(test, typed) {
  const text = String(typed).trim().replace(',', '.');
  if (test.unit === 'min:sec') {
    // Phone number pads have no colon, so 453 is read as 4:53
    const m = text.match(/^(\d{1,3}):(\d{1,2}(?:\.\d+)?)$/) || text.match(/^(\d{1,2})(\d{2})$/);
    if (!m || Number(m[2]) >= 60) return { error: 'Use min:sec, such as 4:53' };
    const value = Number(m[1]) * 60 + Number(m[2]);
    return value > 0 ? { value } : { error: 'Use min:sec, such as 4:53' };
  }
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(text)) return { error: 'Enter a number' };
  const value = Number(text);
  if (test.unit === 'reps') return Number.isInteger(value) ? { value } : { error: 'Enter a whole number' };
  return value > 0 ? { value } : { error: 'Enter a number above 0' };
}

// "5 kg up", "8s faster", "Same". tone is 'good', 'bad' or 'same'.
export function describeChange(test, from, to) {
  const diff = tidy(to - from);
  if (diff === 0) return { text: 'Same', tone: 'same' };
  const tone = (diff > 0) === (test.better === 'higher') ? 'good' : 'bad';
  const size = Math.abs(diff);
  if (test.measure === 'time') {
    const amount = test.unit === 'min:sec' && size >= 60 ? clock(size) : `${size}s`;
    const word = test.better === 'lower' ? (diff < 0 ? 'faster' : 'slower') : (diff > 0 ? 'longer' : 'shorter');
    return { text: `${amount} ${word}`, tone };
  }
  return { text: `${formatValue(test, size)} ${diff > 0 ? 'up' : 'down'}`, tone };
}

export const isBetter = (test, a, b) => (test.better === 'lower' ? a < b : a > b);
export const bestOf = (test, values) => values.reduce((best, v) => (isBetter(test, v, best) ? v : best));

/* ============================== results: finding them ============================== */
const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

export const testResults = (data, testId) => data.results.filter((r) => r.testId === testId).sort(byDate);
export const playerResults = (data, testId, playerId) => testResults(data, testId).filter((r) => r.playerId === playerId);

// One average per test date, from the players tested that day
export function squadAverages(data, testId) {
  const days = new Map();
  testResults(data, testId).forEach((r) => days.set(r.date, [...(days.get(r.date) || []), r.value]));
  return [...days].map(([date, values]) => ({ date, value: values.reduce((a, b) => a + b, 0) / values.length }));
}

/* ============================== dates ============================== */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const today = () => iso(new Date());
export function monthsAgo(n) {
  const d = new Date();
  d.setMonth(d.getMonth() - n);
  return iso(d);
}
export function showDate(date, withYear = true) {
  const [y, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
}
export const dayNumber = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};
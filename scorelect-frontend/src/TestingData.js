// src/components/testingData.js
// Everything the Testing page knows about tests, players and results.
//
// SAVING: loadTesting and saveTesting are the only two functions that touch storage.
// They use this browser's localStorage for now, so results stay on one device.
// To save to your own database, change the insides of those two functions and nothing else.
//
// Shape of the data:
// {
//   players: [{ id, name }],
//   tests:   [{ id, group: 'strength' | 'fitness', name, measure, reps, unit, better: 'higher' | 'lower', notes }],
//   results: [{ id, testId, playerId, date: 'YYYY-MM-DD', value }]   // times are saved in seconds
// }

const STORAGE_KEY = 'scorelect.testing.v1';
export const EMPTY = { players: [], tests: [], results: [] };

export async function loadTesting() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return EMPTY;
  const data = JSON.parse(raw);
  return { players: data.players || [], tests: data.tests || [], results: data.results || [] };
}

export async function saveTesting(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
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
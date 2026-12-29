// src/exampleTesting.js
// Made-up results shown on Testing to people who aren't in a club yet. Nothing here is saved.
import { GROUPS, monthsAgo, parseValue } from './TestingData';

const PLAYERS = ['C. Nolan', 'D. Ferris', 'S. Keane', 'R. Mulhall', 'T. Breen', 'J. Garvey', 'P. Halpin', 'A. Tuohy', 'M. Devlin', 'K. Rooney'];
const DATES = [10, 7, 4, 1].map((months) => monthsAgo(months));
const FITNESS = Object.keys(GROUPS).find((g) => g !== 'strength');

const TESTS = [
  { id: 'example-bench', group: 'strength', name: 'Bench press', measure: 'weight', reps: 3, unit: 'kg', better: 'higher', notes: '' },
  { id: 'example-squat', group: 'strength', name: 'Back squat', measure: 'weight', reps: 3, unit: 'kg', better: 'higher', notes: '' },
  { id: 'example-bronco', group: FITNESS, name: 'Bronco', measure: 'time', reps: null, unit: 'min:sec', better: 'lower', notes: '' },
];

// One row per player, in the order above; one result per date. An empty one is a session they missed.
const RESULTS = {
  'example-bench': [
    ['80', '82.5', '85', '90'], ['95', '97.5', '100', '102.5'], ['70', '72.5', '', '77.5'], ['85', '87.5', '90', '87.5'],
    ['75', '80', '82.5', '85'], ['100', '102.5', '105', '110'], ['72.5', '', '77.5', '80'], ['90', '92.5', '92.5', '95'],
    ['82.5', '85', '87.5', ''], ['77.5', '80', '80', '82.5'],
  ],
  'example-squat': [
    ['120', '125', '130', '135'], ['140', '145', '150', '155'], ['105', '110', '', '120'], ['125', '130', '135', '132.5'],
    ['115', '120', '127.5', '130'], ['145', '150', '155', '165'], ['110', '', '117.5', '122.5'], ['130', '135', '137.5', '140'],
    ['122.5', '127.5', '130', ''], ['117.5', '120', '125', '127.5'],
  ],
  'example-bronco': [
    ['5:02', '4:55', '4:49', '4:44'], ['5:18', '5:12', '5:05', '5:01'], ['4:51', '4:47', '', '4:39'], ['5:07', '5:01', '4:54', '4:57'],
    ['4:58', '4:53', '4:48', '4:42'], ['5:24', '5:20', '5:11', '5:08'], ['4:49', '', '4:43', '4:38'], ['5:10', '5:04', '5:01', '4:55'],
    ['5:05', '4:59', '4:52', ''], ['4:56', '4:52', '4:50', '4:46'],
  ],
};

export const EXAMPLE_TESTING = {
  players: PLAYERS.map((name, i) => ({ id: `example-player-${i}`, name })),
  tests: TESTS,
  results: TESTS.flatMap((test) => RESULTS[test.id].flatMap((row, i) => row.map((typed, d) => typed && {
    id: `${test.id}-${i}-${d}`, testId: test.id, playerId: `example-player-${i}`, date: DATES[d], value: parseValue(test, typed).value,
  }).filter(Boolean))),
};

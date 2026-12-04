// src/HowTo.js
// How To: short GAA guides with picture steps, laptop and phone.
// - list of guides with search and topic chips, plus "Understanding the numbers"
// - each guide opens at /howto?guide=<id> (the browser Back button works)
// - add a YouTube link to a guide's `video` field later and it shows at the top of that guide
import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import useIsPhone from './components/useIsPhone';
import GAACollectMain from './images/gaa_collect_main.png';
import './HowTo.css';

/* ============================== pictures ============================== */
// Simple drawings of the app, so the guides make sense before real screenshots exist.
const C = { point: '#3fd06a', goal: '#ffe14d', miss: '#ff5a5a', purple: '#8b5cf6' };

// Half pitch, goal at the top (as on a phone)
function PitchArt({ dots = [], tap, note }) {
  return (
    <div className="ht-art ht-art-pitch">
      <svg viewBox="0 0 88 58" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
        <rect width="88" height="58" fill="#16572a" />
        <g fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth=".35">
          <path d="M0 13H88M0 20H88M0 45H88M31 20A13 13 0 0 0 57 20M9.36 20A40 40 0 0 0 78.64 20" />
          <rect x="34.5" y=".2" width="19" height="12.8" />
        </g>
        <path d="M40.75 .5H47.25" stroke="#fff" strokeWidth="1" />
        {dots.map((d, i) => <circle key={i} cx={d[0]} cy={d[1]} r="1.7" fill={C[d[2]] || d[2]} stroke={d[3] ? '#fff' : 'none'} strokeWidth=".45" />)}
        {tap && (
          <g>
            <circle cx={tap[0]} cy={tap[1]} r="4.5" fill="none" stroke="#fff" strokeWidth=".6" opacity=".85" />
            <circle cx={tap[0]} cy={tap[1]} r="1.6" fill="#fff" />
            <path d={`M${tap[0]} ${tap[1]} l3.5 5.5 l-1.5 .5 l2 3.5 l-1.3 .8 l-2 -3.5 l-1.3 1 z`} fill="#fff" stroke="#111" strokeWidth=".25" />
          </g>
        )}
      </svg>
      {note && <span className="ht-art-note">{note}</span>}
    </div>
  );
}

// A row-of-buttons panel, like the shot window
function SheetArt({ groups }) {
  return (
    <div className="ht-art ht-art-panel">
      {groups.map((g) => (
        <div key={g.label} className="ht-art-group">
          <span className="ht-art-label">{g.label}</span>
          <div className="ht-art-buttons" style={{ gridTemplateColumns: `repeat(${g.cols || g.items.length}, 1fr)` }}>
            {g.items.map((it, i) => (
              <span key={it} className={i === g.on ? 'is-on' : ''} style={i === g.on && g.color ? { background: g.color, borderColor: '#fff', color: '#0f0f1a' } : undefined}>{it}</span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// Form fields
function FormArt({ fields, button }) {
  return (
    <div className="ht-art ht-art-panel">
      {fields.map((f) => (
        <div key={f.label} className="ht-art-field">
          <span className="ht-art-label">{f.label}</span>
          <span className={`ht-art-input ${f.error ? 'is-error' : ''} ${f.tall ? 'is-tall' : ''}`}>
            {f.swatch && <i style={{ background: f.swatch }} />}
            {f.value || <em>{f.placeholder}</em>}
          </span>
          {f.error && <small>{f.error}</small>}
        </div>
      ))}
      {button && <span className="ht-art-cta">{button}</span>}
    </div>
  );
}

// A list of rows (datasets, games, players)
function ListArt({ rows, title }) {
  return (
    <div className="ht-art ht-art-panel">
      {title && <span className="ht-art-label">{title}</span>}
      {rows.map((r) => (
        <div key={r.t} className={`ht-art-row ${r.on ? 'is-on' : ''}`}>
          <span><strong>{r.t}</strong>{r.s && <small>{r.s}</small>}</span>
          {r.right && <b className={r.tone ? `is-${r.tone}` : ''}>{r.right}</b>}
        </div>
      ))}
    </div>
  );
}

// Key numbers
function TilesArt({ tiles }) {
  return (
    <div className="ht-art ht-art-panel ht-art-tiles">
      {tiles.map((t) => (
        <div key={t.l} className="ht-art-tile">
          <span>{t.l}</span><strong className={t.accent ? 'is-accent' : ''}>{t.v}</strong><small className={t.tone ? `is-${t.tone}` : ''}>{t.s}</small>
        </div>
      ))}
    </div>
  );
}

// Actual vs expected line chart
function ChartArt({ label = 'Score vs xScore' }) {
  return (
    <div className="ht-art ht-art-panel">
      <span className="ht-art-label">{label}</span>
      <svg viewBox="0 0 300 110" preserveAspectRatio="none" aria-hidden="true" className="ht-art-chart">
        <path d="M10 100H290" stroke="rgba(255,255,255,.15)" />
        <polyline points="10,72 66,50 122,62 178,34 234,46 290,20" fill="none" stroke="#a78bfa" strokeWidth="3" vectorEffect="non-scaling-stroke" />
        <polyline points="10,66 66,60 122,56 178,50 234,46 290,40" fill="none" stroke="#9a9ab8" strokeWidth="2" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />
        {[[10, 72], [66, 50], [122, 62], [178, 34], [234, 46], [290, 20]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="4" fill="#a78bfa" />)}
      </svg>
      <div className="ht-art-axis"><span>5 Sep</span><span>19 Sep</span><span>3 Oct</span><span>17 Oct</span></div>
    </div>
  );
}

// Team against opponents, with bars
function H2HArt() {
  const rows = [['2-16 (22)', 'Score', '2-11 (17)', 56], ['27', 'Shots', '25', 52], ['56%', 'Accuracy', '48%', 54], ['3/9', '2-pointers', '1/6', 75]];
  return (
    <div className="ht-art ht-art-panel">
      <div className="ht-art-h2h-head"><span style={{ borderLeftColor: '#a78bfa' }}><small>TEAM</small>Bective</span><b>vs</b><span style={{ borderRightColor: '#94a3b8' }}><small>AGAINST</small>All opponents</span></div>
      {rows.map((r) => (
        <div key={r[1]} className="ht-art-h2h-row">
          <strong>{r[0]}</strong><span>{r[1]}</span><strong>{r[2]}</strong>
          <div><i style={{ width: `${r[3]}%`, background: '#a78bfa' }} /><i style={{ width: `${100 - r[3]}%`, background: '#94a3b8' }} /></div>
        </div>
      ))}
    </div>
  );
}

// A one-page report
function ReportArt() {
  return (
    <div className="ht-art ht-art-report">
      <div className="ht-art-page">
        <i className="ht-art-bar is-title" />
        <i className="ht-art-bar is-short" />
        <div className="ht-art-page-tiles">{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} />)}</div>
        <div className="ht-art-page-body">
          <span className="ht-art-page-pitch" />
          <span className="ht-art-page-lines">{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} />)}</span>
        </div>
        <span className="ht-art-page-lines is-wide">{[0, 1, 2, 3].map((i) => <i key={i} />)}</span>
      </div>
      <span className="ht-art-cta">Download PDF</span>
    </div>
  );
}

/* ============================== content ============================== */
export const GUIDES = [
  {
    id: 'setup',
    cat: 'Tagging',
    title: 'Set up a match',
    blurb: 'Team names, kit colours and pasting in your squad.',
    minutes: 2,
    tryIt: { label: 'Open the pitch', path: '/pitch' },
    video: null,
    thumb: () => <FormArt fields={[{ label: 'Home team', value: 'Bective', swatch: '#a78bfa' }, { label: 'Away team', value: "Navan O'Mahonys", swatch: '#f59e0b' }]} />,
    steps: [
      {
        title: 'Open the pitch',
        text: 'Choose Tag a new match on Home, or Pitch in the menu. If the teams are not set up yet, the Set up match window opens as soon as you tap the pitch.',
        art: () => <PitchArt tap={[44, 32]} />,
      },
      {
        title: 'Enter both team names',
        text: 'Both names are needed and they must be different. Pick a kit colour for each team so their shots are easy to tell apart.',
        tip: 'Use the same spelling every time (for example always "Navan O\'Mahonys"). Player Data and Team Trends group games by team name.',
        art: () => <FormArt fields={[{ label: 'Home team', value: 'Bective', swatch: '#a78bfa' }, { label: 'Away team', placeholder: 'Team name', error: 'Enter the away team name' }]} />,
      },
      {
        title: 'Add your squad',
        text: 'Type in your players, or use Paste list to paste a whole team sheet at once, one player per line.',
        art: () => <FormArt fields={[{ label: 'Paste list', tall: true, value: '1 R. Duffy\n2 S. Keane\n3 C. Nolan\n4 A. Byrne' }]} button="Add players" />,
      },
      {
        title: 'Start tagging',
        text: 'Save the setup. Both team names now show in the score strip at the top of the pitch, and you are ready to tag.',
        art: () => <TilesArt tiles={[{ l: 'Bective', v: '0-00', s: 'home' }, { l: "Navan O'M", v: '0-00', s: 'away' }]} />,
      },
    ],
  },
  {
    id: 'tag',
    cat: 'Tagging',
    title: 'Tag a shot',
    blurb: 'Point, goal, wide or 2-pointer in two taps.',
    minutes: 2,
    tryIt: { label: 'Open the pitch', path: '/pitch' },
    video: null,
    thumb: () => <PitchArt tap={[30, 33]} />,
    steps: [
      {
        title: 'Tap where the shot was taken',
        text: 'On a phone the pitch is upright with the goal at the top. On a laptop the goal is on the left. Tap the spot the shot came from.',
        tip: 'Shots from outside the 40m arc count as 2 if they go over. Scorelect works this out from where you tap, so tap carefully near the arc.',
        art: () => <PitchArt tap={[66, 34]} note="Outside the arc = worth 2" />,
      },
      {
        title: 'Pick what happened',
        text: 'Choose the result (Point, Goal, Wide, Short and so on), then the type: from play, free, mark or 45. A 45 is always worth 1.',
        art: () => <SheetArt groups={[{ label: 'What happened?', items: ['Point', 'Goal', 'Wide', 'Short'], on: 0, color: C.point }, { label: 'Type', items: ['From play', 'Free', 'Mark', '45'], on: 0, color: '#c4b5fd' }]} />,
      },
      {
        title: 'Pick the player',
        text: 'Choose who took the shot. Their tally in the player list updates straight away.',
        art: () => <ListArt title="Bective" rows={[{ t: '#11 C. Nolan', s: '3 shots', right: '0-02', on: true }, { t: '#14 S. Keane', s: '2 shots', right: '0-01' }, { t: '#15 A. Byrne', s: '1 shot', right: '1-00' }]} />,
      },
      {
        title: 'Check it on the pitch',
        text: 'The shot appears as a coloured dot: green for a score, yellow for a goal, red for a miss. Placed balls have a white ring. The score at the top updates too.',
        art: () => <PitchArt dots={[[66, 34, 'point'], [40, 10, 'goal'], [28, 26, 'miss'], [50, 24, 'point', true]]} />,
      },
      {
        title: 'Keep going, then save',
        text: 'Tag every shot for both teams, so the scores and Win/Draw/Loss are right. When the match is over, save the game (see Save a game).',
        art: () => <TilesArt tiles={[{ l: 'Bective', v: '2-16', s: '27 shots' }, { l: "Navan O'M", v: '2-11', s: '25 shots' }]} />,
      },
    ],
  },
  {
    id: 'save',
    cat: 'Your data',
    title: 'Save a game',
    blurb: 'Name it, add the date and pick a dataset.',
    minutes: 1,
    tryIt: { label: 'Open the pitch', path: '/pitch' },
    video: null,
    thumb: () => <ListArt rows={[{ t: 'Bective2026', s: '34 games', on: true }, { t: 'Bective2025', s: '28 games' }]} />,
    steps: [
      {
        title: 'Name the game',
        text: 'When the match is over, save the game from the pitch page. Name it Home_Away_Competition, for example Bective_Navan_Championship_R1.',
        tip: 'Written this way, Scorelect shows it as "Bective v Navan Championship R1" everywhere.',
        art: () => <FormArt fields={[{ label: 'Game name', value: 'Bective_Navan_Championship_R1' }]} />,
      },
      {
        title: 'Add the match date',
        text: 'The date puts the game in the right order in Saved Games, Home and Team Trends.',
        art: () => <FormArt fields={[{ label: 'Match date', value: '05/09/2026' }]} />,
      },
      {
        title: 'Choose a dataset',
        text: 'A dataset is a group of games, such as one team\'s season. Pick an existing one or type a new name. GAA Analysis and Home work on one dataset at a time.',
        art: () => <ListArt title="Dataset" rows={[{ t: 'Bective2026', s: '34 games', on: true }, { t: 'Bective2025', s: '28 games' }, { t: 'County U20', s: '9 games' }]} />,
      },
    ],
  },
  {
    id: 'analysis',
    cat: 'Analysis',
    title: 'Use GAA Analysis',
    blurb: 'Filters, the shot map and team head-to-head.',
    minutes: 3,
    tryIt: { label: 'Open GAA Analysis', path: '/analysis/gaa-dashboard' },
    video: null,
    thumb: () => <PitchArt dots={[[30, 18, 'point'], [44, 9, 'goal'], [58, 22, 'miss'], [70, 32, 'point'], [20, 30, 'miss'], [50, 30, 'point', true]]} />,
    steps: [
      {
        title: 'Choose your data',
        text: 'Analysis in the menu opens GAA Analysis straight away with the dataset you used last. Change it with the Data box at the top (on a phone, tap Data). You can also upload a JSON or CSV export.',
        art: () => <ListArt title="Data" rows={[{ t: 'Bective2026', s: '34 games', on: true }, { t: 'Shared: Club analysis', s: 'shared with you' }, { t: 'Upload a file', s: 'JSON or CSV' }]} />,
      },
      {
        title: 'Filter',
        text: 'Narrow it down by Match, Game, Team, Player or Action. On a phone, tap Filters; each filter you set shows as a chip you can tap to remove.',
        art: () => <SheetArt groups={[{ label: 'Filters on', items: ['Bective v Navan ×', 'C. Nolan ×'], cols: 2 }]} />,
      },
      {
        title: 'Read the totals',
        text: 'The tiles show score, points and goals against what was expected, shots and accuracy, 2-pointers (scored out of taken) and misses.',
        art: () => <TilesArt tiles={[{ l: 'Score', v: '22', s: '+2.3 vs xScore', tone: 'up' }, { l: '2-Pointers', v: '3', s: '3/9 (33%)', accent: true }, { l: 'Shots', v: '27', s: '56% accuracy' }]} />,
      },
      {
        title: 'Explore the shot map',
        text: 'Every shot is a dot. Click or tap one to see who took it, the distance, xP, xScore and the result.',
        art: () => <PitchArt dots={[[30, 18, 'point'], [44, 9, 'goal'], [58, 22, 'miss'], [70, 32, 'point'], [20, 30, 'miss']]} tap={[70, 32]} />,
      },
      {
        title: 'Compare teams',
        text: 'By default the team with the most shots is compared with all its opponents. Pick a different team, or one opponent, at the top. Tap Show frees, marks, 45s for more rows.',
        art: () => <H2HArt />,
      },
      {
        title: 'Look at the players',
        text: 'Top scorers sit beside the shot map. Below, sort the full player table by any column (on a phone, use Sort on the player cards).',
        art: () => <ListArt rows={[{ t: 'C. Nolan', s: 'Bective · 9 shots', right: '+1.6', tone: 'up' }, { t: 'M. Coyne', s: 'Navan · 8 shots', right: '+0.4', tone: 'up' }, { t: 'D. Ferris', s: 'Bective · 6 shots', right: '-0.8', tone: 'down' }]} />,
      },
    ],
  },
  {
    id: 'report',
    cat: 'Analysis',
    title: 'Download a report',
    blurb: 'A one-page A4 PDF of a match or a season.',
    minutes: 1,
    tryIt: { label: 'Open GAA Analysis', path: '/analysis/gaa-dashboard' },
    video: null,
    thumb: () => <ReportArt />,
    steps: [
      {
        title: 'Set your filters first',
        text: 'The report uses whatever you have chosen in GAA Analysis: a whole season, one match, one team or one player.',
        art: () => <SheetArt groups={[{ label: 'Filters on', items: ['Bective v Navan ×', 'All teams'], cols: 2 }]} />,
      },
      {
        title: 'Open the report',
        text: 'Click Report / PDF at the top (on a phone, the download icon). A preview of the page opens.',
        art: () => <ReportArt />,
      },
      {
        title: 'Download the PDF',
        text: 'Click Download PDF. You get one A4 page with the key numbers, the shot map, the team comparison and the top scorers.',
        art: () => <ReportArt />,
      },
    ],
  },
  {
    id: 'players',
    cat: 'Analysis',
    title: 'Player Data',
    blurb: 'Who is scoring, and who beats their expected score.',
    minutes: 2,
    tryIt: { label: 'Open Player Data', path: '/player-data-gaa' },
    video: null,
    thumb: () => <ListArt rows={[{ t: 'C. Nolan', right: '3-62' }, { t: 'S. Keane', right: '1-48' }, { t: 'A. Byrne', right: '5-21' }]} />,
    steps: [
      {
        title: 'Pick what to include',
        text: 'Choose the year, the games and the shot type (all shots, from play or placed balls) at the top. On a phone, tap Filters.',
        art: () => <SheetArt groups={[{ label: 'Shot type', items: ['All', 'From play', 'Placed'], on: 0, color: '#c4b5fd' }]} />,
      },
      {
        title: 'Read the leaderboard',
        text: 'Each player shows their score, shots and accuracy, with their score against what was expected. Green means they finished better than average.',
        art: () => <ListArt rows={[{ t: 'C. Nolan', s: '74% accuracy', right: '+9.2', tone: 'up' }, { t: 'S. Keane', s: '58% accuracy', right: '+3.1', tone: 'up' }, { t: 'A. Byrne', s: '51% accuracy', right: '-1.4', tone: 'down' }]} />,
      },
      {
        title: 'Open a player',
        text: 'Click a player (on a phone, tap their card) to see all their numbers.',
        art: () => <TilesArt tiles={[{ l: 'Score', v: '3-62', s: '+9.2 vs xScore', tone: 'up' }, { l: 'Shots', v: '96', s: '74% accuracy' }]} />,
      },
      {
        title: 'See their trend',
        text: 'Open Team Trends from Player Data to see the player or team match by match, with the same filters.',
        art: () => <ChartArt />,
      },
    ],
  },
  {
    id: 'trends',
    cat: 'Analysis',
    title: 'Team Trends',
    blurb: 'How each match compares with what was expected.',
    minutes: 1,
    tryIt: { label: 'Open Player Data', path: '/player-data-gaa' },
    video: null,
    thumb: () => <ChartArt />,
    steps: [
      {
        title: 'Choose a team or player',
        text: 'Pick the team, and a player if you want one. Leave Player on All players for the whole team.',
        art: () => <FormArt fields={[{ label: 'Team', value: 'Bective' }, { label: 'Player', value: 'All players' }]} />,
      },
      {
        title: 'Choose what to plot',
        text: 'Score vs xScore, Points vs xP, Goals vs xG, or Shots. The solid line is what happened; the dashed line is what was expected.',
        art: () => <ChartArt />,
      },
      {
        title: 'Check a match',
        text: 'Hover over or tap a point to see the opponent and the numbers. Every match is also listed under the chart.',
        art: () => <ListArt rows={[{ t: 'v Navan', s: '5 Sep · 27 shots', right: '+2.3', tone: 'up' }, { t: 'v Drumbaragh', s: '19 Sep · 22 shots', right: '-1.1', tone: 'down' }]} />,
      },
    ],
  },
  {
    id: 'saved',
    cat: 'Your data',
    title: 'Manage saved games',
    blurb: 'Find, open, move and delete games and datasets.',
    minutes: 2,
    tryIt: { label: 'Open Saved Games', path: '/saved-games' },
    video: null,
    thumb: () => <ListArt rows={[{ t: 'Bective v Navan', s: '05 Sep', right: 'Open' }, { t: 'Bective v Trim', s: '19 Sep', right: 'Open' }]} />,
    steps: [
      {
        title: 'Pick a dataset',
        text: 'Your datasets are listed on the left (on a phone, along the top). Datasets someone shared with you are marked Shared.',
        art: () => <ListArt rows={[{ t: 'Bective2026', s: '34 games', on: true }, { t: 'Shared: Club analysis', s: 'Shared' }]} />,
      },
      {
        title: 'Find a game',
        text: 'Games are grouped by month. Search by team, name or date, and sort newest first, oldest first or by name.',
        art: () => <ListArt title="September 2026" rows={[{ t: 'Bective v Navan', s: '05 Sep · 52 shots' }, { t: 'Bective v Trim', s: '19 Sep · 47 shots' }]} />,
      },
      {
        title: 'Open or analyse',
        text: 'Open loads the game onto the pitch so you can keep tagging. Analyse opens GAA Analysis for that game; Analyse dataset opens the whole dataset.',
        art: () => <SheetArt groups={[{ label: 'Bective v Navan', items: ['Open', 'Analyse'], on: 1, color: '#c4b5fd' }]} />,
      },
      {
        title: 'Move or delete',
        text: 'Use ⋯ on a game to move it to another dataset or delete it. Deleting a whole dataset asks you to type its name first. Shared datasets can be analysed and downloaded, but not changed.',
        art: () => <FormArt fields={[{ label: 'Type Bective2026 to confirm', value: 'Bective20' }]} button="Delete 34 games" />,
      },
    ],
  },
];

export const TERMS = [
  { k: '2-pointer', v: 'A point from outside the 40m arc. It counts as 2. 45s always count as 1.', tone: 'accent' },
  { k: 'xP (expected points)', v: 'The chance a shot goes over, from 0 to 1. 0.26 means about 1 in 4 from that spot.' },
  { k: 'xG (expected goals)', v: 'The same idea for goal attempts.' },
  { k: 'xScore', v: 'What a shot is worth on average: xP × 1 (or × 2 from outside the arc), plus xG × 3.', tone: 'purple' },
  { k: '+/- vs expected', v: 'Score minus xScore. Above 0 means better finishing than an average player from the same spots.', tone: 'up' },
  { k: 'Accuracy', v: 'Shots scored out of shots taken.' },
  { k: 'Placed ball', v: 'A free, mark, 45 or penalty. Shown with a white ring on the shot map.' },
];

const CATS = ['All', 'Tagging', 'Analysis', 'Your data'];
const QUICK = [
  { n: 1, t: 'Set up the match', d: 'Both team names and your squad.', guide: 'setup' },
  { n: 2, t: 'Tag every shot', d: 'Tap where it was taken, then pick the result.', guide: 'tag' },
  { n: 3, t: 'Save and analyse', d: 'Save to a dataset, then open GAA Analysis.', guide: 'save' },
];

const matches = (g, q) => {
  if (!q) return true;
  const text = [g.title, g.blurb, g.cat, ...g.steps.map((s) => `${s.title} ${s.text} ${s.tip || ''}`)].join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w));
};

function youtubeEmbed(url) {
  const m = String(url || '').match(/(?:youtu\.be\/|v=|embed\/)([\w-]{6,})/);
  return m ? `https://www.youtube.com/embed/${m[1]}` : null;
}

/* ============================== pieces ============================== */
const IconSearch = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
);

function NumbersPanel({ compact }) {
  return (
    <section className={`ht-card ht-numbers ${compact ? 'is-compact' : ''}`} aria-labelledby="ht-numbers-title">
      <h2 id="ht-numbers-title">Understanding the numbers</h2>
      <dl>
        {TERMS.map((t) => (
          <div key={t.k}>
            <dt className={t.tone ? `is-${t.tone}` : ''}>{t.k}</dt>
            <dd>{t.v}</dd>
          </div>
        ))}
      </dl>
      <div className="ht-example">
        <strong>Example</strong>
        <p>A shot from 45m out has an xP of 0.26. It is outside the arc, so its xScore is 0.26 × 2 = 0.52. If it goes over it adds 2 to the score, which is 1.48 better than expected.</p>
      </div>
    </section>
  );
}

/* ============================== guide page ============================== */
function GuidePage({ guide, isPhone, onBack, onOpen, navigate }) {
  const embed = youtubeEmbed(guide.video);
  const sameCat = GUIDES.filter((g) => g.cat === guide.cat && g.id !== guide.id);
  const tryIt = (
    <button type="button" className="ht-btn ht-btn-primary" onClick={() => navigate(guide.tryIt.path)}>
      Try it: {guide.tryIt.label.toLowerCase()}
    </button>
  );

  return (
    <div className="ht-guide-layout">
      {!isPhone && (
        <nav className="ht-guide-nav" aria-label="Guides">
          <button type="button" className="ht-link" onClick={onBack}>← All guides</button>
          {CATS.slice(1).map((cat) => (
            <React.Fragment key={cat}>
              <span className="ht-nav-head">{cat.toUpperCase()}</span>
              {GUIDES.filter((g) => g.cat === cat).map((g) => (
                <button key={g.id} type="button" className={`ht-nav-item ${g.id === guide.id ? 'is-on' : ''}`} onClick={() => onOpen(g.id)} aria-current={g.id === guide.id ? 'page' : undefined}>
                  {g.title}
                </button>
              ))}
            </React.Fragment>
          ))}
          <span className="ht-nav-head">THE NUMBERS</span>
          <button type="button" className="ht-nav-item" onClick={() => onOpen('numbers')}>xP, xG and xScore</button>
        </nav>
      )}

      <main className="ht-guide">
        {isPhone && <button type="button" className="ht-link ht-back" onClick={onBack}>‹ All guides</button>}
        <header className="ht-guide-head">
          <div>
            <span className="ht-kicker">{guide.cat.toUpperCase()} · {guide.steps.length} STEPS · ABOUT {guide.minutes} MIN</span>
            <h1>{guide.title}</h1>
            <p>{guide.blurb}</p>
          </div>
          {!isPhone && tryIt}
        </header>

        {embed && (
          <div className="ht-video">
            <iframe src={embed} title={`${guide.title} video`} allow="accelerometer; encrypted-media; picture-in-picture" allowFullScreen />
          </div>
        )}

        <ol className="ht-steps">
          {guide.steps.map((s, i) => (
            <li key={s.title} className="ht-card ht-step">
              <span className="ht-step-num" aria-hidden="true">{i + 1}</span>
              <div className="ht-step-text">
                <h2>{s.title}</h2>
                <p>{s.text}</p>
                {s.tip && <p className="ht-tip"><strong>Tip:</strong> {s.tip}</p>}
              </div>
              <div className="ht-step-art">{s.art()}</div>
            </li>
          ))}
        </ol>

        {sameCat.length > 0 && (
          <section className="ht-next" aria-label="More guides">
            <span className="ht-kicker">MORE {guide.cat.toUpperCase()} GUIDES</span>
            <div className="ht-next-list">
              {sameCat.map((g) => (
                <button key={g.id} type="button" className="ht-card ht-next-item" onClick={() => onOpen(g.id)}>
                  <strong>{g.title}</strong><span>{g.blurb}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {isPhone && <div className="ht-sticky">{tryIt}</div>}
      </main>
    </div>
  );
}

/* ============================== page ============================== */
export default function HowTo() {
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState('All');

  const guideId = params.get('guide');
  const guide = GUIDES.find((g) => g.id === guideId);

  const open = (id) => {
    setParams({ guide: id });
    window.scrollTo({ top: 0 });
  };
  const back = () => {
    setParams({});
    window.scrollTo({ top: 0 });
  };

  const shown = useMemo(
    () => GUIDES.filter((g) => (cat === 'All' || g.cat === cat) && matches(g, search.trim())),
    [cat, search]
  );
  const termHits = search.trim()
    ? TERMS.filter((t) => `${t.k} ${t.v}`.toLowerCase().includes(search.trim().toLowerCase()))
    : [];

  const pageClass = `ht-page ${isPhone ? 'is-phone' : ''}`;

  if (guideId === 'numbers') {
    return (
      <div className={pageClass}>
        {isPhone
          ? <button type="button" className="ht-link ht-back" onClick={back}>‹ All guides</button>
          : <button type="button" className="ht-link" onClick={back}>← All guides</button>}
        <div className="ht-numbers-page"><NumbersPanel /></div>
      </div>
    );
  }

  if (guide) {
    return (
      <div className={pageClass}>
        <GuidePage guide={guide} isPhone={isPhone} onBack={back} onOpen={open} navigate={navigate} />
      </div>
    );
  }

  return (
    <div className={pageClass}>
      <header className="ht-header">
        <div className="ht-title">
          <h1>How To</h1>
          {!isPhone && <p>Short guides for tagging and analysing GAA matches</p>}
        </div>
        <label className="ht-search">
          <IconSearch />
          <span className="ht-visually-hidden">Search guides</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isPhone ? 'Search guides' : 'Search guides, e.g. “2-pointer” or “report”'}
          />
        </label>
      </header>

      {!search && (
        <section className="ht-quick" aria-label="Quick start">
          <div className="ht-quick-intro">
            <strong>New here?</strong>
            <span>Your first match in three steps.</span>
            {!isPhone && <button type="button" className="ht-btn ht-btn-primary" onClick={() => navigate('/pitch')}>Start tagging</button>}
          </div>
          {QUICK.map((q) => (
            <button key={q.n} type="button" className="ht-quick-step" onClick={() => open(q.guide)}>
              <span className="ht-quick-num">{q.n}</span>
              <span><strong>{q.t}</strong><small>{q.d}</small></span>
            </button>
          ))}
          {isPhone && <button type="button" className="ht-btn ht-btn-primary ht-btn-block" onClick={() => navigate('/pitch')}>Start tagging</button>}
        </section>
      )}

      <div className="ht-body">
        <div className="ht-main">
          <div className="ht-chips" role="group" aria-label="Topics">
            {CATS.map((c) => (
              <button key={c} type="button" className={`ht-chip ${cat === c ? 'is-on' : ''}`} onClick={() => setCat(c)} aria-pressed={cat === c}>{c}</button>
            ))}
            {isPhone && <button type="button" className="ht-chip" onClick={() => open('numbers')}>The numbers</button>}
          </div>

          {shown.length === 0 && termHits.length === 0 && (
            <p className="ht-empty">No guides match “{search}”. Try a different word, for example “pitch”, “dataset” or “report”.</p>
          )}

          {isPhone ? (
            <div className="ht-list">
              {shown.map((g) => (
                <button key={g.id} type="button" className="ht-card ht-list-item" onClick={() => open(g.id)}>
                  <span className="ht-list-thumb">{g.thumb()}</span>
                  <span className="ht-list-text"><strong>{g.title}</strong><small>{g.blurb}</small></span>
                  <span className="ht-chevron" aria-hidden="true">›</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="ht-grid">
              {shown.map((g) => (
                <button key={g.id} type="button" className="ht-card ht-guide-card" onClick={() => open(g.id)}>
                  <span className="ht-card-thumb">{g.thumb()}<span className="ht-card-cat">{g.cat}</span></span>
                  <span className="ht-card-text">
                    <strong>{g.title}</strong>
                    <small>{g.blurb}</small>
                    <em>{g.steps.length} steps · {g.minutes} min →</em>
                  </span>
                </button>
              ))}
            </div>
          )}

          {termHits.length > 0 && (
            <section className="ht-card ht-term-hits" aria-label="Matching terms">
              {termHits.map((t) => (
                <div key={t.k}><strong>{t.k}</strong><span>{t.v}</span></div>
              ))}
            </section>
          )}

          {!search && (
            <a className="ht-card ht-further" href="/blog/GAACollect" target="_blank" rel="noopener noreferrer">
              <img src={GAACollectMain} alt="" />
              <span>
                <span className="ht-kicker">FURTHER READING</span>
                <strong>How to simply collect GAA statistics</strong>
                <small>A longer article on what to record and why.</small>
              </span>
            </a>
          )}
        </div>

        {!isPhone && <NumbersPanel compact />}
      </div>
    </div>
  );
}
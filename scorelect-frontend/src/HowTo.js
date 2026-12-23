// src/HowTo.js
// How To: short GAA guides with picture steps, laptop and phone.
// - the front page lists every guide in the order you need them: match day, analysis, your data, testing
// - each guide opens at /howto?guide=<id> (the browser Back button works)
// - lookup pages: ?guide=shotmap (pitch and colours), ?guide=numbers, ?guide=problems
// - add a YouTube link to a guide's `video` field later and it shows at the top of that guide
// - every pitch is the app's own GaaPitchMap, in the marker colours picked on the GAA Dashboard
import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import useIsPhone from './components/useIsPhone';
import { GaaPitchMap, GaaPitchLegend, loadMarkerColors, DEFAULT_MARKER_COLORS, MARKER_LABELS } from './components/GAAPitchMap';
import { PITCH_H, HALF } from './components/gaaData';
import './HowTo.css';

/* ============================== pictures ============================== */
// Simple drawings of the app, so the guides make sense before real screenshots exist.
const LILAC = '#c4b5fd';

// Shots in the shape GaaPitchMap expects: fx = metres out from the goal line, fy = metres across
const shot = (fx, fy, kind, isPlaced = false) => ({ _id: `${fx}-${fy}`, fx, fy, kind, ev: { isPlaced } });

// The same match is used in every picture
const MATCH_SHOTS = [
  shot(18, 58, 'point'),
  shot(9, 44, 'goal'),
  shot(24, 30, 'miss'),
  shot(34, 18, 'point'),
  shot(30, 68, 'miss'),
  shot(30, 38, 'point', true),
  shot(16, 34, 'blocked'),
];
const OUTSIDE_ARC = { fx: 34, fy: 18 };

// GaaPitchMap shows 50m when it is upright and no shot is further out than 46m
const UPRIGHT_DEPTH = 50;

// Names for the lines, placed for each way round: [text, x, y, anchor, highlighted]
const LINE_LABELS = {
  left: [['13m', 12.4, 4, 'end'], ['20m', 19.5, 8, 'end'], ['45m', 44.4, 4, 'end'], ['65m', 64.4, 4, 'end'],
    ['Worth 1', 26.4, 45, 'middle'], ['40m arc', 27.5, 64, 'middle', true], ['Worth 2', 55, 45, 'middle', true]],
  up: [['13m', 86.5, 12, 'end'], ['20m', 86.5, 19, 'end'], ['45m', 86.5, 44, 'end'],
    ['Worth 1', 44, 27.5, 'middle'], ['40m arc', 44, 38, 'middle', true], ['Worth 2', 13, 41, 'middle', true]],
};

// The app's pitch, turned the way the app shows it: goal at the top on a phone, on the left on a laptop.
// The finger tap and the line names are drawn on a second layer over it.
function Pitch({ shots = [], tap, showLabels = false, upright, label }) {
  const isPhone = useIsPhone();
  const vertical = upright ?? isPhone;
  const tapAt = tap && (vertical ? [PITCH_H - tap.fy, tap.fx] : [tap.fx, tap.fy]);
  return (
    <div className="ht-pitch">
      <GaaPitchMap shots={shots} colors={loadMarkerColors()} vertical={vertical} dotR={1.7} label={label} />
      {(tap || showLabels) && (
        <svg className="ht-pitch-over" viewBox={vertical ? `0 0 ${PITCH_H} ${UPRIGHT_DEPTH}` : `0 0 ${HALF} ${PITCH_H}`} aria-hidden="true">
          {showLabels && (
            <>
              <g transform={vertical ? `matrix(0 1 -1 0 ${PITCH_H} 0)` : undefined}>
                <path d={`M20 0V9.36A40 40 0 0 1 20 78.64V${PITCH_H}H${HALF}V0Z`} fill="#ffe14d" fillOpacity=".13" />
                <path d="M20 9.36A40 40 0 0 1 20 78.64" fill="none" stroke="#ffe14d" strokeWidth=".6" />
              </g>
              <g fontSize="3.1" fontWeight="600">
                {LINE_LABELS[vertical ? 'up' : 'left'].map(([text, x, y, anchor, highlighted]) => (
                  <text key={text} x={x} y={y} textAnchor={anchor} fill={highlighted ? '#ffe14d' : '#fff'}>{text}</text>
                ))}
              </g>
            </>
          )}
          {tapAt && (
            <g transform={`translate(${tapAt[0]} ${tapAt[1]})`}>
              <circle r="4.5" fill="none" stroke="#fff" strokeWidth=".6" opacity=".85" />
              <circle r="1.6" fill="#fff" />
              <path d="M0 0l0 8.6l2-1.7l1.5 3.4l1.7-.8l-1.5-3.3l2.7-.2z" fill="#fff" stroke="#111" strokeWidth=".3" strokeLinejoin="round" />
            </g>
          )}
        </svg>
      )}
    </div>
  );
}

function PitchArt({ note, legend, ...pitch }) {
  return (
    <div className="ht-art ht-art-pitch">
      <Pitch {...pitch} />
      {note && <span className="ht-art-note">{note}</span>}
      {legend && <GaaPitchLegend colors={loadMarkerColors()} className="ht-legend" />}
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
              <span key={it} style={i === g.on ? { background: g.color || LILAC, borderColor: '#fff', color: '#0f0f1a' } : undefined}>{it}</span>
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
const CHART_ACTUAL = [[10, 72], [103, 50], [197, 34], [290, 20]];
function ChartArt({ label = 'Score vs xScore', solid = 'What happened', dashed = 'What was expected' }) {
  return (
    <div className="ht-art ht-art-panel">
      <span className="ht-art-label">{label}</span>
      <svg viewBox="0 0 300 110" className="ht-art-chart">
        <path d="M10 100H290" stroke="rgba(255,255,255,.15)" />
        <polyline points={CHART_ACTUAL.map((p) => p.join(',')).join(' ')} fill="none" stroke="#a78bfa" strokeWidth="3" />
        <polyline points="10,64 103,58 197,48 290,40" fill="none" stroke="#9a9ab8" strokeWidth="2" strokeDasharray="6 5" />
        {CHART_ACTUAL.map(([x, y]) => <circle key={x} cx={x} cy={y} r="4" fill="#a78bfa" />)}
      </svg>
      <div className="ht-art-axis"><span>5 Sep</span><span>19 Sep</span><span>3 Oct</span><span>17 Oct</span></div>
      <div className="ht-art-lines"><span><i />{solid}</span><span><i className="is-dashed" />{dashed}</span></div>
    </div>
  );
}

// Team against opponents, with bars
function H2HArt() {
  const rows = [['2-16 (22)', 'Score', '2-11 (17)', 56], ['27', 'Shots', '25', 52], ['56%', 'Accuracy', '48%', 54], ['3/9', '2-pointers', '1/6', 67]];
  return (
    <div className="ht-art ht-art-panel">
      <div className="ht-art-h2h-head"><span style={{ borderLeftColor: '#a78bfa' }}><small>TEAM</small>Bective</span><b>vs</b><span style={{ borderRightColor: '#94a3b8' }}><small>AGAINST</small>Navan O&apos;M</span></div>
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
        <Pitch shots={MATCH_SHOTS} upright />
        <span className="ht-art-page-lines">{[0, 1, 2, 3, 4].map((i) => <i key={i} />)}</span>
      </div>
      <span className="ht-art-cta">Download PDF</span>
    </div>
  );
}

/* ============================== content ============================== */
export const GUIDES = [
  /* ---------- match day ---------- */
  {
    id: 'setup',
    cat: 'Tagging',
    title: 'Set up a match',
    blurb: 'Team names, kit colours and your squad',
    minutes: 2,
    tryIt: { label: 'Open the pitch', path: '/pitch' },
    video: null,
    steps: [
      {
        title: 'Open the pitch',
        text: 'Choose Tag a new match on Home, or Pitch in the menu. If the teams are not set up yet, tap the pitch and the Set up match window opens.',
        tip: 'Do this before throw-in, so you are ready for the first shot.',
        art: () => <PitchArt tap={{ fx: 30, fy: 44 }} />,
      },
      {
        title: 'Enter both team names',
        text: 'You need two different names. Pick a kit colour for each team so their shots are easy to tell apart.',
        tip: 'Spell a team the same way every time. Player Data and Team Trends group games by team name.',
        art: () => <FormArt fields={[{ label: 'Home team', value: 'Bective', swatch: '#a78bfa' }, { label: 'Away team', placeholder: 'Team name', error: 'Enter the away team name' }]} />,
      },
      {
        title: 'Add your squad',
        text: 'Type in your players, or use Paste list to add a whole team sheet at once. Put one player on each line.',
        art: () => <FormArt fields={[{ label: 'Paste list', tall: true, value: '11 C. Nolan\n13 D. Ferris\n14 S. Keane\n15 A. Byrne' }]} button="Add players" />,
      },
      {
        title: 'Save the setup',
        text: 'Both team names now show in the score strip above the pitch. You are ready to tag.',
        art: () => <TilesArt tiles={[{ l: 'Bective', v: '0-00', s: 'home' }, { l: "Navan O'M", v: '0-00', s: 'away' }]} />,
      },
    ],
  },
  {
    id: 'tag',
    cat: 'Tagging',
    title: 'Tag a shot',
    blurb: 'Tap the spot, then the result and player',
    minutes: 2,
    tryIt: { label: 'Open the pitch', path: '/pitch' },
    video: null,
    steps: [
      {
        title: 'Tap where the shot was taken',
        text: 'Tap the spot the player kicked from, not where the ball ended up. On a phone the goal is at the top. On a laptop it is on the left.',
        tip: 'Be careful near the 40m arc. Where you tap decides if a point counts as 1 or 2.',
        art: () => <PitchArt tap={OUTSIDE_ARC} note="Outside the arc: worth 2" />,
      },
      {
        title: 'Pick the result',
        text: 'Choose what happened: Point, Goal, Wide, Short and so on. For a 2-pointer, choose Point. Scorelect adds the 2 for you.',
        art: () => <SheetArt groups={[{ label: 'What happened?', items: ['Point', 'Goal', 'Wide', 'Short'], on: 0, color: DEFAULT_MARKER_COLORS.point }]} />,
      },
      {
        title: 'Pick the type',
        text: 'Choose From play, Free, Mark or 45. A 45 is always worth 1, even though it is taken outside the arc.',
        art: () => <SheetArt groups={[{ label: 'Type', items: ['From play', 'Free', 'Mark', '45'], on: 0 }]} />,
      },
      {
        title: 'Pick the player',
        text: 'Choose who took the shot. Their tally in the player list updates straight away.',
        art: () => <ListArt title="Bective" rows={[{ t: '#11 C. Nolan', s: '3 shots', right: '0-02', on: true }, { t: '#14 S. Keane', s: '2 shots', right: '0-01' }, { t: '#15 A. Byrne', s: '1 shot', right: '1-00' }]} />,
      },
      {
        title: 'Check the dot and the score',
        text: 'The colour shows the result, and a white ring means a placed ball. The score at the top updates too.',
        art: () => <PitchArt shots={MATCH_SHOTS} legend />,
      },
      {
        title: 'Tag both teams',
        text: 'Tag every shot for both sides, misses included. Without them the score, accuracy and Win/Draw/Loss will be wrong.',
        art: () => <TilesArt tiles={[{ l: 'Bective', v: '2-16', s: '27 shots' }, { l: "Navan O'M", v: '2-11', s: '25 shots' }]} />,
      },
    ],
  },
  {
    id: 'save',
    cat: 'Tagging',
    title: 'Save a game',
    blurb: 'Name it, date it and pick a dataset',
    minutes: 1,
    tryIt: { label: 'Open the pitch', path: '/pitch' },
    video: null,
    steps: [
      {
        title: 'Check the score',
        text: 'At full time, compare the score at the top of the pitch with the real result. If they differ, a shot is missing or tagged wrongly.',
        art: () => <TilesArt tiles={[{ l: 'Bective', v: '2-16', s: '27 shots' }, { l: "Navan O'M", v: '2-11', s: '25 shots' }]} />,
      },
      {
        title: 'Name the game',
        text: 'Save the game from the pitch page. Name it Home_Away_Competition, with an underscore between each part.',
        tip: 'Bective_Navan_Championship_R1 shows as "Bective v Navan Championship R1" across Scorelect.',
        art: () => <FormArt fields={[{ label: 'Game name', value: 'Bective_Navan_Championship_R1' }]} />,
      },
      {
        title: 'Add the match date',
        text: 'Use the day the match was played. It puts the game in the right order in Saved Games, Home and Team Trends.',
        art: () => <FormArt fields={[{ label: 'Match date', value: '05/09/2026' }]} />,
      },
      {
        title: 'Choose a dataset',
        text: 'A dataset is a group of games, such as one team\'s season. Pick one you have, or type a new name.',
        tip: 'Keep a season in one dataset. GAA Analysis and Home show one dataset at a time.',
        art: () => <ListArt title="Dataset" rows={[{ t: 'Bective2026', s: '34 games', on: true }, { t: 'Bective2025', s: '28 games' }, { t: 'County U20', s: '9 games' }]} />,
      },
    ],
  },

  /* ---------- analysis ---------- */
  {
    id: 'review',
    cat: 'Analysis',
    title: 'Review a match',
    blurb: 'From saved game to report, start to finish',
    minutes: 5,
    tryIt: { label: 'Open Saved Games', path: '/saved-games' },
    video: null,
    steps: [
      {
        title: 'Open the game',
        text: 'In Saved Games, find the match and choose Analyse. GAA Analysis opens with just that game.',
        art: () => <SheetArt groups={[{ label: 'Bective v Navan', items: ['Open', 'Analyse'], on: 1 }]} />,
      },
      {
        title: 'Compare the teams',
        text: 'Start with shots and accuracy. They tell you if the match was decided by making more chances or by taking them better.',
        art: () => <H2HArt />,
      },
      {
        title: 'Look at where the shots came from',
        text: 'Filter to one team and look at the shot map. Look for places where several misses sit close together.',
        art: () => <PitchArt shots={MATCH_SHOTS} legend />,
      },
      {
        title: 'Look at the players',
        text: 'Compare each player\'s score with what was expected. One match is a small sample, so check Team Trends before you judge anyone.',
        art: () => <ListArt rows={[{ t: 'C. Nolan', s: 'Bective · 9 shots', right: '+1.6', tone: 'up' }, { t: 'D. Ferris', s: 'Bective · 6 shots', right: '-0.8', tone: 'down' }]} />,
      },
      {
        title: 'Download the report',
        text: 'Choose Report / PDF at the top (on a phone, the download icon), then Download PDF. You get one page to print or send.',
        art: () => <ReportArt />,
      },
    ],
  },
  {
    id: 'analysis',
    cat: 'Analysis',
    title: 'Use GAA Analysis',
    blurb: 'Filters, totals, shot map and team comparison',
    minutes: 3,
    tryIt: { label: 'Open GAA Analysis', path: '/analysis/gaa-dashboard' },
    video: null,
    steps: [
      {
        title: 'Choose your data',
        text: 'Choose Analysis in the menu. It opens with the dataset you used last. Change it in the Data box at the top (on a phone, tap Data).',
        art: () => <ListArt title="Data" rows={[{ t: 'Bective2026', s: '34 games', on: true }, { t: 'Shared: Club analysis', s: 'shared with you' }, { t: 'Upload a file', s: 'JSON or CSV' }]} />,
      },
      {
        title: 'Filter',
        text: 'Narrow it down by Match, Game, Team, Player or Action. On a phone, tap Filters. Each filter shows as a chip; tap a chip to remove it.',
        art: () => <SheetArt groups={[{ label: 'Filters on', items: ['Bective v Navan ×', 'C. Nolan ×'], cols: 2 }]} />,
      },
      {
        title: 'Read the totals',
        text: 'The tiles show the score against what was expected, shots, accuracy, misses and 2-pointers (scored out of taken).',
        art: () => <TilesArt tiles={[{ l: 'Score', v: '22', s: '+2.3 vs xScore', tone: 'up' }, { l: '2-pointers', v: '3', s: '3/9 (33%)', accent: true }, { l: 'Shots', v: '27', s: '56% accuracy' }]} />,
      },
      {
        title: 'Explore the shot map',
        text: 'Every shot is a dot. Click or tap one to see the player, distance, result, xP and xScore.',
        tip: 'Use the cog button to change the shot colours.',
        art: () => <PitchArt shots={MATCH_SHOTS} tap={OUTSIDE_ARC} />,
      },
      {
        title: 'Compare teams',
        text: 'The team with the most shots is compared with all its opponents. Pick another team, or one opponent, at the top. Choose Show frees, marks, 45s for more rows.',
        art: () => <H2HArt />,
      },
      {
        title: 'Sort the players',
        text: 'Top scorers sit beside the shot map. Below that, sort the full player table by any column (on a phone, use Sort on the player cards).',
        art: () => <ListArt rows={[{ t: 'C. Nolan', s: 'Bective · 9 shots', right: '+1.6', tone: 'up' }, { t: 'M. Coyne', s: 'Navan · 8 shots', right: '+0.4', tone: 'up' }, { t: 'D. Ferris', s: 'Bective · 6 shots', right: '-0.8', tone: 'down' }]} />,
      },
    ],
  },
  {
    id: 'report',
    cat: 'Analysis',
    title: 'Download a report',
    blurb: 'A one-page A4 PDF of a match or season',
    minutes: 1,
    tryIt: { label: 'Open GAA Analysis', path: '/analysis/gaa-dashboard' },
    video: null,
    steps: [
      {
        title: 'Set your filters',
        text: 'The report shows whatever is chosen in GAA Analysis: a season, one match, one team or one player.',
        art: () => <SheetArt groups={[{ label: 'Filters on', items: ['Bective v Navan ×', 'Bective ×'], cols: 2 }]} />,
      },
      {
        title: 'Open the preview',
        text: 'Choose Report / PDF at the top (on a phone, the download icon). Check that the right match and teams are showing.',
        art: () => <SheetArt groups={[{ label: 'GAA Analysis', items: ['Data', 'Filters', 'Report / PDF'], on: 2 }]} />,
      },
      {
        title: 'Download the PDF',
        text: 'Choose Download PDF. You get one A4 page with the key numbers, shot map, team comparison and top scorers.',
        art: () => <ReportArt />,
      },
    ],
  },
  {
    id: 'players',
    cat: 'Analysis',
    title: 'Use Player Data',
    blurb: 'Who is scoring, and who beats expected',
    minutes: 2,
    tryIt: { label: 'Open Player Data', path: '/player-data-gaa' },
    video: null,
    steps: [
      {
        title: 'Pick what to include',
        text: 'Choose the year, games and shot type at the top. On a phone, tap Filters.',
        tip: 'Choose From play to compare players fairly. Free takers score more because they get more shots.',
        art: () => <SheetArt groups={[{ label: 'Shot type', items: ['All', 'From play', 'Placed'], on: 1 }]} />,
      },
      {
        title: 'Read the leaderboard',
        text: 'Each player shows their score, shots and accuracy, and their score against what was expected. Green means better than expected.',
        art: () => <ListArt rows={[{ t: 'C. Nolan', s: '74% accuracy', right: '+9.2', tone: 'up' }, { t: 'S. Keane', s: '58% accuracy', right: '+3.1', tone: 'up' }, { t: 'A. Byrne', s: '51% accuracy', right: '-1.4', tone: 'down' }]} />,
      },
      {
        title: 'Open a player',
        text: 'Click a player, or tap their card on a phone, to see all their numbers.',
        art: () => <TilesArt tiles={[{ l: 'Score', v: '3-62', s: '+9.2 vs xScore', tone: 'up' }, { l: 'Shots', v: '82', s: '74% accuracy' }]} />,
      },
    ],
  },
  {
    id: 'trends',
    cat: 'Analysis',
    title: 'Use Team Trends',
    blurb: 'Follow a team or player match by match',
    minutes: 1,
    tryIt: { label: 'Open Player Data', path: '/player-data-gaa' },
    video: null,
    steps: [
      {
        title: 'Open it from Player Data',
        text: 'Go to Player Data and choose Team Trends. The filters you set there stay on.',
        art: () => <SheetArt groups={[{ label: 'Player Data', items: ['Filters', 'Team Trends'], on: 1 }]} />,
      },
      {
        title: 'Choose a team or player',
        text: 'Pick the team, then a player if you want one. Leave Player on All players to see the whole team.',
        art: () => <FormArt fields={[{ label: 'Team', value: 'Bective' }, { label: 'Player', value: 'All players' }]} />,
      },
      {
        title: 'Choose what to plot',
        text: 'Pick Score vs xScore, Points vs xP, Goals vs xG, or Shots. When the solid line is above the dashed line, they scored more than expected.',
        art: () => <ChartArt />,
      },
      {
        title: 'Check a match',
        text: 'Hover over or tap a point to see the opponent and the numbers. Every match is also listed under the chart.',
        art: () => <ListArt rows={[{ t: 'v Navan', s: '5 Sep · 27 shots', right: '+2.3', tone: 'up' }, { t: 'v Trim', s: '19 Sep · 22 shots', right: '-1.1', tone: 'down' }]} />,
      },
    ],
  },

  /* ---------- your data ---------- */
  {
    id: 'saved',
    cat: 'Your data',
    title: 'Manage saved games',
    blurb: 'Find, open, move and delete games',
    minutes: 2,
    tryIt: { label: 'Open Saved Games', path: '/saved-games' },
    video: null,
    steps: [
      {
        title: 'Pick a dataset',
        text: 'Your datasets are listed on the left (on a phone, along the top).',
        art: () => <ListArt rows={[{ t: 'Bective2026', s: '34 games', on: true }, { t: 'Bective2025', s: '28 games' }]} />,
      },
      {
        title: 'Find a game',
        text: 'Games are grouped by month. Search by team, name or date, or change the sort order.',
        art: () => <ListArt title="September 2026" rows={[{ t: 'Bective v Navan', s: '5 Sep · 52 shots' }, { t: 'Bective v Trim', s: '19 Sep · 47 shots' }]} />,
      },
      {
        title: 'Open or analyse it',
        text: 'Open puts the game back on the pitch so you can keep tagging. Analyse shows that game in GAA Analysis. Analyse dataset shows every game in the dataset.',
        art: () => <SheetArt groups={[{ label: 'Bective v Navan', items: ['Open', 'Analyse'], on: 0 }]} />,
      },
      {
        title: 'Move or delete a game',
        text: 'Choose ⋯ on the game, then move it to another dataset or delete it.',
        art: () => <ListArt rows={[{ t: 'Bective v Navan', s: '5 Sep · 52 shots', right: '⋯', on: true }, { t: 'Move to another dataset' }, { t: 'Delete game' }]} />,
      },
      {
        title: 'Delete a whole dataset',
        text: 'This deletes every game in it, so Scorelect asks you to type the dataset name first. Check the number of games on the button.',
        art: () => <FormArt fields={[{ label: 'Type Bective2026 to confirm', value: 'Bective2026' }]} button="Delete 34 games" />,
      },
    ],
  },
  {
    id: 'shared',
    cat: 'Your data',
    title: 'Use shared data and files',
    blurb: 'Datasets from others, and JSON or CSV files',
    minutes: 1,
    tryIt: { label: 'Open GAA Analysis', path: '/analysis/gaa-dashboard' },
    video: null,
    steps: [
      {
        title: 'Find a shared dataset',
        text: 'Datasets someone shared with you are marked Shared. You will see them in Saved Games and in the Data box in GAA Analysis.',
        art: () => <ListArt title="Data" rows={[{ t: 'Bective2026', s: '34 games' }, { t: 'Shared: Club analysis', s: 'shared with you', on: true }]} />,
      },
      {
        title: 'Know what you can do',
        text: 'You can analyse and download a shared dataset. You cannot change it, or move or delete its games.',
        art: () => <ListArt title="Shared: Club analysis" rows={[{ t: 'Analyse', right: 'Yes', tone: 'up' }, { t: 'Download', right: 'Yes', tone: 'up' }, { t: 'Change or delete', right: 'No', tone: 'down' }]} />,
      },
      {
        title: 'Upload a file',
        text: 'In GAA Analysis, open the Data box and choose Upload a file. Use a JSON or CSV file exported from Scorelect.',
        art: () => <ListArt title="Data" rows={[{ t: 'Bective2026', s: '34 games' }, { t: 'Upload a file', s: 'JSON or CSV', on: true }]} />,
      },
    ],
  },

  /* ---------- strength and fitness testing ---------- */
  {
    id: 'testing-setup',
    cat: 'Testing',
    title: 'Set up a test',
    blurb: 'Add your players and the tests you use',
    minutes: 2,
    tryIt: { label: 'Open Testing', path: '/testing' },
    video: null,
    steps: [
      {
        title: 'Add your players',
        text: 'Open Testing in the menu and choose Players. Type or paste one player on each line, then choose Add players. You only do this once.',
        art: () => <FormArt fields={[{ label: 'Add players', tall: true, value: 'C. Nolan\nD. Ferris\nS. Keane\nA. Byrne' }]} button="Add players" />,
      },
      {
        title: 'Choose the type of test',
        text: 'Choose Add a test, then Strength or Fitness. Give it a name, such as Bench press or Bronco.',
        art: () => <SheetArt groups={[{ label: 'Type of test', items: ['Strength', 'Fitness'], on: 0 }]} />,
      },
      {
        title: 'Say what you record',
        text: 'For a lift, choose Weight, then the rep max and the unit. For a run such as the Bronco, choose Time and min:sec.',
        art: () => <SheetArt groups={[{ label: 'What do you record?', items: ['Weight', 'Reps', 'Time', 'Distance'], cols: 2, on: 0 }, { label: 'Rep max', items: ['1 rep', '3 rep', '5 rep', 'Other'], on: 1 }]} />,
      },
      {
        title: 'Say which result is better',
        text: 'Choose Higher for weights, reps and jumps. Choose Lower for runs, so a faster time counts as an improvement. Then save the test.',
        tip: 'Check this before you record. Once a test has results, you can only change its name and notes.',
        art: () => <SheetArt groups={[{ label: 'Which result is better?', items: ['Higher', 'Lower'], on: 0 }]} />,
      },
    ],
  },
  {
    id: 'testing-record',
    cat: 'Testing',
    title: 'Record test results',
    blurb: 'Enter the whole squad in one list',
    minutes: 2,
    tryIt: { label: 'Open Testing', path: '/testing' },
    video: null,
    steps: [
      {
        title: 'Pick the test and date',
        text: 'Choose Record results, then the test and the day it was done.',
        tip: 'Use one date for the whole session. The squad average is worked out for each date.',
        art: () => <FormArt fields={[{ label: 'Test', value: 'Bronco' }, { label: 'Test date', value: '11/12/2026' }]} />,
      },
      {
        title: 'Enter each result',
        text: 'Type a result beside each player. Press Enter to move to the next one. For times, type 453 and it becomes 4:53.',
        art: () => <ListArt title="Bronco" rows={[{ t: 'C. Nolan', s: 'Last: 5:01', right: '4:53', on: true }, { t: 'D. Ferris', s: 'Last: 5:14', right: '5:09' }, { t: 'S. Keane', s: 'Last: 4:54', right: '4:48' }]} />,
      },
      {
        title: 'Leave blanks for missing players',
        text: 'If a player was not tested, leave them blank. They keep their last result and do not count in that day\'s average.',
        art: () => <ListArt title="Bronco" rows={[{ t: 'A. Byrne', s: 'Last: 4:59', right: '5:02' }, { t: 'T. Farrell', s: 'Last: 4:57', right: 'Not tested' }]} />,
      },
      {
        title: 'Check the change, then save',
        text: 'Each player shows the change since their last test. A very big change is often a typing mistake, so check it before you save.',
        art: () => <ListArt rows={[{ t: 'C. Nolan', s: '4:53', right: '8s faster', tone: 'up' }, { t: 'A. Byrne', s: '5:02', right: '3s slower', tone: 'down' }]} />,
      },
    ],
  },
  {
    id: 'testing-trends',
    cat: 'Testing',
    title: 'Track player progress',
    blurb: 'Squad averages, player trends and corrections',
    minutes: 2,
    tryIt: { label: 'Open Testing', path: '/testing' },
    video: null,
    steps: [
      {
        title: 'Look at the squad',
        text: 'Pick a test on the left (on a phone, at the top). You will see the squad average, the best result and how many players improved.',
        art: () => <TilesArt tiles={[{ l: 'Squad average', v: '87.1 kg', s: 'Bench press' }, { l: 'Improved', v: '5 of 7', s: 'since their last test' }]} />,
      },
      {
        title: 'Open a player',
        text: 'Choose a player\'s name to see their results over time. The solid line is the player and the dashed line is the squad average.',
        tip: 'Up is always better. For runs, faster times are at the top of the chart.',
        art: () => <ChartArt label="Bronco" solid="C. Nolan" dashed="Squad average" />,
      },
      {
        title: 'Change the dates',
        text: 'Use Dates to show all results, the last 6 months or one year.',
        art: () => <SheetArt groups={[{ label: 'Dates', items: ['All dates', 'Last 6 months', '2026'], on: 1 }]} />,
      },
      {
        title: 'Fix a mistake',
        text: 'Choose Edit beside a result to change the result or its date, or to delete it.',
        art: () => <ListArt title="Bench press" rows={[{ t: '9 Dec 2026', s: '85 kg', right: 'Edit', on: true }, { t: '2 Sep 2026', s: '80 kg', right: 'Edit' }]} />,
      },
    ],
  },
];

export const TERMS = [
  { k: '2-pointer', v: 'A point from outside the 40m arc. It counts as 2. A 45 always counts as 1.' },
  { k: 'xP (expected points)', v: 'The chance of a shot going over, from 0 to 1. An xP of 0.26 means about 1 in 4 go over from there.' },
  { k: 'xG (expected goals)', v: 'The same idea for goal attempts.' },
  { k: 'xScore', v: 'What a shot is worth on average. It is xP (doubled outside the arc) plus 3 times xG.' },
  { k: '+/- vs expected', v: 'Score minus xScore. Above 0 means better finishing than an average player from the same spots.' },
  { k: 'Accuracy', v: 'Shots scored out of shots taken.' },
  { k: 'Placed ball', v: 'A free, mark, 45 or penalty.' },
  { k: 'Rep max', v: 'The most a player can lift for a set number of reps. A 3 rep max is the most they can lift 3 times in a row.' },
  { k: 'Bronco', v: 'A timed 1,200m shuttle run: 20m, 40m and 60m out and back, 5 times.' },
  { k: 'Dataset', v: 'A group of saved games, such as one team\'s season.' },
];

export const PROBLEMS = [
  { q: 'The Set up match window keeps opening', a: 'Enter both team names. They must be different from each other.' },
  { q: 'A 2-pointer only counted as 1', a: 'The tap was inside the 40m arc, or the shot was tagged as a 45. A 45 is always worth 1.' },
  { q: 'The score or Win/Draw/Loss is wrong', a: 'A shot is missing or has the wrong result, team or type. Tag every shot for both teams.' },
  { q: 'A saved game is missing from GAA Analysis', a: 'Check the Data box is on the right dataset, then remove any filters. Only one dataset shows at a time.' },
  { q: 'The totals look too low', a: 'A filter is probably still on. On a phone, tap a filter chip to remove it.' },
  { q: 'The same team is listed twice', a: 'Its name was spelled in two ways. Games are grouped by team name, so use one spelling every time.' },
  { q: 'Games are in the wrong order', a: 'Check the match date on each game. Games are ordered by the date played.' },
  { q: 'The report shows the wrong match or players', a: 'The report follows the filters in GAA Analysis. Change them, then open the report again.' },
  { q: 'I cannot move or delete a game', a: 'The dataset is shared with you. You can analyse and download it, but not change it.' },
  { q: 'A faster time shows as slower progress', a: 'The test was set up with Higher as the better result. Once it has results this is fixed, so add the test again and choose Lower.' },
  { q: 'I cannot change how a test is measured', a: 'It already has results. You can still change its name and notes. To measure it another way, add a new test.' },
];

const GROUPS = [
  { title: 'On match day', cat: 'Tagging' },
  { title: 'After the match', cat: 'Analysis' },
  { title: 'Your data', cat: 'Your data' },
  { title: 'Strength and fitness', cat: 'Testing' },
];
// Laptop columns on the front page. 'lookup' is the Look something up list.
const COLUMNS = [['Tagging', 'Testing'], ['Analysis'], ['Your data', 'lookup']];
const LOOKUPS = [
  { id: 'shotmap', title: 'Pitch and shot colours', blurb: 'What the lines and dots mean' },
  { id: 'numbers', title: 'The numbers', blurb: 'xP, xG, xScore, rep max and more' },
  { id: 'problems', title: 'Fix a problem', blurb: 'Quick answers when something looks wrong' },
];
const FIRST_MATCH = [
  { t: 'Set up the match', d: 'Team names and squad', guide: 'setup' },
  { t: 'Tag every shot', d: 'Tap the spot, pick the result', guide: 'tag' },
  { t: 'Save the game', d: 'Name, date and dataset', guide: 'save' },
  { t: 'Review it', d: 'Shot map, players and report', guide: 'review' },
];
const COLOUR_KEY = [
  { kind: 'point', d: '1, or 2 from outside the arc' },
  { kind: 'goal', d: 'Worth 3' },
  { kind: 'miss', d: 'Wide, short and so on' },
  { kind: 'blocked', d: 'Stopped by a defender' },
];

/* ============================== search ============================== */
// "2-pointer", "2 pointer" and "2 Pointer" all match
const clean = (s) => s.toLowerCase().replace(/-/g, ' ');
const hasWords = (text, q) => {
  const t = clean(text);
  return clean(q).split(/\s+/).filter(Boolean).every((w) => t.includes(w));
};
const guideText = (g) => [g.title, g.blurb, g.cat, ...g.steps.map((s) => `${s.title} ${s.text} ${s.tip || ''}`)].join(' ');

function youtubeEmbed(url) {
  const m = String(url || '').match(/(?:youtu\.be\/|v=|embed\/)([\w-]{6,})/);
  return m ? `https://www.youtube.com/embed/${m[1]}` : null;
}

/* ============================== pieces ============================== */
const IconSearch = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
);

function RowLink({ title, blurb, meta, onClick }) {
  return (
    <button type="button" className="ht-row" onClick={onClick}>
      <span className="ht-row-text"><strong>{title}</strong><small>{blurb}</small></span>
      {meta && <span className="ht-row-meta">{meta}</span>}
      <span className="ht-chevron" aria-hidden="true">›</span>
    </button>
  );
}

function ShotMapKey() {
  const colors = loadMarkerColors();
  return (
    <div className="ht-key">
      <div className="ht-art">
        <Pitch showLabels label="Half a pitch. Points from outside the 40 metre arc are worth 2, inside are worth 1." />
      </div>
      <ul className="ht-key-list">
        {COLOUR_KEY.map((c) => (
          <li key={c.kind}>
            <i style={{ background: colors[c.kind], borderColor: colors[c.kind] }} />
            <span><strong>{MARKER_LABELS[c.kind]}</strong><small>{c.d}</small></span>
          </li>
        ))}
        <li>
          <i style={{ borderColor: '#fff' }} />
          <span><strong>White ring</strong><small>Placed ball: free, mark, 45 or penalty</small></span>
        </li>
      </ul>
    </div>
  );
}

function Definitions({ items }) {
  return (
    <dl className="ht-defs">
      {items.map((t) => <div key={t.k}><dt>{t.k}</dt><dd>{t.v}</dd></div>)}
    </dl>
  );
}

const problemsAsDefs = (list) => list.map((p) => ({ k: p.q, v: p.a }));

/* ============================== inside pages ============================== */
function SideNav({ current, onBack, onOpen }) {
  const item = (id, title) => (
    <button key={id} type="button" className={`ht-nav-item ${id === current ? 'is-on' : ''}`} onClick={() => onOpen(id)} aria-current={id === current ? 'page' : undefined}>
      {title}
    </button>
  );
  return (
    <nav className="ht-side" aria-label="Guides">
      <button type="button" className="ht-link" onClick={onBack}>← All guides</button>
      {GROUPS.map((grp) => (
        <React.Fragment key={grp.cat}>
          <span className="ht-nav-head">{grp.title}</span>
          {GUIDES.filter((g) => g.cat === grp.cat).map((g) => item(g.id, g.title))}
        </React.Fragment>
      ))}
      <span className="ht-nav-head">Look something up</span>
      {LOOKUPS.map((l) => item(l.id, l.title))}
    </nav>
  );
}

function GuideSteps({ guide, isPhone, navigate }) {
  const embed = youtubeEmbed(guide.video);
  const tryIt = (
    <button type="button" className="ht-btn" onClick={() => navigate(guide.tryIt.path)}>{guide.tryIt.label}</button>
  );
  return (
    <>
      <header className="ht-guide-head">
        <div>
          <h1>{guide.title}</h1>
          <p>{guide.blurb} · {guide.steps.length} steps, about {guide.minutes} min</p>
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
          <li key={s.title} className="ht-step">
            <span className="ht-num" aria-hidden="true">{i + 1}</span>
            <div className="ht-step-text">
              <h2>{s.title}</h2>
              <p>{s.text}</p>
              {s.tip && <p className="ht-tip"><strong>Tip:</strong> {s.tip}</p>}
            </div>
            <div className="ht-step-art" aria-hidden="true">{s.art()}</div>
          </li>
        ))}
      </ol>

      {isPhone && <div className="ht-sticky">{tryIt}</div>}
    </>
  );
}

function LookupPage({ lookup }) {
  return (
    <>
      <header className="ht-guide-head"><div><h1>{lookup.title}</h1><p>{lookup.blurb}</p></div></header>
      {lookup.id === 'shotmap' && (
        <>
          <ShotMapKey />
          <p className="ht-para">The 40m arc is measured from the middle of the goal and starts at the 20m line. To change the shot colours, use the cog button in GAA Analysis. This page uses the colours you pick.</p>
        </>
      )}
      {lookup.id === 'numbers' && (
        <>
          <Definitions items={TERMS} />
          <div className="ht-example">
            <h2>Example: a shot from 45m out</h2>
            <p>It has an xP of 0.26. It is outside the arc, so its xScore is 0.26 × 2 = 0.52. If it goes over it adds 2 to the score, which is 1.48 better than expected.</p>
          </div>
        </>
      )}
      {lookup.id === 'problems' && <Definitions items={problemsAsDefs(PROBLEMS)} />}
    </>
  );
}

/* ============================== page ============================== */
export default function HowTo() {
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');

  const id = params.get('guide');
  const guide = GUIDES.find((g) => g.id === id);
  const lookup = LOOKUPS.find((l) => l.id === id);
  const q = search.trim();

  const go = (next) => {
    setParams(next);
    window.scrollTo({ top: 0 });
  };
  const open = (guideId) => go({ guide: guideId });
  const back = () => go({});

  const found = useMemo(() => (q ? {
    guides: GUIDES.filter((g) => hasWords(guideText(g), q)),
    terms: TERMS.filter((t) => hasWords(`${t.k} ${t.v}`, q)),
    problems: PROBLEMS.filter((p) => hasWords(`${p.q} ${p.a}`, q)),
  } : null), [q]);

  const pageClass = `ht-page ${isPhone ? 'is-phone' : ''}`;

  if (guide || lookup) {
    return (
      <div className={pageClass}>
        <div className="ht-inside">
          {isPhone
            ? <button type="button" className="ht-link ht-back" onClick={back}>‹ All guides</button>
            : <SideNav current={id} onBack={back} onOpen={open} />}
          <main className={`ht-guide ${guide && isPhone ? 'has-sticky' : ''}`}>
            {guide ? <GuideSteps guide={guide} isPhone={isPhone} navigate={navigate} /> : <LookupPage lookup={lookup} />}
          </main>
        </div>
      </div>
    );
  }

  const guideRow = (g) => (
    <RowLink key={g.id} title={g.title} blurb={g.blurb} meta={`${g.minutes} min`} onClick={() => open(g.id)} />
  );

  const group = (cat) => (
    <section key={cat} className="ht-group">
      <h2>{cat === 'lookup' ? 'Look something up' : GROUPS.find((grp) => grp.cat === cat).title}</h2>
      {cat === 'lookup'
        ? LOOKUPS.map((l) => <RowLink key={l.id} title={l.title} blurb={l.blurb} onClick={() => open(l.id)} />)
        : GUIDES.filter((g) => g.cat === cat).map(guideRow)}
    </section>
  );

  return (
    <div className={pageClass}>
      <header className="ht-header">
        <div className="ht-title">
          <h1>How To</h1>
          {!isPhone && <p>Short guides for match tagging, analysis and player testing</p>}
        </div>
        <label className="ht-search">
          <IconSearch />
          <span className="ht-visually-hidden">Search guides</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isPhone ? 'Search guides' : 'Search, e.g. 2-pointer or report'}
          />
        </label>
      </header>

      {found ? (
        <main className="ht-results" aria-live="polite">
          {found.guides.length + found.terms.length + found.problems.length === 0 && (
            <p className="ht-para">Nothing matches “{q}”. Try another word, such as pitch, dataset or report.</p>
          )}
          {found.guides.length > 0 && <section className="ht-group"><h2>Guides</h2>{found.guides.map(guideRow)}</section>}
          {found.problems.length > 0 && <section className="ht-group"><h2>Fix a problem</h2><Definitions items={problemsAsDefs(found.problems)} /></section>}
          {found.terms.length > 0 && <section className="ht-group"><h2>The numbers</h2><Definitions items={found.terms} /></section>}
        </main>
      ) : (
        <main className="ht-home">
          <section className="ht-first" aria-labelledby="ht-first-title">
            <h2 id="ht-first-title">Your first match</h2>
            <ol>
              {FIRST_MATCH.map((s, i) => (
                <li key={s.guide}>
                  <button type="button" onClick={() => open(s.guide)}>
                    <span className="ht-num" aria-hidden="true">{i + 1}</span>
                    <span className="ht-row-text"><strong>{s.t}</strong><small>{s.d}</small></span>
                  </button>
                </li>
              ))}
            </ol>
          </section>

          {isPhone ? [...GROUPS.map((grp) => grp.cat), 'lookup'].map(group) : (
            <div className="ht-groups">
              {COLUMNS.map((cats) => <div key={cats[0]} className="ht-group-stack">{cats.map(group)}</div>)}
            </div>
          )}

          <section className="ht-group" aria-labelledby="ht-key-title">
            <h2 id="ht-key-title">Pitch and shot colours</h2>
            <ShotMapKey />
          </section>
        </main>
      )}
    </div>
  );
}
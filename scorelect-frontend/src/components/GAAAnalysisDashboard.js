// src/components/GAAAnalysisDashboard.js
// GAA Analysis dashboard. Opens straight from "Analysis" in the menu:
// - picks your saved dataset (remembers the last one) or an uploaded file
// - two tabs, Overview and Trends, with the same filters
// - Player Data and Team Data open it on Trends, for the player or team you clicked
// - uses the shared scoring rules, so numbers match Player Data and Team Trends
// - laptop and phone layouts
// - one-page A4 report with preview and PDF download
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Swal from 'sweetalert2';
import Modal from 'react-modal';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { doc, getDoc } from 'firebase/firestore';
import { firestore } from '../firebase';
import { useAuth } from '../AuthContext';
import { useUser } from '../UserContext';
import { useAnalysisData, useClub } from './ClubContext';
import { useCalibrationModel } from './Model2026';
import { formatFixture, matchesShotType, matchesYear } from './shotScoring';
import useShots from './useShots';
import AnalysisTrends from './AnalysisTrends';
import {
  PITCH_H, HALF, scoreLine, madeOf, madeWithPct,
  gameLabel, gameTitle, normaliseGames, filterShots, statsFor, groupStats, loadDatasetGames,
} from './gaaData';
import useIsPhone from './useIsPhone';
import './GAAAnalysisDashboard.css';
import './ClubCode.css';

/* ============================== constants ============================== */
const LAST_DATASET_KEY = 'gaaDashboard.lastDataset';
const COLORS_KEY = 'gaaDashboard.markerColors';
const UPLOAD_KEY = '__upload__';
const SENT_KEY = '__sent__'; // some of a dataset's games, sent from Player Data or Team Data
const EMPTY_FILTERS = { matchTeams: '', game: '', team: '', player: '', action: '', shotType: '', year: '' };
const SHOT_TYPES = { play: 'From play', placed: 'Placed balls' };
const BACK_TO = { 'Player Data': '/player-data-gaa', 'Team Data': '/team-data-gaa' };
const DEFAULT_COLORS = { point: '#3fd06a', goal: '#ffd700', miss: '#ff5a5a', blocked: '#ff9fd0' };
const COLOR_LABELS = { point: 'Point', goal: 'Goal', miss: 'Miss', blocked: 'Blocked' };
const TEAM_COLORS = ['#a78bfa', '#f59e0b', '#38bdf8', '#f472b6', '#34d399'];
const ALL_OPP = '__all_opponents__';
const OPP_COLOR = '#94a3b8';
const KIND_ORDER = { miss: 0, blocked: 1, point: 2, goal: 3 };
const REPORT_W = 794; // A4 portrait at 96dpi
const REPORT_H = 1123;
const SWAL = { background: '#1a1a2e', color: '#ffffff', confirmButtonColor: '#8b5cf6' };

const PLAYER_SORTS = [
  { key: 'score', label: 'Score' },
  { key: 'diff', label: 'Score vs expected' },
  { key: 'xScore', label: 'xScore' },
  { key: 'totalShots', label: 'Shots' },
  { key: 'accuracy', label: 'Accuracy' },
  { key: 'twoMade', label: '2-pointers' },
];

/* ============================== helpers ============================== */
const f1 = (n) => (Number(n) || 0).toFixed(1);
const f2 = (n) => (Number(n) || 0).toFixed(2);
const signed = (n) => `${n >= 0 ? '+' : ''}${(Number(n) || 0).toFixed(1)}`;
const pct = (n) => `${Math.round(Number(n) || 0)}%`;

function loadColors() {
  const pick = (v) => (v && typeof v === 'object' ? v.fill : v);
  try {
    const own = JSON.parse(localStorage.getItem(COLORS_KEY) || 'null');
    const old = JSON.parse(localStorage.getItem('markerColors') || '{}');
    const src = own || old || {};
    return {
      point: pick(src.point) || DEFAULT_COLORS.point,
      goal: pick(src.goal) || DEFAULT_COLORS.goal,
      miss: pick(src.miss) || DEFAULT_COLORS.miss,
      blocked: pick(src.blocked) || DEFAULT_COLORS.blocked,
    };
  } catch {
    return { ...DEFAULT_COLORS };
  }
}

// Every filter; "use" leaves some out, to work out what's left to choose from
const applyFilters = (shots, f, use) => filterShots(shots, f, use)
  .filter((s) => matchesYear(s, f.year) && matchesShotType(s, f.shotType));

// Filters sent by the page that opened this one
function sentFilters(p) {
  const set = (v) => (v && String(v).toLowerCase() !== 'all' ? String(v) : '');
  return {
    ...EMPTY_FILTERS,
    team: set(p.teamName), player: set(p.playerName), year: set(p.year), shotType: set(p.shotType),
    ...(p.filters || {}),
  };
}

function gamesFromShots(shots) {
  return [...groupStats(shots, (s) => s.gameId).entries()].map(([gameId, list]) => ({
    gameId, gameName: list[0].gameName, matchDate: list[0].matchDate, gameData: list,
  }));
}

/* ---------- upload parsing (JSON export or CSV) ---------- */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => String(v).trim() !== ''));
}

function shotsToGames(shots) {
  const byGame = new Map();
  shots.forEach((s) => {
    const name = s.gameName || s.gameId || s.match || 'Uploaded game';
    if (!byGame.has(name)) byGame.set(name, { gameId: name, gameName: name, matchDate: s.matchDate || null, gameData: [] });
    byGame.get(name).gameData.push(s);
  });
  return [...byGame.values()];
}

function parseUpload(text, fileName) {
  if (/\.csv$/i.test(fileName)) {
    const rows = parseCsv(text);
    if (rows.length < 2) throw new Error('The CSV file has no rows.');
    const head = rows[0].map((h) => String(h).trim());
    const shots = rows.slice(1).map((r) => {
      const o = {};
      head.forEach((h, i) => { o[h] = r[i] !== undefined ? String(r[i]).trim() : ''; });
      return o;
    });
    if (!head.includes('x') || !head.includes('y') || !head.includes('action')) {
      throw new Error('The CSV needs at least x, y and action columns.');
    }
    return shotsToGames(shots);
  }
  const json = JSON.parse(text);
  if (Array.isArray(json?.games)) return json.games;
  if (Array.isArray(json) && json.some((g) => g && g.gameData)) return json;
  if (Array.isArray(json)) return shotsToGames(json);
  if (json && json.gameData) return [json];
  throw new Error('This file does not look like a Scorelect export.');
}

/* ============================== pitch ============================== */
// Half pitch drawn with the goal on the left; "vertical" turns it so the goal is at the top
function PitchMap({ shots, colors, vertical, onShotClick, width, height, small, dotR }) {
  const ordered = useMemo(
    () => shots.filter((s) => !s._noPos).sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]),
    [shots]
  );
  // On the phone, show only as far out as the shots go (at least 50m) so the dots are bigger
  const depth = vertical
    ? Math.min(HALF, Math.max(50, Math.ceil(ordered.reduce((m, s) => Math.max(m, s.fx), 0) + 4)))
    : HALF;
  const vbW = vertical ? PITCH_H : HALF;
  const vbH = vertical ? depth : PITCH_H;
  const r = dotR || (small ? 1.05 : 1.2);
  return (
    <svg
      className="gd-pitch-svg"
      viewBox={`0 0 ${vbW} ${vbH}`}
      width={width || '100%'}
      height={height}
      role="img"
      aria-label="Shot map"
      xmlns="http://www.w3.org/2000/svg"
    >
      <g transform={vertical ? `matrix(0 1 -1 0 ${PITCH_H} 0)` : undefined}>
        <rect x="0" y="0" width={HALF} height={PITCH_H} fill="#16572a" />
        {[0, 2, 4, 6, 8].map((i) => (
          <rect key={i} x={i * 7.25 + 7.25} y="0" width="7.25" height={PITCH_H} fill="#185f2e" />
        ))}
        <g fill="none" stroke="#ffffff" strokeOpacity="0.85" strokeWidth="0.3">
          <rect x="0.15" y="0.15" width={HALF - 0.3} height={PITCH_H - 0.3} />
          <path d="M13 0V88M20 0V88M45 0V88M65 0V88" />
          <rect x="0.15" y="37" width="4.5" height="14" />
          <rect x="0.15" y="34.5" width="13" height="19" />
          <path d="M20 31A13 13 0 0 1 20 57" />
          <path d="M20 9.36A40 40 0 0 1 20 78.64" />
        </g>
        <circle cx="11" cy="44" r="0.35" fill="#ffffff" />
        <path d="M0.5 40.75V47.25" stroke="#ffffff" strokeWidth="1" />
        {ordered.map((s) => (
          <g
            key={s._id}
            className={onShotClick ? 'gd-shot' : undefined}
            onClick={onShotClick ? () => onShotClick(s) : undefined}
          >
            {onShotClick && <circle cx={s.fx} cy={s.fy} r={2.6} fill="transparent" />}
            <circle
              cx={s.fx}
              cy={s.fy}
              r={r}
              fill={colors[s.kind]}
              stroke={s.ev.isPlaced ? '#ffffff' : 'rgba(0,0,0,0.45)'}
              strokeWidth={s.ev.isPlaced ? 0.45 : 0.18}
            />
          </g>
        ))}
      </g>
    </svg>
  );
}

function Legend({ colors, note }) {
  return (
    <div className="gd-legend">
      {['point', 'goal', 'miss', 'blocked'].map((k) => (
        <span key={k}><i style={{ background: colors[k] }} />{COLOR_LABELS[k]}</span>
      ))}
      <span><i className="gd-legend-placed" />Placed ball</span>
      {note && <span className="gd-legend-note">{note}</span>}
    </div>
  );
}

/* ============================== team comparison ============================== */
function compareRows(teams, expanded) {
  const rows = [
    { label: 'Score', get: (t) => `${scoreLine(t)} (${t.score})`, val: (t) => t.score, bar: (t) => t.score },
    { label: 'xScore', get: (t) => f1(t.xScore), val: (t) => t.xScore, bar: (t) => t.xScore },
    { label: 'Shots', get: (t) => t.totalShots, val: null, bar: (t) => t.totalShots },
    { label: 'Accuracy', get: (t) => pct(t.accuracy), val: (t) => t.accuracy, bar: (t) => t.accuracy },
    { label: '2-pointers', get: (t) => madeOf(t.twoMade, t.twoAtt), val: (t) => t.twoMade, bar: (t) => t.twoMade },
  ];
  if (expanded) {
    rows.push(
      { label: 'Frees', get: (t) => madeOf(t.freeMade, t.freeAtt), val: null, bar: (t) => t.freeMade },
      { label: 'Marks', get: (t) => madeOf(t.markMade, t.markAtt), val: null, bar: (t) => t.markMade },
      { label: '45s', get: (t) => madeOf(t.ffMade, t.ffAtt), val: null, bar: (t) => t.ffMade },
    );
  }
  rows.push(
    { label: 'Misses', get: (t) => t.misses, val: null, bar: (t) => t.misses },
    { label: 'Avg distance', get: (t) => `${f1(t.avgDist)}m`, val: null, bar: (t) => t.avgDist },
  );
  // Bold the leader where "more is better"
  return rows.map((r) => {
    let best = null;
    if (r.val && teams.length > 1) {
      const vals = teams.map((t) => r.val(t.stats));
      const max = Math.max(...vals);
      if (vals.filter((v) => v === max).length === 1) best = vals.indexOf(max);
    }
    return { ...r, best };
  });
}

// One team against one opponent (or all opponents together), with a bar per row
function HeadToHead({ pair, teamsByShots, focusName, oppName, onFocus, onOpp, expanded, onToggle }) {
  if (!pair.length) return null;
  const [a, b] = pair;
  const others = teamsByShots.filter((t) => t.name !== focusName);
  const rows = compareRows(pair, expanded);
  return (
    <section className="gd-card gd-h2h" aria-label="Team comparison">
      <div className="gd-h2h-pick">
        <label className="gd-h2h-team" style={{ borderLeftColor: a.color }}>
          <span className="gd-h2h-kicker">Team</span>
          <select value={focusName} onChange={(e) => onFocus(e.target.value)} disabled={teamsByShots.length < 2}>
            {teamsByShots.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
          </select>
        </label>
        {b && <span className="gd-h2h-vs">vs</span>}
        {b && (
          <label className="gd-h2h-team is-right" style={{ borderRightColor: b.color }}>
            <span className="gd-h2h-kicker">Against</span>
            <select value={oppName} onChange={(e) => onOpp(e.target.value)} disabled={others.length < 2}>
              {others.length > 1 && <option value={ALL_OPP}>All opponents</option>}
              {others.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
            </select>
          </label>
        )}
      </div>

      <div className="gd-h2h-rows">
        {rows.map((r) => {
          if (!b) {
            return (
              <div key={r.label} className="gd-h2h-row is-single">
                <span className="gd-h2h-label">{r.label}</span>
                <strong>{r.get(a.stats)}</strong>
              </div>
            );
          }
          const va = Math.max(0, Number(r.bar(a.stats)) || 0);
          const vb = Math.max(0, Number(r.bar(b.stats)) || 0);
          const sum = va + vb;
          const wa = sum ? (va / sum) * 100 : 50;
          return (
            <div key={r.label} className="gd-h2h-row">
              <strong className={r.best === 0 ? 'is-best' : ''}>{r.get(a.stats)}</strong>
              <span className="gd-h2h-label">{r.label}</span>
              <strong className={`is-right ${r.best === 1 ? 'is-best' : ''}`}>{r.get(b.stats)}</strong>
              <div className="gd-h2h-bar" aria-hidden="true">
                <i style={{ width: `${wa}%`, background: a.color }} />
                <i style={{ width: `${100 - wa}%`, background: b.color }} />
              </div>
            </div>
          );
        })}
      </div>
      <button type="button" className="gd-link-btn gd-compare-toggle" onClick={onToggle}>
        {expanded ? 'Hide frees, marks, 45s' : 'Show frees, marks, 45s'}
      </button>
    </section>
  );
}

function DiffPill({ value }) {
  return <span className={`gd-pill ${value >= 0 ? 'is-up' : 'is-down'}`}>{signed(value)}</span>;
}

/* ============================== players ============================== */
const TABLE_COLS = [
  { key: 'player', label: 'Player', text: true },
  { key: 'team', label: 'Team', text: true },
  { key: 'totalShots', label: 'Shots' },
  { key: 'score', label: 'Score' },
  { key: 'goals', label: 'Goals' },
  { key: 'points', label: 'Points' },
  { key: 'xGoals', label: 'xG' },
  { key: 'xPoints', label: 'xP' },
  { key: 'xScore', label: 'xScore' },
  { key: 'diff', label: '+/-' },
  { key: 'twoMade', label: '2PT' },
  { key: 'accuracy', label: 'Acc' },
  { key: 'avgDist', label: 'Avg dist' },
  { key: 'misses', label: 'Misses' },
];

function sortPlayers(players, key, dir) {
  const m = dir === 'asc' ? 1 : -1;
  return [...players].sort((a, b) => {
    const av = key === 'player' ? a.name : key === 'team' ? a.team : a.stats[key];
    const bv = key === 'player' ? b.name : key === 'team' ? b.team : b.stats[key];
    if (typeof av === 'string') return m * String(av).localeCompare(String(bv));
    if (av !== bv) return m * (av - bv);
    return b.stats.xScore - a.stats.xScore;
  });
}

// Opens that player's trends. Shots tagged without a player can't be opened.
function PlayerLink({ player, onOpen }) {
  if (player.name === 'Unknown') return <span>No player tagged</span>;
  return <button type="button" className="at-link" onClick={() => onOpen(player)}>{player.name}</button>;
}

function PlayerTable({ players, onOpen, showAll, onToggle }) {
  const [sortKey, setSortKey] = useState('score');
  const [dir, setDir] = useState('desc');
  const rows = useMemo(() => sortPlayers(players, sortKey, dir), [players, sortKey, dir]);
  if (!players.length) return null;
  const onSort = (k) => {
    if (k === sortKey) setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(k); setDir(k === 'player' || k === 'team' ? 'asc' : 'desc'); }
  };
  const cell = (p, k) => {
    const s = p.stats;
    switch (k) {
      case 'player': return <PlayerLink player={p} onOpen={onOpen} />;
      case 'team': return <span className="gd-team-name"><i style={{ background: p.color }} />{p.team}</span>;
      case 'score': return `${scoreLine(s)} (${s.score})`;
      case 'xGoals': return f2(s.xGoals);
      case 'xPoints': return f2(s.xPoints);
      case 'xScore': return f2(s.xScore);
      case 'diff': return <DiffPill value={s.diff} />;
      case 'twoMade': return madeOf(s.twoMade, s.twoAtt);
      case 'accuracy': return pct(s.accuracy);
      case 'avgDist': return `${f1(s.avgDist)}m`;
      default: return s[k];
    }
  };
  return (
    <section className="gd-card gd-table-card" aria-label="Players">
      <div className="at-card-head at-players-head">
        <h3 className="gd-card-title">Players</h3>
        <span>Click a player to see their trends</span>
      </div>
      <div className="gd-table-scroll">
        <table className="gd-table">
          <thead>
            <tr>
              {TABLE_COLS.map((c) => (
                <th key={c.key} className={c.text ? 'is-text' : ''}>
                  <button type="button" onClick={() => onSort(c.key)}>
                    {c.label}{sortKey === c.key ? (dir === 'asc' ? ' ▲' : ' ▼') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(showAll ? rows : rows.slice(0, 8)).map((p) => (
              <tr key={`${p.team}|${p.name}`}>
                {TABLE_COLS.map((c) => <td key={c.key} className={c.text ? 'is-text' : ''}>{cell(p, c.key)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 8 && (
        <button type="button" className="gd-link-btn at-show-all" onClick={onToggle}>
          {showAll ? 'Show fewer' : `Show all ${rows.length} players`}
        </button>
      )}
    </section>
  );
}

function PlayerCards({ players, onOpen }) {
  const [sortKey, setSortKey] = useState('score');
  const [showAll, setShowAll] = useState(false);
  const rows = useMemo(() => sortPlayers(players, sortKey, 'desc'), [players, sortKey]);
  if (!players.length) return null;
  const visible = showAll ? rows : rows.slice(0, 8);
  return (
    <section className="gd-players" aria-label="Players">
      <div className="gd-players-head">
        <h3 className="gd-section-title">Players</h3>
        <label className="gd-sort">
          <span className="gd-visually-hidden">Sort players by</span>
          <select value={sortKey} onChange={(e) => setSortKey(e.target.value)}>
            {PLAYER_SORTS.map((o) => <option key={o.key} value={o.key}>Sort: {o.label}</option>)}
          </select>
        </label>
      </div>
      {visible.map((p) => {
        const s = p.stats;
        return (
          <div key={`${p.team}|${p.name}`} className="gd-player-card" style={{ borderLeftColor: p.color }}>
            <span className="gd-player-name"><PlayerLink player={p} onOpen={onOpen} /> <span className="gd-muted">{p.team}</span></span>
            <strong className="gd-player-score">{scoreLine(s)}</strong>
            <span className="gd-player-meta">
              {s.totalShots} shots · 2PT {madeOf(s.twoMade, s.twoAtt)} · x {f1(s.xScore)}
            </span>
            <DiffPill value={s.diff} />
          </div>
        );
      })}
      {rows.length > 8 && (
        <button type="button" className="gd-link-btn gd-show-all" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Show fewer' : `Show all ${rows.length} players`}
        </button>
      )}
    </section>
  );
}

/* ============================== one-page report ============================== */
function ReportPage({ title, filterText, totals, teams, scorers, shots, colors }) {
  const today = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const shownTeams = teams.slice(0, 2);
  const rows = compareRows(shownTeams, true).filter((r) => r.label !== 'Avg distance');
  const kpis = [
    { label: 'Score', value: `${scoreLine(totals)} (${totals.score})`, sub: `${signed(totals.diff)} vs xScore ${f1(totals.xScore)}`, tone: totals.diff >= 0 ? 'up' : 'down' },
    { label: 'Points', value: totals.points, sub: `${signed(totals.points - totals.xPoints)} vs xP ${f1(totals.xPoints)}`, tone: totals.points >= totals.xPoints ? 'up' : 'down' },
    { label: 'Goals', value: totals.goals, sub: `${signed(totals.goals - totals.xGoals)} vs xG ${f1(totals.xGoals)}`, tone: totals.goals >= totals.xGoals ? 'up' : 'down' },
    { label: 'Shots', value: totals.totalShots, sub: `${pct(totals.accuracy)} accuracy` },
    { label: '2-pointers', value: totals.twoMade, sub: `${madeWithPct(totals.twoMade, totals.twoAtt)} scored / taken` },
    { label: 'Misses', value: totals.misses, sub: 'wide, short, post, blocked' },
  ];
  return (
    <div className="gd-report" style={{ width: REPORT_W, height: REPORT_H }}>
      <header className="gd-report-head">
        <div>
          <div className="gd-report-kicker">GAA shot report</div>
          <h1>{title}</h1>
          <div className="gd-report-filters">{filterText}</div>
        </div>
        <div className="gd-report-brand">
          <strong>Scorelect</strong>
          <span>{today}</span>
        </div>
      </header>

      <div className="gd-report-kpis">
        {kpis.map((k) => (
          <div key={k.label} className="gd-report-kpi">
            <span className="gd-report-kpi-label">{k.label}</span>
            <strong>{k.value}</strong>
            <span className={`gd-report-kpi-sub ${k.tone ? `is-${k.tone}` : ''}`}>{k.sub}</span>
          </div>
        ))}
      </div>

      <div className="gd-report-body">
        <div className="gd-report-pitch">
          <div className="gd-report-section-title">Shot map · {shots.filter((s) => !s._noPos).length} shots</div>
          <PitchMap shots={shots} colors={colors} width={290} height={352} small />
          <div className="gd-report-legend">
            {['point', 'goal', 'miss', 'blocked'].map((k) => (
              <span key={k}><i style={{ background: colors[k] }} />{COLOR_LABELS[k]}</span>
            ))}
            <span><i className="is-placed" />Placed ball</span>
          </div>
        </div>

        <div className="gd-report-side">
          {shownTeams.length > 0 && (
            <div>
              <div className="gd-report-section-title">Team comparison</div>
              <table className="gd-report-table">
                <thead>
                  <tr>
                    <th />
                    {shownTeams.map((t) => (
                      <th key={t.name}><i style={{ background: t.color }} />{t.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.label}>
                      <td className="is-label">{r.label}</td>
                      {shownTeams.map((t, i) => (
                        <td key={t.name} className={r.best === i ? 'is-best' : ''}>{r.get(t.stats)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="gd-report-scorers-wrap">
        <div>
            <div className="gd-report-section-title">Top scorers</div>
            <table className="gd-report-table gd-report-scorers">
              <thead>
                <tr>
                  <th>Player</th><th>Team</th><th>Score</th><th>Shots</th><th>Accuracy</th><th>2PT</th><th>xScore</th><th>+/-</th>
                </tr>
              </thead>
              <tbody>
                {scorers.slice(0, 10).map((p) => (
                  <tr key={`${p.team}|${p.name}`}>
                    <td className="is-label"><strong>{p.name}</strong></td>
                    <td>{p.team}</td>
                    <td>{scoreLine(p.stats)} ({p.stats.score})</td>
                    <td>{p.stats.totalShots}</td>
                    <td>{pct(p.stats.accuracy)}</td>
                    <td>{madeOf(p.stats.twoMade, p.stats.twoAtt)}</td>
                    <td>{f1(p.stats.xScore)}</td>
                    <td className={p.stats.diff >= 0 ? 'is-up' : 'is-down'}>{signed(p.stats.diff)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
        </div>
      </div>

      <footer className="gd-report-foot">
        <span>2-pointers: points scored from outside the 40m arc (45s are always 1 point). xP, xG and xScore are expected values from the Scorelect model.</span>
        <span>scorelect.com</span>
      </footer>
    </div>
  );
}

/* ============================== small modals ============================== */
const RESULT_LABEL = { point: 'Point', goal: 'Goal', miss: 'Miss', blocked: 'Blocked' };
const cap = (t) => (t ? String(t).charAt(0).toUpperCase() + String(t).slice(1) : '—');

function ShotDetails({ shot, colors, onClose }) {
  if (!shot) return null;
  const ev = shot.ev;
  // ev.xP is already doubled for shots from outside the arc; show the raw chance as well
  const rawXP = ev.twoPtZone ? ev.xP / 2 : ev.xP;
  const xScore = ev.xP + ev.xG * 3;
  const chance = ev.isGoalAttempt ? ev.xG : rawXP;
  const position = typeof shot.position === 'string' ? shot.position : shot.position?.type;
  const result = ev.scored
    ? `${ev.goals ? 'Goal' : ev.twoPointer ? '2-pointer' : 'Point'} · ${ev.value} point${ev.value === 1 ? '' : 's'}`
    : `${cap(shot.action)} · not scored`;
  const xScoreNote = ev.isGoalAttempt
    ? 'xG × 3 (a goal is worth 3)'
    : ev.twoPtZone ? 'xP × 2 (worth 2 from outside the arc)' : 'xP × 1';

  return (
    <div className="gd-shotd">
      <div className="gd-sheet-head">
        <div className="gd-shotd-who">
          <span className="gd-shotd-result" style={{ background: `${colors[shot.kind]}22`, color: colors[shot.kind], borderColor: `${colors[shot.kind]}66` }}>
            <i style={{ background: colors[shot.kind] }} />{RESULT_LABEL[shot.kind]}
          </span>
          <h2>{shot.playerName || 'Unknown player'}</h2>
          <span className="gd-muted">{shot.team}{shot.minute ? ` · ${shot.minute}'` : ''}</span>
        </div>
        <button type="button" className="gd-link-btn" onClick={onClose}>Close</button>
      </div>

      <div className="gd-shotd-game">{gameTitle(shot.gameName, shot.matchDate)}</div>

      <div className="gd-shotd-body">
        <div className="gd-shotd-map">
          <PitchMap shots={[shot]} colors={colors} dotR={2.2} />
        </div>
        <div className="gd-shotd-stats">
          <div className="gd-shotd-tile">
            <span>Distance</span>
            <strong>{f1(ev.dist)}m</strong>
            <small>{ev.isGoalAttempt ? 'goal attempt' : ev.twoPtZone ? 'outside the 40m arc' : 'inside the 40m arc'}</small>
          </div>
          <div className="gd-shotd-tile">
            <span>{ev.isGoalAttempt ? 'xG' : 'xP'}</span>
            <strong>{f2(chance)}</strong>
            <small>{Math.round(chance * 100)}% chance of scoring</small>
          </div>
          <div className="gd-shotd-tile is-accent">
            <span>xScore</span>
            <strong>{f2(xScore)}</strong>
            <small>{xScoreNote}</small>
          </div>
          <div className="gd-shotd-tile">
            <span>Result</span>
            <strong className={ev.scored ? 'is-up' : 'is-down'}>{ev.scored ? `+${ev.value}` : '0'}</strong>
            <small>{result}</small>
          </div>
        </div>
      </div>

      <dl className="gd-shotd-list">
        <div><dt>Action</dt><dd>{cap(shot.action)}</dd></div>
        <div><dt>Foot</dt><dd>{cap(shot.foot)}</dd></div>
        <div><dt>Pressure</dt><dd>{shot.pressure === undefined || shot.pressure === '' ? '—' : cap(shot.pressure)}</dd></div>
        <div><dt>Position</dt><dd>{cap(position)}</dd></div>
        {ev.isPlaced && <div><dt>Type</dt><dd>Placed ball</dd></div>}
      </dl>
    </div>
  );
}

/* ============================== page ============================== */
export default function GAAAnalysisDashboard() {
  const location = useLocation();
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const { currentUser, loading: authLoading } = useAuth();
  const { userRole } = useUser() || {};
  // Your club's games when you're in a club, otherwise your own saved games
  // (or the example season if you have neither)
  const savedCtx = useAnalysisData();
  const club = useClub();
  const { datasets = {}, fetchFullGameData, sourceKey, isExample = false } = savedCtx;
  const { calibrationModel } = useCalibrationModel();

  const passed = location.state || {};
  const [view, setView] = useState(passed.view === 'trends' ? 'trends' : 'overview');
  const [showAllPlayers, setShowAllPlayers] = useState(false);

  // Opened from Player Data or Team Data with a list of games. If that's a whole dataset, use the
  // dataset; otherwise load just those games (only ones you're allowed to see).
  const sentIds = passed.gameIds?.length ? passed.gameIds : null;
  const sentWhole = useMemo(() => {
    const games = (sentIds && datasets[passed.datasetName]?.games) || [];
    return games.length > 0 && games.length === sentIds.length && games.every((g) => sentIds.includes(g.gameId));
  }, [sentIds, datasets, passed.datasetName]);
  const sent = useShots({ userId: passed.userId, gameIds: sentIds, skip: !sentIds || !!savedCtx.loading || sentWhole });
  const sentReady = !!sentIds && !savedCtx.loading && !sentWhole && !sent.loading && !sent.replaced;

  /* ----- data source ----- */
  const [uploaded, setUploaded] = useState(() =>
    passed.file?.games ? { name: passed.file.datasetName || 'Selected data', games: passed.file.games } : null
  );
  const [selected, setSelected] = useState(() => {
    if (passed.file?.games) return UPLOAD_KEY;
    if (sentIds) return SENT_KEY;
    if (passed.dataset) return passed.dataset; // opened from Saved Games or Home
    try { return localStorage.getItem(LAST_DATASET_KEY) || ''; } catch { return ''; }
  });
  const [rawGames, setRawGames] = useState(() => (passed.file?.games ? passed.file.games : []));
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [waitedForList, setWaitedForList] = useState(false);
  const cacheRef = useRef({});
  const fileInputRef = useRef(null);

  /* ----- view state ----- */
  const [filters, setFilters] = useState(() => sentFilters(passed));
  const [colors, setColors] = useState(loadColors);
  const [selectedShot, setSelectedShot] = useState(null);
  const [expanded, setExpanded] = useState(!isPhone);
  const [dataSheetOpen, setDataSheetOpen] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [reportScale, setReportScale] = useState(1);
  const captureRef = useRef(null);

  /* ----- access check (same rules as the old Analysis page) ----- */
  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDoc(doc(firestore, 'adminSettings', 'config'));
        const perm = (snap.exists() && snap.data().permissions?.analysis) || 0;
        if (cancelled) return;
        if (perm > 0 && !currentUser) {
          await Swal.fire({ title: 'Sign In Required', text: 'Please sign in to continue.', icon: 'warning', ...SWAL });
          navigate('/signin');
        } else if ((perm === 1 && userRole !== 'free') || (perm === 2 && userRole !== 'premium')) {
          await Swal.fire({ title: 'Access Denied', text: 'Insufficient permissions.', icon: 'error', ...SWAL });
          navigate('/');
        }
      } catch (e) {
        console.error('Permission check failed', e);
      }
    })();
    return () => { cancelled = true; };
  }, [authLoading, currentUser, userRole, navigate]);

  /* ----- saved datasets ----- */
  const datasetNames = useMemo(
    () => Object.keys(datasets || {})
      .filter((n) => {
        const games = datasets[n]?.games || [];
        return !games.length || !games.every((g) => g.sport && String(g.sport).toUpperCase() !== 'GAA');
      })
      .sort((a, b) => a.localeCompare(b)),
    [datasets]
  );

  // Give the saved-games list a moment to arrive before saying there is none
  useEffect(() => {
    const t = setTimeout(() => setWaitedForList(true), 4000);
    return () => clearTimeout(t);
  }, []);

  // Choose a dataset: last used, else the first saved one
  useEffect(() => {
    if (selected === UPLOAD_KEY && uploaded) return;
    if (selected === SENT_KEY) {
      if (sentWhole) { setSelected(passed.datasetName); return; }
      // Those games aren't yours to see any more: fall back to a dataset that is
      if (!sent.replaced || sent.loading) return;
      if (!datasetNames.length) { setSelected(''); return; }
    }
    if (!datasetNames.length) return;
    if (!selected || !datasetNames.includes(selected)) setSelected(datasetNames[0]);
  }, [datasetNames, selected, uploaded, sentWhole, sent.replaced, sent.loading, passed.datasetName]);

  useEffect(() => {
    if (selected !== SENT_KEY || !sentReady) return;
    setRawGames(gamesFromShots(sent.shots));
    setLoadError(sent.error || '');
  }, [selected, sentReady, sent.shots, sent.error]);

  // Load the chosen dataset (a few games at a time) and remember it
  useEffect(() => {
    if (!selected || selected === UPLOAD_KEY || selected === SENT_KEY) return undefined;
    const ds = datasets[selected];
    if (!ds) return undefined;
    const cacheKey = `${sourceKey}|${selected}|${ds.games?.length || 0}`;
    if (cacheRef.current[cacheKey]) {
      setRawGames(cacheRef.current[cacheKey]);
      setLoadError('');
      return undefined;
    }
    let cancelled = false;
    setLoadingData(true);
    setLoadError('');
    (async () => {
      const { games, failed } = await loadDatasetGames(ds, fetchFullGameData, () => cancelled);
      if (cancelled) return;
      setLoadingData(false);
      setRawGames(games);
      if (!games.length && failed.length) {
        setLoadError(`None of the ${failed.length} games in ${selected} could be loaded.`);
        return;
      }
      if (!failed.length) cacheRef.current[cacheKey] = games;
      if (!isExample) { try { localStorage.setItem(LAST_DATASET_KEY, selected); } catch { /* private mode */ } }
      if (failed.length) {
        Swal.fire({ toast: true, position: 'top', timer: 4500, showConfirmButton: false, icon: 'warning', title: `${failed.length} of ${failed.length + games.length} games could not be loaded`, ...SWAL });
      }
    })();
    return () => { cancelled = true; };
  }, [selected, datasets, fetchFullGameData, reloadKey, sourceKey, isExample]);

  const chooseDataset = (name) => {
    if (name === selected) return;
    setFilters(EMPTY_FILTERS);
    setSelectedShot(null);
    setLoadError('');
    setShowAllPlayers(false);
    if (name === UPLOAD_KEY) setRawGames(uploaded?.games || []);
    setSelected(name);
  };

  const onUploadFile = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const games = parseUpload(String(reader.result || ''), file.name);
        const label = file.name.replace(/\.(json|csv)$/i, '');
        setUploaded({ name: label, games });
        setFilters(EMPTY_FILTERS);
        setSelectedShot(null);
        setRawGames(games);
        setSelected(UPLOAD_KEY);
        setDataSheetOpen(false);
      } catch (err) {
        Swal.fire({ title: 'Could not read that file', text: err.message || 'Please upload a JSON or CSV export from Scorelect.', icon: 'error', ...SWAL });
      }
    };
    reader.readAsText(file);
  };
  const openUpload = () => fileInputRef.current && fileInputRef.current.click();

  /* ----- shots, filters, stats ----- */
  const allShots = useMemo(() => normaliseGames(rawGames, calibrationModel), [rawGames, calibrationModel]);

  const options = useMemo(() => {
    const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
    const byFixture = applyFilters(allShots, filters, ['matchTeams']);
    const gameMap = new Map();
    byFixture.forEach((s) => {
      if (!gameMap.has(s.gameId)) gameMap.set(s.gameId, { id: s.gameId, name: s.gameName, date: s.matchDate });
    });
    const games = [...gameMap.values()].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const forTeams = applyFilters(allShots, filters, ['matchTeams', 'game']);
    const forPlayers = applyFilters(allShots, filters, ['matchTeams', 'game', 'team']);
    const forActions = applyFilters(allShots, filters, ['matchTeams', 'game', 'team', 'player']);
    return {
      matchTeams: uniq(allShots.map((s) => s.matchTeams)),
      games,
      teams: uniq(forTeams.map((s) => s.team)),
      players: uniq(forPlayers.map((s) => s.playerName)),
      actions: uniq(forActions.map((s) => s.action)),
      years: [...new Set(allShots.filter((s) => s.matchDate).map((s) => new Date(s.matchDate).getFullYear()))].filter(Boolean).sort((a, b) => b - a),
    };
  }, [allShots, filters]);

  const shots = useMemo(() => applyFilters(allShots, filters), [allShots, filters]);
  const totals = useMemo(() => statsFor(shots), [shots]);

  const teamColor = useMemo(() => {
    const names = [...new Set(allShots.map((s) => s.team))].sort();
    const m = {};
    names.forEach((n, i) => { m[n] = TEAM_COLORS[i % TEAM_COLORS.length]; });
    return m;
  }, [allShots]);

  const teams = useMemo(() => {
    const g = groupStats(shots, (s) => s.team);
    return [...g.entries()]
      .map(([name, list]) => ({ name, color: teamColor[name], stats: statsFor(list) }))
      .sort((a, b) => b.stats.score - a.stats.score || a.name.localeCompare(b.name));
  }, [shots, teamColor]);

  // Team comparison: the team with most shots by default, against all its opponents
  // With a team chosen in the filters, it's still compared with the teams it played
  const compareShots = useMemo(() => {
    if (!filters.team || filters.player) return shots;
    const played = new Set(shots.map((s) => s.gameId));
    return applyFilters(allShots, filters, ['matchTeams', 'game', 'action']).filter((s) => played.has(s.gameId));
  }, [allShots, filters, shots]);
  const teamsByShots = useMemo(
    () => [...groupStats(compareShots, (s) => s.team).entries()]
      .map(([name, list]) => ({ name, color: teamColor[name], stats: statsFor(list) }))
      .sort((a, b) => b.stats.totalShots - a.stats.totalShots || a.name.localeCompare(b.name)),
    [compareShots, teamColor]
  );
  const [focusTeam, setFocusTeam] = useState('');
  const [oppTeam, setOppTeam] = useState(ALL_OPP);
  const wantedTeam = filters.team || focusTeam;
  const focusName = teamsByShots.some((t) => t.name === wantedTeam) ? wantedTeam : (teamsByShots[0]?.name || '');
  const otherTeams = teamsByShots.filter((t) => t.name !== focusName);
  const oppName = otherTeams.length === 1
    ? otherTeams[0].name
    : (otherTeams.some((t) => t.name === oppTeam) ? oppTeam : ALL_OPP);
  const pair = useMemo(() => {
    const focus = teamsByShots.find((t) => t.name === focusName);
    if (!focus) return [];
    const others = teamsByShots.filter((t) => t.name !== focusName);
    if (!others.length) return [focus];
    if (oppName !== ALL_OPP) return [focus, others.find((t) => t.name === oppName)];
    return [focus, { name: 'All opponents', color: OPP_COLOR, stats: statsFor(compareShots.filter((s) => s.team !== focusName)) }];
  }, [teamsByShots, focusName, oppName, compareShots]);
  const chooseFocus = (name) => {
    setFocusTeam(name);
    setOppTeam(ALL_OPP);
    if (filters.team) setFilter('team', name);
  };

  // A team or player that isn't in this data (e.g. from an old link) would leave the page empty
  useEffect(() => {
    if (!allShots.length) return;
    const gone = (key, field) => filters[key] && !allShots.some((s) => s[field] === filters[key]);
    if (gone('team', 'team')) setFilters((f) => ({ ...f, team: '', player: '' }));
    else if (gone('player', 'playerName')) setFilters((f) => ({ ...f, player: '' }));
  }, [allShots, filters]);

  // Trends follows one team, so choose the one with the most shots if there's none in the filters
  useEffect(() => {
    if (view === 'trends' && !filters.team && focusName) setFilters((f) => ({ ...f, team: focusName }));
  }, [view, filters.team, focusName]);

  const openPlayer = (p) => {
    setFilters((f) => ({ ...f, team: p.team, player: p.name }));
    setView('trends');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const players = useMemo(() => {
    const g = groupStats(shots, (s) => `${s.team}|${s.playerName}`);
    return [...g.entries()].map(([k, list]) => {
      const [team, name] = k.split('|');
      return { team, name, color: teamColor[team], stats: statsFor(list) };
    });
  }, [shots, teamColor]);

  const scorers = useMemo(() => sortPlayers(players, 'score', 'desc'), [players]);

  const setFilter = (key, value) => {
    setFilters((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'matchTeams') { next.game = ''; next.player = ''; }
      if (key === 'game' || key === 'team') next.player = '';
      return next;
    });
  };
  const resetFilters = () => setFilters(EMPTY_FILTERS);
  const activeCount = Object.values(filters).filter(Boolean).length;

  const gameById = useMemo(() => {
    const m = {};
    options.games.forEach((g) => { m[g.id] = g; });
    return m;
  }, [options.games]);

  const chips = [
    filters.matchTeams && { key: 'matchTeams', label: formatFixture(filters.matchTeams) },
    filters.game && { key: 'game', label: gameById[filters.game] ? gameLabel(gameById[filters.game]) : filters.game },
    filters.team && { key: 'team', label: filters.team },
    filters.player && { key: 'player', label: filters.player },
    filters.action && { key: 'action', label: filters.action },
    filters.shotType && { key: 'shotType', label: SHOT_TYPES[filters.shotType] },
    filters.year && { key: 'year', label: filters.year },
  ].filter(Boolean);

  const sentName = `${passed.datasetName || 'Selected games'} (${sentIds?.length || 0} selected)`;
  const datasetLabel = selected === UPLOAD_KEY ? (uploaded?.name || 'Uploaded file') : selected === SENT_KEY ? sentName : selected;
  const gameCount = useMemo(() => new Set(allShots.map((s) => s.gameId)).size, [allShots]);
  const datasetMeta = (name) => {
    const n = datasets[name]?.games?.length || 0;
    return `${n} game${n === 1 ? '' : 's'}`;
  };
  const filterText = chips.length ? chips.map((c) => c.label).join(' · ') : 'All matches · all teams · all players';

  /* ----- colours ----- */
  const saveColors = () => {
    try { localStorage.setItem(COLORS_KEY, JSON.stringify(colors)); } catch { /* ignore */ }
    setSettingsOpen(false);
  };

  /* ----- report ----- */
  const openReport = () => {
    const availW = window.innerWidth - (isPhone ? 24 : 120);
    const availH = window.innerHeight - (isPhone ? 150 : 170);
    // Laptop: whole page fits on screen. Phone: fit the width and scroll down.
    setReportScale(Math.min(1, availW / REPORT_W, isPhone ? 1 : availH / REPORT_H));
    setReportOpen(true);
  };

  const downloadPdf = async () => {
    const el = captureRef.current;
    if (!el) return;
    setIsDownloading(true);
    try {
      const canvas = await html2canvas(el, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
        windowWidth: REPORT_W + 200,
        windowHeight: REPORT_H + 200,
      });
      const img = canvas.toDataURL('image/jpeg', 0.94);
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const w = pdf.internal.pageSize.getWidth();
      const h = pdf.internal.pageSize.getHeight();
      pdf.addImage(img, 'JPEG', 0, 0, w, h);
      const safe = String(datasetLabel || 'gaa').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
      pdf.save(`scorelect-${safe || 'gaa'}-report.pdf`);
    } catch (e) {
      console.error(e);
      Swal.fire({ title: 'Error', text: 'Failed to create the PDF.', icon: 'error', ...SWAL });
    } finally {
      setIsDownloading(false);
    }
  };

  /* ----- states ----- */
  const waitingForSent = selected === SENT_KEY && !sentReady;
  const noData = !uploaded && datasetNames.length === 0 && selected !== SENT_KEY;
  const stillLooking = noData && (!waitedForList || savedCtx.loading);
  const showLoading = loadingData || stillLooking || waitingForSent;

  /* ============================== pieces ============================== */
  const tiles = [
    { label: 'Score', value: totals.score, sub: isPhone ? `${signed(totals.diff)} vs exp.` : `${signed(totals.diff)} vs xScore ${f1(totals.xScore)}`, tone: totals.diff >= 0 ? 'up' : 'down' },
    { label: 'Points', value: totals.points, sub: `${signed(totals.points - totals.xPoints)} vs xP${isPhone ? '' : ` ${f1(totals.xPoints)}`}`, tone: totals.points >= totals.xPoints ? 'up' : 'down' },
    { label: 'Goals', value: totals.goals, sub: `${signed(totals.goals - totals.xGoals)} vs xG${isPhone ? '' : ` ${f1(totals.xGoals)}`}`, tone: totals.goals >= totals.xGoals ? 'up' : 'down' },
    { label: 'Shots', value: totals.totalShots, sub: `${pct(totals.accuracy)} accuracy` },
    { label: '2-Pointers', value: totals.twoMade, sub: madeWithPct(totals.twoMade, totals.twoAtt), accent: true },
    { label: 'Misses', value: totals.misses, sub: isPhone ? `of ${totals.totalShots} shots` : 'wide, short, post, blocked', danger: true },
  ];

  const tilesEl = (
    <section className="gd-tiles" aria-label="Totals">
      {tiles.map((t) => (
        <div key={t.label} className="gd-tile">
          <span className="gd-tile-label">{t.label}</span>
          <span className={`gd-tile-value ${t.accent ? 'is-accent' : ''} ${t.danger ? 'is-danger' : ''}`}>{t.value}</span>
          <span className={`gd-tile-sub ${t.tone ? `is-${t.tone}` : ''}`}>{t.sub}</span>
        </div>
      ))}
    </section>
  );

  const filterSelects = (
    <>
      <label className="gd-field">
        <span>Match</span>
        <select value={filters.matchTeams} onChange={(e) => setFilter('matchTeams', e.target.value)}>
          <option value="">All matches</option>
          {options.matchTeams.map((m) => <option key={m} value={m}>{formatFixture(m)}</option>)}
        </select>
      </label>
      <label className="gd-field">
        <span>Game</span>
        <select value={filters.game} onChange={(e) => setFilter('game', e.target.value)}>
          <option value="">All games ({options.games.length})</option>
          {options.games.map((g) => <option key={g.id} value={g.id}>{gameLabel(g)}</option>)}
        </select>
      </label>
      <label className="gd-field">
        <span>Team</span>
        <select value={filters.team} onChange={(e) => setFilter('team', e.target.value)}>
          {view !== 'trends' && <option value="">All teams</option>}
          {options.teams.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <label className="gd-field">
        <span>Player</span>
        <select value={filters.player} onChange={(e) => setFilter('player', e.target.value)} disabled={!options.players.length}>
          <option value="">All players</option>
          {options.players.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </label>
      <label className="gd-field">
        <span>Action</span>
        <select value={filters.action} onChange={(e) => setFilter('action', e.target.value)}>
          <option value="">All actions</option>
          {options.actions.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
      </label>
      <label className="gd-field">
        <span>Shot type</span>
        <select value={filters.shotType} onChange={(e) => setFilter('shotType', e.target.value)}>
          <option value="">All shots</option>
          {Object.entries(SHOT_TYPES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </label>
      <label className="gd-field">
        <span>Year</span>
        <select value={filters.year} onChange={(e) => setFilter('year', e.target.value)}>
          <option value="">All years</option>
          {options.years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </label>
    </>
  );

  const hiddenInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".json,.csv,application/json,text/csv"
      className="gd-visually-hidden"
      onChange={onUploadFile}
      tabIndex={-1}
      aria-hidden="true"
    />
  );

  const iconDownload = (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 4v12M6 11l6 6 6-6M4 20h16" /></svg>
  );
  const iconUpload = (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>
  );
  const iconData = (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6" /></svg>
  );
  const iconCog = (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></svg>
  );

  const emptyState = (
    <section className="gd-card gd-empty">
      <h2>No data yet</h2>
      <p>{club.canTag ? 'Tag a match and save it, or upload a JSON or CSV export from Scorelect.' : 'Upload a JSON or CSV export from Scorelect.'}</p>
      <div className="gd-empty-actions">
        <button type="button" className="gd-btn gd-btn-primary" onClick={openUpload}>{iconUpload}Upload a file</button>
        {club.canTag && <button type="button" className="gd-btn" onClick={() => navigate('/pitch')}>Tag a match</button>}
      </div>
    </section>
  );

  const loadingState = (
    <section className="gd-card gd-empty" aria-busy="true">
      <div className="gd-spinner" />
      <p>{loadingData || waitingForSent ? `Loading ${datasetLabel}…` : 'Finding your saved data…'}</p>
    </section>
  );

  const noShots = !showLoading && !noData && allShots.length > 0 && shots.length === 0;

  const errorState = (
    <section className="gd-card gd-empty" role="alert">
      <h2>Couldn't load this data</h2>
      <p>{loadError} Check your connection and try again, or choose another dataset.</p>
      <div className="gd-empty-actions">
        <button type="button" className="gd-btn gd-btn-primary" onClick={() => { cacheRef.current = {}; setReloadKey((k) => k + 1); }}>Try again</button>
        <button type="button" className="gd-btn" onClick={openUpload}>{iconUpload}Upload a file</button>
      </div>
    </section>
  );

  const backLink = BACK_TO[passed.from] && (
    <button
      type="button"
      className="at-back"
      onClick={() => (location.key && location.key !== 'default' ? navigate(-1) : navigate(BACK_TO[passed.from]))}
    >
      ‹ {passed.from}
    </button>
  );

  const tabs = (
    <div className="at-tabs" role="tablist" aria-label="Analysis views">
      {[['overview', 'Overview'], ['trends', 'Trends']].map(([id, label]) => (
        <button key={id} type="button" role="tab" aria-selected={view === id} className="at-tab" onClick={() => setView(id)}>{label}</button>
      ))}
    </div>
  );

  const trends = (
    <AnalysisTrends
      shots={shots}
      team={filters.team || focusName}
      player={filters.player}
      isPhone={isPhone}
      onAllPlayers={() => setFilter('player', '')}
    />
  );

  const exampleNote = isExample && selected !== UPLOAD_KEY && (
    <div className="jc-banner" role="note">
      <span><strong>This is an example, using Kerry's 2025 championship.</strong> Once you join a club you'll see its games here instead.</span>
    </div>
  );

  /* ============================== layouts ============================== */
  const laptop = (
    <>
      {backLink}
      <header className="gd-header">
        <h1 className="gd-title">GAA Analysis</h1>
        <div className="gd-data-picker">
          <span className="gd-data-icon">{iconData}</span>
          <span className="gd-muted">Data</span>
          <select
            aria-label="Dataset"
            value={selected}
            onChange={(e) => chooseDataset(e.target.value)}
            disabled={!datasetNames.length && !uploaded && selected !== SENT_KEY}
          >
            {!datasetNames.length && !uploaded && <option value="">No saved data</option>}
            {datasetNames.map((n) => <option key={n} value={n}>{n} · {datasetMeta(n)}</option>)}
            {selected === SENT_KEY && <option value={SENT_KEY}>{sentName}</option>}
            {uploaded && <option value={UPLOAD_KEY}>Uploaded: {uploaded.name}</option>}
          </select>
          <button type="button" className="gd-upload-btn" onClick={openUpload}>{iconUpload}Upload file</button>
        </div>
        <div className="gd-spacer" />
        <button type="button" className="gd-btn" onClick={openReport} disabled={!shots.length}>{iconDownload}Report / PDF</button>
        <button type="button" className="gd-icon-btn" onClick={() => setSettingsOpen(true)} aria-label="Marker colours">{iconCog}</button>
      </header>
      {exampleNote}
      {tabs}

      {noData && !stillLooking ? emptyState : showLoading ? loadingState : loadError ? errorState : (
        <>
          <section className="gd-filter-bar" aria-label="Filters">
            {filterSelects}
            <div className="gd-spacer" />
            <button type="button" className="gd-link-btn" onClick={resetFilters} disabled={!activeCount}>Reset filters</button>
          </section>

          {tilesEl}

          {noShots ? (
            <section className="gd-card gd-empty"><p>No shots match these filters.</p>
              <button type="button" className="gd-btn" onClick={resetFilters}>Reset filters</button></section>
          ) : view === 'trends' ? trends : (
            <>
              <div className="gd-main">
                <section className="gd-card gd-pitch-card" aria-label="Shot map">
                  <PitchMap shots={shots} colors={colors} onShotClick={setSelectedShot} />
                  <Legend colors={colors} note="· click a shot for details" />
                </section>
                <div className="gd-side">
                  <HeadToHead pair={pair} teamsByShots={teamsByShots} focusName={focusName} oppName={oppName} onFocus={chooseFocus} onOpp={setOppTeam} expanded={expanded} onToggle={() => setExpanded((v) => !v)} />
                </div>
              </div>
              <PlayerTable players={players} onOpen={openPlayer} showAll={showAllPlayers} onToggle={() => setShowAllPlayers((v) => !v)} />
            </>
          )}
        </>
      )}
    </>
  );

  const phone = (
    <>
      <header className="gd-header">
        <h1 className="gd-title">GAA Analysis</h1>
        <div className="gd-spacer" />
        <button type="button" className="gd-icon-btn" onClick={openReport} disabled={!shots.length} aria-label="Report and PDF">{iconDownload}</button>
        <button type="button" className="gd-icon-btn" onClick={() => setSettingsOpen(true)} aria-label="Marker colours">{iconCog}</button>
      </header>
      {backLink}
      {exampleNote}

      <button type="button" className="gd-data-button" onClick={() => setDataSheetOpen(true)}>
        <span className="gd-data-icon">{iconData}</span>
        <span className="gd-data-text">
          <span className="gd-data-kicker">DATA</span>
          <strong>{noData ? (stillLooking ? 'Loading…' : 'No data yet') : `${datasetLabel} · ${gameCount} game${gameCount === 1 ? '' : 's'}`}</strong>
        </span>
        <span className="gd-data-change">Change</span>
      </button>
      {tabs}

      {noData && !stillLooking ? emptyState : showLoading ? loadingState : loadError ? errorState : (
        <>
          <div className="gd-chips">
            <button type="button" className="gd-chip gd-chip-main" onClick={() => setFilterSheetOpen(true)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
              Filters{activeCount ? ` · ${activeCount}` : ''}
            </button>
            {chips.map((c) => (
              <button key={c.key} type="button" className="gd-chip is-active" onClick={() => setFilter(c.key, '')} aria-label={`Remove filter ${c.label}`}>
                {c.label} <b aria-hidden="true">×</b>
              </button>
            ))}
            {!chips.length && <span className="gd-chip is-idle">All shots</span>}
          </div>

          {tilesEl}

          {noShots ? (
            <section className="gd-card gd-empty"><p>No shots match these filters.</p>
              <button type="button" className="gd-btn" onClick={resetFilters}>Reset filters</button></section>
          ) : view === 'trends' ? trends : (
            <>
              <section className="gd-card gd-pitch-card" aria-label="Shot map">
                <div className="gd-card-head"><h3 className="gd-card-title">Shot map</h3><span className="gd-muted">tap a shot for details</span></div>
                <PitchMap shots={shots} colors={colors} vertical onShotClick={setSelectedShot} />
                <Legend colors={colors} />
              </section>
              <HeadToHead pair={pair} teamsByShots={teamsByShots} focusName={focusName} oppName={oppName} onFocus={chooseFocus} onOpp={setOppTeam} expanded={expanded} onToggle={() => setExpanded((v) => !v)} />
              <PlayerCards players={players} onOpen={openPlayer} />
            </>
          )}
        </>
      )}
    </>
  );

  const sheetClass = isPhone ? 'gd-modal is-sheet' : 'gd-modal';
  const overlayClass = isPhone ? 'gd-overlay is-sheet' : 'gd-overlay';

  return (
    <div className={`gd-page ${isPhone ? 'is-phone' : ''}`}>
      {hiddenInput}
      {isPhone ? phone : laptop}

      {/* Shot details */}
      <Modal isOpen={!!selectedShot} onRequestClose={() => setSelectedShot(null)} className={sheetClass} overlayClassName={overlayClass} contentLabel="Shot details">
        <ShotDetails shot={selectedShot} colors={colors} onClose={() => setSelectedShot(null)} />
      </Modal>

      {/* Phone: choose data */}
      <Modal isOpen={dataSheetOpen} onRequestClose={() => setDataSheetOpen(false)} className={sheetClass} overlayClassName={overlayClass} contentLabel="Choose data">
        <div className="gd-sheet-head">
          <h2>Choose data</h2>
          <button type="button" className="gd-link-btn" onClick={() => setDataSheetOpen(false)}>Done</button>
        </div>
        {datasetNames.length > 0 && <div className="gd-sheet-label">{isExample ? 'EXAMPLE' : 'YOUR SAVED DATASETS'}</div>}
        <div className="gd-dataset-list">
          {datasetNames.map((n) => (
            <button key={n} type="button" className={`gd-dataset ${selected === n ? 'is-on' : ''}`} onClick={() => { chooseDataset(n); setDataSheetOpen(false); }}>
              <span><strong>{n}</strong><span className="gd-muted">{datasetMeta(n)}</span></span>
              <i className="gd-radio" aria-hidden="true" />
            </button>
          ))}
          {uploaded && (
            <button type="button" className={`gd-dataset ${selected === UPLOAD_KEY ? 'is-on' : ''}`} onClick={() => { chooseDataset(UPLOAD_KEY); setDataSheetOpen(false); }}>
              <span><strong>{uploaded.name}</strong><span className="gd-muted">Uploaded file</span></span>
              <i className="gd-radio" aria-hidden="true" />
            </button>
          )}
        </div>
        <button type="button" className="gd-upload-row" onClick={openUpload}>
          {iconUpload}
          <span><strong>Upload a file</strong><span className="gd-muted">JSON or CSV exported from Scorelect</span></span>
        </button>
        <p className="gd-muted gd-sheet-note">Your last dataset opens automatically next time.</p>
      </Modal>

      {/* Phone: filters */}
      <Modal isOpen={filterSheetOpen} onRequestClose={() => setFilterSheetOpen(false)} className={sheetClass} overlayClassName={overlayClass} contentLabel="Filters">
        <div className="gd-sheet-head">
          <h2>Filters</h2>
          <button type="button" className="gd-link-btn" onClick={() => setFilterSheetOpen(false)}>Done</button>
        </div>
        <div className="gd-sheet-fields">{filterSelects}</div>
        <div className="gd-sheet-actions">
          <button type="button" className="gd-btn" onClick={resetFilters} disabled={!activeCount}>Reset</button>
          <button type="button" className="gd-btn gd-btn-primary" onClick={() => setFilterSheetOpen(false)}>Show {shots.length} shots</button>
        </div>
      </Modal>

      {/* Marker colours */}
      <Modal isOpen={settingsOpen} onRequestClose={() => setSettingsOpen(false)} className={sheetClass} overlayClassName={overlayClass} contentLabel="Marker colours">
        <div className="gd-sheet-head">
          <h2>Marker colours</h2>
          <button type="button" className="gd-link-btn" onClick={() => setSettingsOpen(false)}>Close</button>
        </div>
        <div className="gd-color-list">
          {Object.keys(DEFAULT_COLORS).map((k) => (
            <label key={k} className="gd-color-row">
              <span><i className="gd-dot" style={{ background: colors[k] }} />{COLOR_LABELS[k]}</span>
              <input type="color" value={colors[k]} onChange={(e) => setColors((c) => ({ ...c, [k]: e.target.value }))} />
            </label>
          ))}
        </div>
        <div className="gd-sheet-actions">
          <button type="button" className="gd-btn" onClick={() => setColors({ ...DEFAULT_COLORS })}>Default colours</button>
          <button type="button" className="gd-btn gd-btn-primary" onClick={saveColors}>Save</button>
        </div>
      </Modal>

      {/* One-page report */}
      <Modal isOpen={reportOpen} onRequestClose={() => setReportOpen(false)} className="gd-modal gd-report-modal" overlayClassName="gd-overlay" contentLabel="Report">
        <div className="gd-sheet-head">
          <h2>One-page report</h2>
          <div className="gd-report-actions">
            <button type="button" className="gd-btn gd-btn-primary" onClick={downloadPdf} disabled={isDownloading}>
              {iconDownload}{isDownloading ? 'Creating PDF…' : 'Download PDF'}
            </button>
            <button type="button" className="gd-link-btn" onClick={() => setReportOpen(false)}>Close</button>
          </div>
        </div>
        <p className="gd-muted gd-report-hint">Uses the filters you have set. A4 portrait.</p>
        <div className="gd-report-frame" style={{ width: REPORT_W * reportScale, height: REPORT_H * reportScale }}>
          <div style={{ transform: `scale(${reportScale})`, transformOrigin: '0 0' }}>
            <ReportPage title={datasetLabel || 'GAA Analysis'} filterText={filterText} totals={totals} teams={pair} scorers={scorers} shots={shots} colors={colors} />
          </div>
        </div>
      </Modal>

      {/* Full-size copy used for the PDF (kept off screen) */}
      {reportOpen && (
        <div className="gd-capture" aria-hidden="true">
          <div ref={captureRef}>
            <ReportPage title={datasetLabel || 'GAA Analysis'} filterText={filterText} totals={totals} teams={pair} scorers={scorers} shots={shots} colors={colors} />
          </div>
        </div>
      )}
    </div>
  );
}
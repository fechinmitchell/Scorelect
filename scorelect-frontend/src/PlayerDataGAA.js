import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import Swal from 'sweetalert2';
import { doc, getDoc, setDoc, collection, getDocs } from 'firebase/firestore';
import { firestore } from './firebase';
import { getAuth, onAuthStateChanged } from 'firebase/auth';
import { useCalibrationModel } from './components/Model2026';
import { useAnalysisData, useClub, starKey } from './components/ClubContext';
import {
  evaluateShot, emptyTotals, addToTotals, finishTotals,
  matchKey, playerNameOf, teamOf, matchesYear, matchesShotType,
} from './components/shotScoring';

import './PlayerDataGAA.css';
import './components/ClubCode.css';

/*******************************************
 * CONSTANTS
 *******************************************/
const ADMIN_USERS = ['w9ZkqaYVM3dKSqqjWHLDVyh5sVg2'];
const PUBLIC_CONFIG_PATH = 'config/publicDataset';
const DEFAULT_USER_ID = 'w9ZkqaYVM3dKSqqjWHLDVyh5sVg2';
const DEFAULT_DATASET = 'AllIreland2025';
const CALIBRATION_DATASET = 'GAA All Shots Formatted';
// "All columns" view (the original full set)
const LEADERBOARD_COLUMNS = [
  { key: 'totalShots',  label: 'Shots',        decimals: 0, perGame: true },
  { key: 'xGoals',      label: 'xG',           decimals: 2, perGame: true },
  { key: 'goals',       label: 'Goals',        decimals: 0, perGame: true, compareTo: 'xGoals' },
  { key: 'xPoints',     label: 'xP',           decimals: 1, perGame: true },
  { key: 'points',      label: 'Points',       decimals: 0, perGame: true, compareTo: 'xPoints' },
  { key: 'xScore',      label: 'xScore',       decimals: 1, perGame: true },
  { key: 'score',       label: 'Score',        decimals: 0, perGame: true, strong: true },
  { key: 'diff',        label: 'Diff',         decimals: 1, perGame: true, signed: true },
  { key: 'twoPointers', label: '2PT',          decimals: 0, perGame: true },
  { key: 'onePointers', label: '1PT',          decimals: 0, perGame: true },
  { key: 'avgDist',     label: 'Avg Dist',     decimals: 1, perGame: false, suffix: ' m' },
  { key: 'misses',      label: 'Misses',       decimals: 0, perGame: true },
  { key: 'accuracy',    label: 'Accuracy',     decimals: 0, perGame: false, percent: true },
];

// "Key stats" view: fewer columns, expected values shown beside actuals
const KEY_COLUMNS = [
  { key: 'totalShots',  label: 'Shots',       decimals: 0, perGame: true },
  { key: 'score',       label: 'Score',       decimals: 0, perGame: true, strong: true },
  { key: 'xScore',      label: 'xScore',      decimals: 1, perGame: true, muted: true },
  { key: 'diff',        label: 'Diff',        decimals: 1, perGame: true, signed: true },
  { key: 'goals',       label: 'Goals (xG)',  decimals: 0, perGame: true, compareTo: 'xGoals', expected: 'xGoals' },
  { key: 'points',      label: 'Points (xP)', decimals: 0, perGame: true, compareTo: 'xPoints', expected: 'xPoints' },
  { key: 'twoPointers', label: '2PT',         decimals: 0, perGame: true },
  { key: 'accuracy',    label: 'Acc.',        decimals: 0, perGame: false, percent: true },
  { key: 'avgDist',     label: 'Avg dist',    decimals: 1, perGame: false, suffix: ' m' },
];

// Sort options offered on the phone
const PHONE_SORTS = [
  { key: 'score', label: 'Score' },
  { key: 'diff', label: 'Score vs expected' },
  { key: 'xScore', label: 'xScore' },
  { key: 'points', label: 'Points' },
  { key: 'goals', label: 'Goals' },
  { key: 'twoPointers', label: '2-pointers' },
  { key: 'totalShots', label: 'Shots' },
  { key: 'accuracy', label: 'Accuracy' },
  { key: 'player', label: 'Name' },
];

const SHOT_TYPES = [['all', 'All'], ['play', 'From play'], ['placed', 'Placed balls']];

const GREEN = '#50FA7B';
const RED = '#FF6B6B';

/*******************************************
 * SMALL HELPERS
 *******************************************/
const signed = (n, d = 1) => `${n > 0 ? '+' : ''}${n.toFixed(d)}`;
const formatInt = (n) => Math.round(n).toLocaleString('en-IE');
const formatDec = (n, d = 1) => Number(n).toLocaleString('en-IE', { minimumFractionDigits: d, maximumFractionDigits: d });

// Value for a column, optionally per game
const colValue = (p, col, perGame) => {
  const v = p[col.key] || 0;
  return perGame && col.perGame ? v / (p.games || 1) : v;
};

const colText = (p, col, perGame) => {
  if (col.percent) return `${(p[col.key] || 0).toFixed(0)}%`;
  const d = perGame && col.perGame ? Math.max(col.decimals, 1) : col.decimals;
  const text = colValue(p, col, perGame).toFixed(d);
  if (col.signed && Number(text) > 0) return `+${text}`;
  return `${text}${col.suffix || ''}`;
};

const expectedText = (p, col, perGame) => {
  const v = p[col.expected] || 0;
  return (perGame ? v / (p.games || 1) : v).toFixed(1);
};

// Actual vs expected: green when at or above the model, red when below
const compareColour = (p, col) => ((p[col.compareTo] || 0) > (p[col.key] || 0) ? RED : GREEN);

// Search + sort shared by the laptop table and the phone cards
function filterAndSort(data, { search, sortKey, sortDir, perGame }) {
  const filtered = data.filter(p => {
    const name = String(p.player ?? '').trim();
    if (name.toLowerCase() === 'unknown') return false;
    if (/\d/.test(name)) return false;
    return name.toLowerCase().includes(search.toLowerCase());
  });
  return [...filtered].sort((a, b) => {
    if (sortKey === 'player' || sortKey === 'team') {
      const cmp = String(a[sortKey]).localeCompare(String(b[sortKey]));
      return sortDir === 'asc' ? cmp : -cmp;
    }
    const col = LEADERBOARD_COLUMNS.find(c => c.key === sortKey);
    if (!col) return 0;
    const av = colValue(a, col, perGame);
    const bv = colValue(b, col, perGame);
    return sortDir === 'asc' ? av - bv : bv - av;
  });
}

// Phone detection: CSS width, with a fallback for phones that report a desktop width
function isPhoneScreen() {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia && window.matchMedia('(max-width: 768px)').matches) return true;
  const shortSide = Math.min(window.screen.width, window.screen.height);
  const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  return touch && shortSide <= 768;
}

/*******************************************
 * HOOKS
 *******************************************/
function useIsPhone() {
  const [isPhone, setIsPhone] = useState(isPhoneScreen);
  useEffect(() => {
    const update = () => setIsPhone(isPhoneScreen());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return isPhone;
}

// Keeps the signed-in user in state, so admin-only buttons and "My data"
// appear as soon as Firebase finishes restoring the session
function useCurrentUser() {
  const [user, setUser] = useState(() => getAuth().currentUser);
  useEffect(() => onAuthStateChanged(getAuth(), setUser), []);
  return user;
}

function useFetchPublicConfig() {
  const [config, setConfig] = useState({ userId: null, datasetName: null });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchConfig() {
      try {
        const docRef = doc(firestore, PUBLIC_CONFIG_PATH);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) setConfig(docSnap.data());
      } catch (err) {
        console.error('Error fetching public config:', err);
      } finally {
        setLoading(false);
      }
    }
    fetchConfig();
  }, []);

  return { config, loading, setConfig };
}

function useFetchDatasetStructure(userId) {
  const [datasetStructure, setDatasetStructure] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setDatasetStructure([]); // don't leave the last source's datasets in the list
    async function fetchStructure() {
      if (!userId) { setLoading(false); return; }
      setLoading(true);
      try {
        const gamesCollectionRef = collection(firestore, `savedGames/${userId}/games`);
        const snapshot = await getDocs(gamesCollectionRef);
        if (cancelled) return;
        const structure = [];

        snapshot.docs.forEach(docSnap => {
          const data = docSnap.data();
          const datasetName = data.datasetName || docSnap.id;
          const isGAA = data.sport === 'GAA' || !data.sport;
          if (!isGAA) return;

          let dataset = structure.find(d => d.datasetName === datasetName);
          if (!dataset) { dataset = { datasetName, games: [] }; structure.push(dataset); }

          const gameData = data.gameData || [];
          const gameDataArray = Array.isArray(gameData) ? gameData : Object.values(gameData);
          dataset.games.push({
            id: docSnap.id,
            gameName: data.gameName || docSnap.id,
            shotCount: gameDataArray.length,
          });
        });

        structure.sort((a, b) => a.datasetName.localeCompare(b.datasetName));
        setDatasetStructure(structure);
      } catch (err) {
        console.error('Error fetching dataset structure:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchStructure();
    return () => { cancelled = true; };
  }, [userId]);

  return { datasetStructure, loading };
}

// Loads every selected game at the same time (was one after another)
function useFetchMultipleGames(userId, selectedGameIds) {
  const [combinedData, setCombinedData] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function fetchGames() {
      if (!userId || !selectedGameIds || selectedGameIds.length === 0) {
        setCombinedData([]); setLoading(false); return;
      }
      setLoading(true);
      try {
        const snaps = await Promise.all(
          selectedGameIds.map(gameId => getDoc(doc(firestore, `savedGames/${userId}/games`, gameId)))
        );
        if (cancelled) return;

        const allShots = [];
        snaps.forEach((docSnap, i) => {
          if (!docSnap.exists()) return;
          const gameId = selectedGameIds[i];
          const data = docSnap.data();
          const gameData = data.gameData || [];
          const gameDataArray = Array.isArray(gameData) ? gameData : Object.values(gameData);
          gameDataArray.forEach(shot => allShots.push({
            ...shot,
            _gameId: gameId,
            gameName: data.gameName || gameId,
            matchDate: shot.matchDate || data.matchDate || null,
          }));
        });
        setCombinedData(allShots);
      } catch (err) {
        console.error('Error fetching games:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchGames();
    return () => { cancelled = true; };
  }, [userId, selectedGameIds]);

  return { combinedData, loading };
}


/*******************************************
 * SMALL COMPONENTS
 *******************************************/
function Icon({ d, size = 16, children }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d && <path d={d} />}
      {children}
    </svg>
  );
}
Icon.propTypes = { d: PropTypes.string, size: PropTypes.number, children: PropTypes.node };

const PULSE = 'M22 12h-4l-3 9L9 3l-3 9H2';
const GEAR = 'M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1';

function LoadingSpinner({ message = 'Loading...' }) {
  return <div className="pdg-loading"><div className="pdg-spinner"></div><p>{message}</p></div>;
}

function EmptyState({ title, message }) {
  return <div className="pdg-empty"><h3>{title}</h3><p>{message}</p></div>;
}

function StatCard({ label, value, sub, subTone }) {
  return (
    <div className="pdg-stat-card">
      <span className="pdg-stat-label">{label}</span>
      <span className="pdg-stat-value">{value}</span>
      {sub && <span className={`pdg-stat-sub ${subTone || ''}`}>{sub}</span>}
    </div>
  );
}

function Segmented({ options, value, onChange, className = '' }) {
  return (
    <div className={`pdg-toggle-group ${className}`} role="group">
      {options.map(([v, label]) => (
        <button key={String(v)} type="button" className={`pdg-toggle ${value === v ? 'active' : ''}`} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function GameList({ games, selectedGameIds, onToggleGame, limit }) {
  const shown = limit ? games.slice(0, limit) : games;
  return (
    <div className="pdg-game-list">
      {shown.map(game => (
        <label key={game.id} className={`pdg-game-item ${selectedGameIds.includes(game.id) ? 'selected' : ''}`}>
          <input type="checkbox" checked={selectedGameIds.includes(game.id)} onChange={() => onToggleGame(game.id)} />
          <span className="pdg-game-name">{game.gameName}</span>
          <span className="pdg-game-shots">{game.shotCount} shots</span>
        </label>
      ))}
    </div>
  );
}

// Laptop: the big checkbox grid becomes a "32 of 32 games" dropdown
function GamesDropdown({ games, selectedGameIds, onToggleGame, onSelectAll, onDeselectAll }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const allSelected = games.length > 0 && games.every(g => selectedGameIds.includes(g.id));

  return (
    <div className="pdg-field pdg-games" ref={wrapRef}>
      <span className="pdg-field-label">Games</span>
      <button type="button" className="pdg-games-btn" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {selectedGameIds.length} of {games.length} games
        <Icon d="m6 9 6 6 6-6" size={14} />
      </button>
      {open && (
        <div className="pdg-games-pop" role="dialog" aria-label="Choose games">
          <div className="pdg-games-pop-head">
            <span>{selectedGameIds.length} selected</span>
            <button type="button" className="pdg-btn-text" onClick={allSelected ? onDeselectAll : onSelectAll}>
              {allSelected ? 'Deselect all' : 'Select all'}
            </button>
          </div>
          <GameList games={games} selectedGameIds={selectedGameIds} onToggleGame={onToggleGame} />
        </div>
      )}
    </div>
  );
}

/*******************************************
 * LAPTOP LEADERBOARD
 *******************************************/
// Star a player to follow them (shown first on the phone and on Home). Only in a club.
function StarButton({ on, onToggle, name }) {
  return (
    <button
      type="button"
      className={`pdg-star ${on ? 'is-on' : ''}`}
      aria-pressed={on}
      aria-label={on ? `Unstar ${name}` : `Star ${name}`}
      title={on ? 'Starred' : 'Star to follow'}
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
    >
      {on ? '★' : '☆'}
    </button>
  );
}

function MainLeaderboard({
  rows, totalPlayers, userId, gameIds, trendFilters,
  perGame, setPerGame, columnsMode, setColumnsMode,
  search, setSearch, sortKey, sortDir, onSort,
  stars, onStar, starredOnly, setStarredOnly,
}) {
  const columns = columnsMode === 'key' ? KEY_COLUMNS : LEADERBOARD_COLUMNS;

  const arrow = (key) => (sortKey === key
    ? <span className="pdg-sort-arrow">{sortDir === 'desc' ? ' ↓' : ' ↑'}</span>
    : null);

  const ariaSort = (key) => (sortKey === key ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none');

  return (
    <div className="pdg-main-board">
      <div className="pdg-board-header">
        <div className="pdg-board-title">
          <h3>Leaderboard</h3>
          <span>
            {totalPlayers} players · {perGame ? 'per game' : 'totals'} · click a player for trends
          </span>
        </div>
        <Segmented options={[[false, 'Totals'], [true, 'Per game']]} value={perGame} onChange={setPerGame} className="is-small" />
        <Segmented options={[['key', 'Key stats'], ['all', 'All columns']]} value={columnsMode} onChange={setColumnsMode} className="is-small is-neutral" />
        {onStar && (
          <button type="button" className={`pdg-star-filter ${starredOnly ? 'is-on' : ''}`} aria-pressed={starredOnly} onClick={() => setStarredOnly(v => !v)}>
            ★ Starred only{stars.length ? ` (${stars.length})` : ''}
          </button>
        )}
        <div className="pdg-search">
          <input type="text" aria-label="Search players" placeholder="Search players…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
      </div>

      <div className="pdg-table-wrap">
        <table className="pdg-table">
          <thead>
            <tr>
              <th className="pdg-rank-col">#</th>
              <th onClick={() => onSort('player')} className="pdg-sortable" aria-sort={ariaSort('player')}>Player{arrow('player')}</th>
              {columns.map(col => (
                <th key={col.key} onClick={() => onSort(col.key)} className={`pdg-sortable ${sortKey === col.key ? 'is-sorted' : ''}`} aria-sort={ariaSort(col.key)}>
                  {col.label}{arrow(col.key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={`${p.team}-${p.player}`} className={onStar && stars.includes(starKey(p.team, p.player)) ? 'is-starred' : ''}>
                <td className="pdg-rank-col">
                  {onStar
                    ? <span className="pdg-rank-star"><StarButton on={stars.includes(starKey(p.team, p.player))} onToggle={() => onStar(p)} name={p.player} />{i + 1}</span>
                    : i + 1}
                </td>
                <td className="pdg-player-cell">
                  <Link to="/analysis/gaa-dashboard" state={{ teamName: p.team, playerName: p.player, userId, gameIds, ...trendFilters, view: 'trends', from: 'Player Data' }}>
                    {p.player}
                  </Link>
                  <span>{p.team} · {p.games} {p.games === 1 ? 'game' : 'games'}</span>
                </td>
                {columns.map(col => {
                  if (col.signed) {
                    const v = Number(colValue(p, col, perGame).toFixed(col.decimals));
                    const tone = v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
                    return (
                      <td key={col.key}><span className={`pdg-diff-chip ${tone}`}>{colText(p, col, perGame)}</span></td>
                    );
                  }
                  const style = col.compareTo
                    ? { color: compareColour(p, col), fontWeight: 600 }
                    : col.strong ? { fontWeight: 700 } : col.muted ? { color: 'var(--text-secondary)' } : undefined;
                  return (
                    <td key={col.key} style={style}>
                      {colText(p, col, perGame)}
                      {col.expected && <span className="pdg-expected"> ({expectedText(p, col, perGame)})</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <div className="pdg-table-empty">{starredOnly ? 'You haven\'t starred anyone here yet. Tap ☆ next to a player.' : `No players match “${search}”`}</div>}
      </div>
    </div>
  );
}

/*******************************************
 * PHONE COMPONENTS
 *******************************************/
function PhonePlayerCard({ p, rank, perGame, onOpen, starred, onStar }) {
  const diff = perGame ? p.diff / (p.games || 1) : p.diff;
  const tone = diff > 0.05 ? 'up' : diff < -0.05 ? 'down' : 'flat';
  const per = (v, d = 1) => (perGame ? (v / (p.games || 1)).toFixed(d) : String(v));
  return (
    <div
      role="button"
      tabIndex={0}
      className={`pdg-m-card ${starred ? 'is-starred' : ''}`}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}
    >
      <div className="pdg-m-card-top">
        {onStar ? <StarButton on={starred} onToggle={onStar} name={p.player} /> : <span className="pdg-m-rank">{rank}</span>}
        <span className="pdg-m-who">
          <strong>{p.player}</strong>
          <span>{p.team} · {p.games} {p.games === 1 ? 'game' : 'games'}</span>
        </span>
        <span className="pdg-m-score">
          <b>{per(p.score)}</b>
          <span className={`pdg-diff-chip ${tone}`}>
            {signed(diff)} vs {(perGame ? p.xScore / (p.games || 1) : p.xScore).toFixed(1)}
          </span>
        </span>
      </div>
      <div className="pdg-m-card-stats">
        <span><small>Shots</small><b>{per(p.totalShots)}</b></span>
        <span><small>Goals</small><b style={{ color: p.goals >= p.xGoals ? GREEN : RED }}>{per(p.goals)}</b></span>
        <span><small>Points</small><b style={{ color: p.points >= p.xPoints ? GREEN : RED }}>{per(p.points)}</b></span>
        <span><small>Accuracy</small><b>{p.accuracy.toFixed(0)}%</b></span>
      </div>
    </div>
  );
}

function PhonePlayerDetail({ p, rank, perGame, setPerGame, onClose, userId, gameIds, trendFilters }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const g = p.games || 1;
  const per = (v, d = 1) => (perGame ? (v / g).toFixed(d) : (Number.isInteger(v) ? String(v) : v.toFixed(d)));
  const score = perGame ? p.score / g : p.score;
  const xScore = perGame ? p.xScore / g : p.xScore;
  const diff = score - xScore;
  const max = Math.max(score, xScore, 0.0001);

  const tiles = [
    { label: 'GOALS', value: per(p.goals), sub: `xG ${per(p.xGoals, 1)}`, colour: p.goals >= p.xGoals ? GREEN : RED },
    { label: 'POINTS', value: per(p.points), sub: `xP ${per(p.xPoints, 1)}`, colour: p.points >= p.xPoints ? GREEN : RED },
    { label: 'ACCURACY', value: `${p.accuracy.toFixed(0)}%`, sub: `${p.scored} of ${p.totalShots}` },
    { label: '2PT', value: per(p.twoPointers), sub: 'outside the arc' },
    { label: '1PT', value: per(p.onePointers), sub: 'inside the arc' },
    { label: 'MISSES', value: per(p.misses), sub: 'wide, short, post' },
    { label: 'SHOTS', value: per(p.totalShots), sub: perGame ? 'per game' : `${(p.totalShots / g).toFixed(1)} per game` },
    { label: 'AVG DIST', value: p.avgDist.toFixed(1), sub: 'metres' },
    { label: 'GAMES', value: String(p.games), sub: 'in selection' },
  ];

  return (
    <div className="pdg-m-detail" role="dialog" aria-modal="true" aria-label={`${p.player} stats`}>
      <header className="pdg-m-detail-head">
        <button type="button" className="pdg-m-back" onClick={onClose}>
          <Icon d="m15 6-6 6 6 6" size={18} />Leaderboard
        </button>
      </header>

      <div className="pdg-m-detail-body">
        <div className="pdg-m-detail-who">
          <span className="pdg-m-detail-rank">{rank}</span>
          <div>
            <h1>{p.player}</h1>
            <span>{p.team} · {p.games} {p.games === 1 ? 'game' : 'games'} · {p.totalShots} shots</span>
          </div>
        </div>

        <section className="pdg-m-vs" aria-label="Score versus expected">
          <div className="pdg-m-vs-nums">
            <div><span>SCORE</span><b>{perGame ? score.toFixed(1) : score}</b></div>
            <div><span>XSCORE</span><b className="is-muted">{xScore.toFixed(1)}</b></div>
            <span className={`pdg-diff-chip is-big ${diff > 0.05 ? 'up' : diff < -0.05 ? 'down' : 'flat'}`}>{signed(diff)}</span>
          </div>
          <div className="pdg-m-bars" aria-hidden="true">
            <div><i style={{ width: `${(score / max) * 100}%` }} /></div>
            <div><i className="is-expected" style={{ width: `${(xScore / max) * 100}%` }} /></div>
          </div>
          <p>
            {Math.abs(diff) < 0.05
              ? 'Scoring exactly what the model expects from these shots'
              : `Scoring ${Math.abs(diff).toFixed(1)} ${diff > 0 ? 'more' : 'less'} than the model expects from these shots`}
          </p>
        </section>

        <Segmented options={[[false, 'Totals'], [true, 'Per game']]} value={perGame} onChange={setPerGame} className="is-full" />

        <section className="pdg-m-tiles" aria-label="All stats">
          {tiles.map(t => (
            <div key={t.label} className="pdg-m-tile">
              <span>{t.label}</span>
              <b style={t.colour ? { color: t.colour } : undefined}>{t.value}</b>
              <small>{t.sub}</small>
            </div>
          ))}
        </section>
      </div>

      <div className="pdg-m-detail-foot">
        <Link
          to="/analysis/gaa-dashboard"
          state={{ teamName: p.team, playerName: p.player, userId, gameIds, ...trendFilters, view: 'trends', from: 'Player Data' }}
          className="pdg-m-primary"
        >
          View trends <Icon d="M5 12h14M13 6l6 6-6 6" size={18} />
        </Link>
      </div>
    </div>
  );
}

function PhoneFiltersSheet({
  onClose, dataSource, onDataSource, canUseOwn, sourceOptions,
  datasetStructure, selectedDatasetName, setSelectedDatasetName,
  games, selectedGameIds, onToggleGame, onSelectAll, onDeselectAll,
  availableYears, selectedYear, setSelectedYear,
  availableTeams, selectedTeam, setSelectedTeam,
  shotType, setShotType, onReset, resultCount, loading,
}) {
  const [showAllGames, setShowAllGames] = useState(false);
  const allSelected = games.length > 0 && games.every(g => selectedGameIds.includes(g.id));

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="pdg-m-overlay" onClick={onClose}>
      <section className="pdg-m-sheet" role="dialog" aria-modal="true" aria-label="Filters" onClick={e => e.stopPropagation()}>
        <div className="pdg-m-handle" />
        <div className="pdg-m-sheet-head">
          <h2>Filters</h2>
          <button type="button" className="pdg-btn-text" onClick={onReset}>Reset</button>
        </div>

        <div className="pdg-m-sheet-body">
          {canUseOwn && (
            <Segmented
              options={sourceOptions}
              value={dataSource}
              onChange={onDataSource}
              className="is-full"
            />
          )}

          <label className="pdg-field">
            <span className="pdg-field-label">Dataset</span>
            <select value={selectedDatasetName} onChange={e => setSelectedDatasetName(e.target.value)}>
              <option value="">Select a dataset…</option>
              {datasetStructure.map(ds => (
                <option key={ds.datasetName} value={ds.datasetName}>{ds.datasetName} ({ds.games.length} games)</option>
              ))}
            </select>
          </label>

          {games.length > 0 && (
            <div className="pdg-field">
              <div className="pdg-m-field-row">
                <span className="pdg-field-label">Games · {selectedGameIds.length} of {games.length}</span>
                <button type="button" className="pdg-btn-text" onClick={allSelected ? onDeselectAll : onSelectAll}>
                  {allSelected ? 'Deselect all' : 'Select all'}
                </button>
              </div>
              <GameList
                games={games}
                selectedGameIds={selectedGameIds}
                onToggleGame={onToggleGame}
                limit={showAllGames ? 0 : 3}
              />
              {games.length > 3 && (
                <button type="button" className="pdg-m-more" onClick={() => setShowAllGames(s => !s)}>
                  {showAllGames ? 'Show fewer games' : `Show all ${games.length} games`}
                </button>
              )}
            </div>
          )}

          <div className="pdg-field">
            <span className="pdg-field-label">Year</span>
            <div className="pdg-m-chips">
              {['All', ...availableYears.map(String)].map(y => (
                <button key={y} type="button" className={selectedYear === y ? 'active' : ''} onClick={() => setSelectedYear(y)}>
                  {y === 'All' ? 'All' : y}
                </button>
              ))}
            </div>
          </div>

          <div className="pdg-m-two">
            <label className="pdg-field">
              <span className="pdg-field-label">Team</span>
              <select value={selectedTeam} onChange={e => setSelectedTeam(e.target.value)}>
                <option value="All">All teams</option>
                {availableTeams.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <label className="pdg-field">
              <span className="pdg-field-label">Shot type</span>
              <select value={shotType} onChange={e => setShotType(e.target.value)}>
                {SHOT_TYPES.map(([v, l]) => <option key={v} value={v}>{v === 'all' ? 'All shots' : l}</option>)}
              </select>
            </label>
          </div>
        </div>

        <div className="pdg-m-sheet-foot">
          <button type="button" className="pdg-m-primary" onClick={onClose}>
            {loading ? 'Loading…' : `Show ${resultCount} ${resultCount === 1 ? 'player' : 'players'}`}
          </button>
        </div>
      </section>
    </div>
  );
}

/*******************************************
 * MODALS (unchanged)
 *******************************************/
function CalibrationModal({ isOpen, onClose, stats, calibrationModel }) {
  if (!isOpen) return null;
  
  return (
    <div className="pdg-modal-overlay" onClick={onClose}>
      <div className="pdg-modal pdg-modal-wide" onClick={e => e.stopPropagation()}>
        <div className="pdg-modal-header">
          <h2>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '0.5rem', verticalAlign: 'middle' }}>
              <path d="M22 12h-4l-3 9L9 3l-3 9H2"/>
            </svg>
            Model Calibration
          </h2>
          <button className="pdg-modal-close" onClick={onClose}>×</button>
        </div>
        <div className="pdg-modal-body">
          {calibrationModel && (
            <div className="pdg-calibration-source">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                <polyline points="22 4 12 14.01 9 11.01"/>
              </svg>
              <span>Using calibration data from <strong>{CALIBRATION_DATASET}</strong> ({calibrationModel.shotCount} shots)</span>
            </div>
          )}
          
          <p className="pdg-form-hint" style={{ marginBottom: '1.5rem' }}>
            Compare expected values (xP, xG) against actual results to assess model accuracy. 
            A calibration near 100% indicates well-calibrated predictions.
          </p>
          
          <div className="pdg-calibration-grid">
            <div className="pdg-calibration-card">
              <div className="pdg-calibration-icon">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10"/>
                  <path d="M12 6v6l4 2"/>
                </svg>
              </div>
              <div className="pdg-calibration-header">
                <span>Expected Points (xP)</span>
                <span className={`pdg-calibration-badge ${Math.abs(stats.xpCalibration - 100) <= 10 ? 'good' : Math.abs(stats.xpCalibration - 100) <= 20 ? 'ok' : 'poor'}`}>
                  {stats.xpCalibration.toFixed(1)}%
                </span>
              </div>
              <div className="pdg-calibration-values">
                <div><span>Actual</span><strong>{stats.points}</strong></div>
                <div><span>Expected</span><strong>{stats.totalXP.toFixed(1)}</strong></div>
                <div><span>Difference</span><strong className={stats.xpDiff >= 0 ? 'positive' : 'negative'}>{stats.xpDiff >= 0 ? '+' : ''}{stats.xpDiff.toFixed(1)}</strong></div>
              </div>
              <div className={`pdg-calibration-status ${Math.abs(stats.xpCalibration - 100) <= 10 ? 'good' : Math.abs(stats.xpCalibration - 100) <= 20 ? 'ok' : 'poor'}`}>
                {Math.abs(stats.xpCalibration - 100) <= 10 ? '✓ Well calibrated' : 
                 stats.xpCalibration > 100 ? '↑ Players outperforming model' : 
                 '↓ Players underperforming model'}
              </div>
            </div>
            
            <div className="pdg-calibration-card">
              <div className="pdg-calibration-icon">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="3" width="18" height="18" rx="2"/>
                  <path d="M12 8v8M8 12h8"/>
                </svg>
              </div>
              <div className="pdg-calibration-header">
                <span>Expected Goals (xG)</span>
                <span className={`pdg-calibration-badge ${Math.abs(stats.xgCalibration - 100) <= 15 ? 'good' : Math.abs(stats.xgCalibration - 100) <= 30 ? 'ok' : 'poor'}`}>
                  {stats.xgCalibration.toFixed(1)}%
                </span>
              </div>
              <div className="pdg-calibration-values">
                <div><span>Actual</span><strong>{stats.goals}</strong></div>
                <div><span>Expected</span><strong>{stats.totalXG.toFixed(1)}</strong></div>
                <div><span>Difference</span><strong className={stats.xgDiff >= 0 ? 'positive' : 'negative'}>{stats.xgDiff >= 0 ? '+' : ''}{stats.xgDiff.toFixed(1)}</strong></div>
              </div>
              <div className={`pdg-calibration-status ${Math.abs(stats.xgCalibration - 100) <= 15 ? 'good' : Math.abs(stats.xgCalibration - 100) <= 30 ? 'ok' : 'poor'}`}>
                {Math.abs(stats.xgCalibration - 100) <= 15 ? '✓ Well calibrated' : 
                 stats.xgCalibration > 100 ? '↑ Players outperforming model' : 
                 '↓ Players underperforming model'}
              </div>
            </div>
          </div>
          
          <div className="pdg-calibration-legend">
            <h4>Understanding Calibration</h4>
            <div className="pdg-legend-items">
              <div className="pdg-legend-item">
                <span className="pdg-calibration-badge good">90-110%</span>
                <span>Excellent - Model predictions closely match reality</span>
              </div>
              <div className="pdg-legend-item">
                <span className="pdg-calibration-badge ok">80-120%</span>
                <span>Good - Minor deviations, acceptable for analysis</span>
              </div>
              <div className="pdg-legend-item">
                <span className="pdg-calibration-badge poor">&lt;80% or &gt;120%</span>
                <span>Needs Review - Consider retraining the model</span>
              </div>
            </div>
          </div>
        </div>
        <div className="pdg-modal-footer">
          <button className="pdg-btn-primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function AdminPanel({ isOpen, onClose, datasets, currentConfig, onSave, userId, activeUserId }) {
  const ADMIN_EMAIL = 'fetzmitchell@gmail.com';
  
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  
  const [selectedUser, setSelectedUser] = useState(currentConfig?.userId || DEFAULT_USER_ID);
  const [selectedDataset, setSelectedDataset] = useState(currentConfig?.datasetName || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => { 
    if (currentConfig) { 
      setSelectedUser(currentConfig.userId || DEFAULT_USER_ID); 
      setSelectedDataset(currentConfig.datasetName || ''); 
    } 
  }, [currentConfig]);

  // Reset auth state when modal closes
  useEffect(() => {
    if (!isOpen) {
      setIsAuthenticated(false);
      setEmail('');
      setPassword('');
      setAuthError('');
    }
  }, [isOpen]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    
    // Check if email is the admin email
    if (email !== ADMIN_EMAIL) {
      setAuthError('Access denied. Admin privileges required.');
      return;
    }
    
    setAuthLoading(true);
    
    try {
      // Use Firebase to verify the credentials
      const { signInWithEmailAndPassword } = await import('firebase/auth');
      const auth = getAuth();
      await signInWithEmailAndPassword(auth, email, password);
      setIsAuthenticated(true);
    } catch (err) {
      console.error('Auth error:', err);
      if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
        setAuthError('Invalid password');
      } else if (err.code === 'auth/user-not-found') {
        setAuthError('User not found');
      } else if (err.code === 'auth/too-many-requests') {
        setAuthError('Too many attempts. Please try again later.');
      } else {
        setAuthError(err.message || 'Authentication failed');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSave = async () => {
    if (!selectedUser || !selectedDataset) { 
      Swal.fire('Error', 'Please fill in both fields', 'error'); 
      return; 
    }
    setSaving(true);
    try {
      await setDoc(doc(firestore, PUBLIC_CONFIG_PATH), { 
        userId: selectedUser, 
        datasetName: selectedDataset, 
        updatedAt: new Date().toISOString(), 
        updatedBy: userId 
      });
      onSave({ userId: selectedUser, datasetName: selectedDataset });
      Swal.fire('Success!', 'Public dataset configuration saved.', 'success');
      onClose();
    } catch (err) { 
      Swal.fire('Error', err.message, 'error'); 
    } finally { 
      setSaving(false); 
    }
  };

  if (!isOpen) return null;
  
  return (
    <div className="pdg-modal-overlay" onClick={onClose}>
      <div className="pdg-modal" onClick={e => e.stopPropagation()}>
        <div className="pdg-modal-header">
          <h2>Admin Panel</h2>
          <button className="pdg-modal-close" onClick={onClose}>×</button>
        </div>
        
        {!isAuthenticated ? (
          // Login Form
          <div className="pdg-modal-body">
            <div className="pdg-form-section">
              <h3>Admin Login</h3>
              <p className="pdg-form-hint">Please enter your admin credentials to continue.</p>
              
              <form onSubmit={handleLogin}>
                <div className="pdg-form-group">
                  <label>Email</label>
                  <input 
                    type="email" 
                    value={email} 
                    onChange={e => setEmail(e.target.value)} 
                    placeholder="Enter admin email..."
                    autoComplete="email"
                  />
                </div>
                <div className="pdg-form-group">
                  <label>Password</label>
                  <input 
                    type="password" 
                    value={password} 
                    onChange={e => setPassword(e.target.value)} 
                    placeholder="Enter password..."
                    autoComplete="current-password"
                  />
                </div>
                
                {authError && (
                  <div className="pdg-auth-error">{authError}</div>
                )}
                
                <div className="pdg-modal-footer" style={{ padding: '1rem 0 0', borderTop: 'none', background: 'transparent' }}>
                  <button type="button" className="pdg-btn-secondary" onClick={onClose}>Cancel</button>
                  <button type="submit" className="pdg-btn-primary" disabled={authLoading}>
                    {authLoading ? 'Verifying...' : 'Login'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : (
          // Settings Form (after authentication)
          <>
            <div className="pdg-modal-body">
              <div className="pdg-form-section">
                <h3>Public Dataset Settings</h3>
                <p className="pdg-form-hint">Choose which dataset visitors see by default on the Player Analytics page.</p>
                
                <div className="pdg-form-group">
                  <label>Default Dataset</label>
                  <select value={selectedDataset} onChange={e => setSelectedDataset(e.target.value)}>
                    <option value="">-- Select Dataset --</option>
                    {datasets.map(ds => (
                      <option key={ds.datasetName} value={ds.datasetName}>
                        {ds.datasetName} ({ds.games.length} games)
                      </option>
                    ))}
                  </select>
                </div>
                
                <div className="pdg-current-config">
                  <h4>Current Configuration</h4>
                  <p><strong>User ID:</strong> {currentConfig?.userId || DEFAULT_USER_ID}</p>
                  <p><strong>Dataset:</strong> {currentConfig?.datasetName || 'Not set'}</p>
                </div>
              </div>
            </div>
            <div className="pdg-modal-footer">
              <button className="pdg-btn-secondary" onClick={onClose}>Cancel</button>
              <button className="pdg-btn-primary" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/*******************************************
 * MAIN COMPONENT
 *******************************************/
export default function PlayerDataGAA() {
  const currentUser = useCurrentUser();
  const isAdmin = !!currentUser && ADMIN_USERS.includes(currentUser.uid);
  const isPhone = useIsPhone();

  const { config: publicConfig, loading: configLoading, setConfig: setPublicConfig } = useFetchPublicConfig();
  const { calibrationModel } = useCalibrationModel();
  const club = useClub();
  const inClub = !!club.activeClub;
  const [pickedSource, setPickedSource] = useState('');
  const [starredOnly, setStarredOnly] = useState(false);
  const [selectedDatasetName, setSelectedDatasetName] = useState('');
  const [selectedGameIds, setSelectedGameIds] = useState([]);
  const [selectedYear, setSelectedYear] = useState('All');
  const [selectedTeam, setSelectedTeam] = useState('All');
  const [shotType, setShotType] = useState('all');
  const [showAdmin, setShowAdmin] = useState(false);
  const [showCalibration, setShowCalibration] = useState(false);

  // Leaderboard view state (shared by the laptop table and the phone cards)
  const [sortKey, setSortKey] = useState('score');
  const [sortDir, setSortDir] = useState('desc');
  const [search, setSearch] = useState('');
  const [perGame, setPerGame] = useState(false);
  const [columnsMode, setColumnsMode] = useState('key'); // 'key' | 'all'

  // Phone-only state
  const [showFilters, setShowFilters] = useState(false);
  const [openPlayerKey, setOpenPlayerKey] = useState(null);
  const [visibleCount, setVisibleCount] = useState(30);
  const [showSearch, setShowSearch] = useState(false);

  // Which games you can look at:
  // - in a club: the club's games (analysts can also pick their own)
  // - signed in, no club, nothing saved: the example season
  // - no club yet, but you have saved games: your own games
  // Only the admin can open the public dataset.
  const { datasets: analysisDatasets, isExample = false, loading: analysisLoading } = useAnalysisData();
  const sourceOptions = useMemo(() => {
    if (isExample) return [['example', 'Example']];
    const opts = inClub ? [['club', 'Club']] : [];
    if (!club.isViewer) opts.push(['own', 'My data']);
    if (isAdmin) opts.splice(inClub ? opts.length : 0, 0, ['public', 'Public data']);
    return opts;
  }, [isExample, inClub, club.isViewer, isAdmin]);
  // What you picked, or the first one if you haven't picked (or can't use it any more)
  const dataSource = sourceOptions.some(([k]) => k === pickedSource) ? pickedSource : sourceOptions[0][0];
  // Still finding out who you are or whether you're in a club: don't flash someone else's games
  const waiting = !currentUser || (club.loading || (!inClub && analysisLoading));
  const clubMode = dataSource === 'club';
  // Club and example games are already loaded and carry their shots
  const localMode = clubMode || dataSource === 'example';
  const localDatasets = clubMode ? club.clubDatasets : analysisDatasets;

  // Determine active user ID based on data source
  const activeUserId = useMemo(() => {
    if (clubMode) return club.activeClub?.ownerUid;
    if (dataSource === 'own' && currentUser) return currentUser.uid;
    return publicConfig?.userId || DEFAULT_USER_ID;
  }, [clubMode, club.activeClub, dataSource, currentUser, publicConfig]);

  const fetchedStructure = useFetchDatasetStructure(localMode || waiting ? null : activeUserId);
  // Same shape as the fetched structure
  const localStructure = useMemo(() => {
    if (!localMode) return [];
    return Object.entries(localDatasets || {})
      .map(([datasetName, d]) => ({
        datasetName,
        games: (d.games || []).map(g => ({ id: g.gameId, gameName: g.gameName, shotCount: g.gameDataCount || 0 })),
      }))
      .sort((a, b) => a.datasetName.localeCompare(b.datasetName));
  }, [localMode, localDatasets]);
  const datasetStructure = localMode ? localStructure : fetchedStructure.datasetStructure;
  const structureLoading = waiting || (clubMode ? club.clubDataLoading : !localMode && fetchedStructure.loading);
  const currentDataset = useMemo(() => datasetStructure.find(d => d.datasetName === selectedDatasetName), [datasetStructure, selectedDatasetName]);
  const gamesInDataset = useMemo(() => currentDataset?.games || [], [currentDataset]);
  const fetchedGames = useFetchMultipleGames(localMode || waiting ? null : activeUserId, selectedGameIds);
  const localCombined = useMemo(() => {
    if (!localMode) return [];
    const byId = {};
    Object.values(localDatasets || {}).forEach(d => (d.games || []).forEach(g => { byId[g.gameId] = g; }));
    const shots = [];
    selectedGameIds.forEach(id => {
      const g = byId[id];
      if (!g) return;
      (g.gameData || []).forEach(shot => shots.push({ ...shot, _gameId: id, gameName: g.gameName || id, matchDate: shot.matchDate || g.matchDate || null }));
    });
    return shots;
  }, [localMode, localDatasets, selectedGameIds]);
  const combinedData = localMode ? localCombined : fetchedGames.combinedData;
  const dataLoading = clubMode ? club.clubDataLoading : !localMode && fetchedGames.loading;

  // Stars (club or example games), shared with Home
  const stars = useMemo(() => club.stars || [], [club.stars]);
  const toggleStar = useCallback((p) => {
    const k = starKey(p.team, p.player);
    club.updateStars(stars.includes(k) ? stars.filter(x => x !== k) : [...stars, k]);
  }, [club, stars]);
  // Auto-select default dataset: AllIreland2025 or public config or first available
  useEffect(() => {
    if (datasetStructure.length > 0 && !datasetStructure.some(d => d.datasetName === selectedDatasetName)) {
      const defaultDs = datasetStructure.find(d => d.datasetName === DEFAULT_DATASET);
      if (defaultDs) {
        setSelectedDatasetName(DEFAULT_DATASET);
        return;
      }
      if (dataSource === 'public' && publicConfig?.datasetName) {
        const configDs = datasetStructure.find(d => d.datasetName === publicConfig.datasetName);
        if (configDs) {
          setSelectedDatasetName(publicConfig.datasetName);
          return;
        }
      }
      setSelectedDatasetName(datasetStructure[0].datasetName);
    }
  }, [datasetStructure, selectedDatasetName, dataSource, publicConfig]);

  // Auto-select all games when dataset changes
  useEffect(() => {
    currentDataset ? setSelectedGameIds(currentDataset.games.map(g => g.id)) : setSelectedGameIds([]);
  }, [currentDataset]);

  // Switching between public data and my data starts from that source's default dataset
  const handleDataSource = useCallback((src) => {
    if (src === dataSource) return;
    setPickedSource(src);
    setSelectedDatasetName('');
    setSelectedTeam('All');
  }, [dataSource]);

  const handleToggleGame = useCallback(id => setSelectedGameIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]), []);
  const handleSelectAll = useCallback(() => currentDataset && setSelectedGameIds(currentDataset.games.map(g => g.id)), [currentDataset]);
  const handleDeselectAll = useCallback(() => setSelectedGameIds([]), []);

  const handleResetFilters = useCallback(() => {
    setSelectedYear('All');
    setSelectedTeam('All');
    setShotType('all');
    setSearch('');
    if (currentDataset) setSelectedGameIds(currentDataset.games.map(g => g.id));
  }, [currentDataset]);

  const handleSort = useCallback((key) => {
    if (sortKey === key) setSortDir(d => (d === 'desc' ? 'asc' : 'desc'));
    else { setSortKey(key); setSortDir(key === 'player' ? 'asc' : 'desc'); }
  }, [sortKey]);

  const formattedLeaderboard = useMemo(() => {
    if (!combinedData || combinedData.length === 0) return [];

    const shotsFiltered = combinedData.filter(shot =>
      matchesYear(shot, selectedYear) &&
      (selectedTeam === 'All' || shot.team === selectedTeam) &&
      matchesShotType(shot, shotType)
    );
    if (shotsFiltered.length === 0) return [];

    // Same rules as Team Trends and Team Details (components/shotScoring.js)
    const agg = {};
    shotsFiltered.forEach(shot => {
      const name = playerNameOf(shot);
      const team = teamOf(shot);
      const key = `${team}__${name}`;
      if (!agg[key]) agg[key] = { player: name, team, totals: emptyTotals(), gamesSet: new Set() };
      agg[key].gamesSet.add(matchKey(shot));
      addToTotals(agg[key].totals, evaluateShot(shot, calibrationModel));
    });

    return Object.values(agg).map(a => {
      const t = finishTotals(a.totals, a.gamesSet.size);
      return { player: a.player, team: a.team, ...t, Total_Points: t.points };
    });
  }, [combinedData, selectedYear, selectedTeam, shotType, calibrationModel]);

  const rows = useMemo(() => {
    const sorted = filterAndSort(formattedLeaderboard, { search, sortKey, sortDir, perGame });
    return localMode && starredOnly ? sorted.filter(p => stars.includes(starKey(p.team, p.player))) : sorted;
  }, [formattedLeaderboard, search, sortKey, sortDir, perGame, localMode, starredOnly, stars]);
  // Phone: starred players pinned at the top
  const phoneRows = useMemo(() => {
    if (!localMode || starredOnly || !stars.length) return rows;
    const isStar = p => stars.includes(starKey(p.team, p.player));
    return [...rows.filter(isStar), ...rows.filter(p => !isStar(p))];
  }, [rows, localMode, starredOnly, stars]);

  // Phone: start the list from the top whenever what's shown changes
  useEffect(() => { setVisibleCount(30); }, [formattedLeaderboard, search, sortKey, sortDir, perGame]);

  const availableYears = useMemo(() => { const years = new Set(); combinedData.forEach(s => { if (s.matchDate) years.add(new Date(s.matchDate).getFullYear()); }); return Array.from(years).sort((a, b) => b - a); }, [combinedData]);
  const availableTeams = useMemo(() => { const teams = new Set(); combinedData.forEach(s => { if (s.team) teams.add(s.team); }); return Array.from(teams).sort(); }, [combinedData]);

  const stats = useMemo(() => {
    const players = formattedLeaderboard.length;
    const shots = formattedLeaderboard.reduce((s, p) => s + p.totalShots, 0);
    const points = formattedLeaderboard.reduce((s, p) => s + p.points, 0);
    const goals = formattedLeaderboard.reduce((s, p) => s + p.goals, 0);
    const scored = formattedLeaderboard.reduce((s, p) => s + p.scored, 0);
    const totalXP = formattedLeaderboard.reduce((s, p) => s + (p.xPoints || 0), 0);
    const totalXG = formattedLeaderboard.reduce((s, p) => s + (p.xGoals || 0), 0);
    const score = goals * 3 + points;
    const xScore = totalXP + totalXG * 3;

    // Overall accuracy: scores ÷ shots across everyone (no longer an average of player averages)
    const accuracy = shots ? (scored / shots) * 100 : 0;

    // Calibration metrics
    const xpDiff = points - totalXP;
    const xgDiff = goals - totalXG;
    const xpCalibration = totalXP > 0 ? (points / totalXP * 100) : 0; // 100% = perfectly calibrated
    const xgCalibration = totalXG > 0 ? (goals / totalXG * 100) : 0;

    return {
      players, shots, points, goals, scored, score, xScore, accuracy,
      totalXP, totalXG, xpDiff, xgDiff, xpCalibration, xgCalibration,
    };
  }, [formattedLeaderboard]);

  const toneFor = (n) => (n > 0.05 ? 'up' : n < -0.05 ? 'down' : '');

  const statCards = [
    { label: 'Shots', value: formatInt(stats.shots), sub: `${stats.players} players · ${selectedGameIds.length} ${selectedGameIds.length === 1 ? 'game' : 'games'}` },
    { label: 'Score', value: formatInt(stats.score), sub: `${signed(stats.score - stats.xScore)} vs xScore ${formatDec(stats.xScore)}`, subTone: toneFor(stats.score - stats.xScore) },
    { label: 'Points', value: formatInt(stats.points), sub: `${signed(stats.xpDiff)} vs xP ${formatDec(stats.totalXP)}`, subTone: toneFor(stats.xpDiff) },
    { label: 'Goals', value: formatInt(stats.goals), sub: `${signed(stats.xgDiff)} vs xG ${formatDec(stats.totalXG)}`, subTone: toneFor(stats.xgDiff) },
    { label: 'Accuracy', value: `${stats.accuracy.toFixed(0)}%`, sub: `${formatInt(stats.scored)} scores from ${formatInt(stats.shots)} shots` },
  ];

  const shotTypeLabel = (SHOT_TYPES.find(([v]) => v === shotType) || SHOT_TYPES[0])[1];
  const activeFilterCount =
    (selectedYear !== 'All' ? 1 : 0) +
    (selectedTeam !== 'All' ? 1 : 0) +
    (shotType !== 'all' ? 1 : 0) +
    (gamesInDataset.length && selectedGameIds.length !== gamesInDataset.length ? 1 : 0);

  const hasResults = !dataLoading && selectedGameIds.length > 0 && formattedLeaderboard.length > 0;

  const renderEmptyStates = () => (
    <>
      {dataLoading && <LoadingSpinner message="Loading player data..." />}
      {!dataLoading && !selectedDatasetName && <EmptyState title="No Dataset Selected" message="Choose a dataset to begin" />}
      {!dataLoading && selectedDatasetName && selectedGameIds.length === 0 && <EmptyState title="No Games Selected" message="Select games to view player stats" />}
      {!dataLoading && selectedGameIds.length > 0 && formattedLeaderboard.length === 0 && combinedData.length > 0 && (
        <EmptyState title="No Shots Match" message="Try clearing some filters" />
      )}
    </>
  );

  const exampleNote = isExample && (
    <div className="jc-banner" role="note">
      <span><strong>This is an example, using Kerry's 2025 championship.</strong> Once you join a club you'll see its players here instead.</span>
    </div>
  );

  const modals = (
    <>
      <CalibrationModal isOpen={showCalibration} onClose={() => setShowCalibration(false)} stats={stats} calibrationModel={calibrationModel} />
      {isAdmin && (
        <AdminPanel isOpen={showAdmin} onClose={() => setShowAdmin(false)} datasets={datasetStructure} currentConfig={publicConfig} onSave={setPublicConfig} userId={currentUser?.uid} activeUserId={activeUserId} />
      )}
    </>
  );

  if (configLoading || structureLoading) return <div className="pdg-page"><LoadingSpinner message="Loading..." /></div>;

  /* ---------------------------- PHONE ---------------------------- */
  if (isPhone) {
    const openIndex = openPlayerKey ? rows.findIndex(p => `${p.team}__${p.player}` === openPlayerKey) : -1;
    const openPlayer = openIndex >= 0 ? rows[openIndex] : null;

    return (
      <div className="pdg-page pdg-m">
        <header className="pdg-m-header">
          <h1>Player Analytics</h1>
          <button type="button" className="pdg-m-icon" aria-label="Model accuracy" onClick={() => setShowCalibration(true)}>
            <Icon d={PULSE} size={20} />
          </button>
          {isAdmin && (
            <button type="button" className="pdg-m-icon" aria-label="Admin settings" onClick={() => setShowAdmin(true)}>
              <Icon d={GEAR} size={20}><circle cx="12" cy="12" r="3" /></Icon>
            </button>
          )}
        </header>

        {exampleNote}
        <button type="button" className="pdg-m-filterbar" onClick={() => setShowFilters(true)}>
          <Icon d="M4 6h16M7 12h10M10 18h4" size={20} />
          <span className="pdg-m-filterbar-text">
            <strong>{selectedDatasetName || 'Choose a dataset'} · {selectedGameIds.length} {selectedGameIds.length === 1 ? 'game' : 'games'}</strong>
            <span>
              {dataSource === 'club' ? (club.activeClub?.name || 'Club') : dataSource === 'example' ? 'Example' : dataSource === 'public' ? 'Public data' : 'My data'} · {selectedYear === 'All' ? 'All years' : selectedYear} · {selectedTeam === 'All' ? 'All teams' : selectedTeam} · {shotType === 'all' ? 'All shots' : shotTypeLabel}
            </span>
          </span>
          <span className="pdg-m-filterbar-badge">Filters{activeFilterCount ? ` · ${activeFilterCount}` : ''}</span>
        </button>

        {renderEmptyStates()}

        {hasResults && (
          <>
            <section className="pdg-m-stats">
              <StatCard label="Score" value={formatInt(stats.score)} sub={`${signed(stats.score - stats.xScore)} vs xScore`} subTone={toneFor(stats.score - stats.xScore)} />
              <StatCard label="Shots" value={formatInt(stats.shots)} sub={`${stats.players} players`} />
              <StatCard label="Goals" value={formatInt(stats.goals)} sub={`${signed(stats.xgDiff)} vs xG`} subTone={toneFor(stats.xgDiff)} />
              <StatCard label="Accuracy" value={`${stats.accuracy.toFixed(0)}%`} sub={`${formatInt(stats.scored)} scores`} />
            </section>

            <div className="pdg-m-controls">
              <Segmented options={[[false, 'Totals'], [true, 'Per game']]} value={perGame} onChange={setPerGame} className="is-grow" />
              <label className="pdg-m-sort">
                <span className="pdg-visually-hidden">Sort by</span>
                <select value={sortKey} onChange={e => { const k = e.target.value; setSortKey(k); setSortDir(k === 'player' ? 'asc' : 'desc'); }}>
                  {PHONE_SORTS.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
              </label>
              <button
                type="button"
                className="pdg-m-icon"
                aria-label={sortDir === 'desc' ? 'Sorted high to low, tap to reverse' : 'Sorted low to high, tap to reverse'}
                onClick={() => setSortDir(d => (d === 'desc' ? 'asc' : 'desc'))}
              >
                <Icon d={sortDir === 'desc' ? 'M12 5v14M6 13l6 6 6-6' : 'M12 19V5M6 11l6-6 6 6'} size={18} />
              </button>
              <button
                type="button"
                className={`pdg-m-icon ${showSearch || search ? 'is-on' : ''}`}
                aria-label={showSearch || search ? 'Hide search' : 'Search players'}
                aria-expanded={showSearch || !!search}
                onClick={() => { if (showSearch || search) { setShowSearch(false); setSearch(''); } else { setShowSearch(true); } }}
              >
                <Icon d="m20 20-3.5-3.5" size={20}><circle cx="11" cy="11" r="7" /></Icon>
              </button>
            </div>

            {(showSearch || search) && (
              <input
                className="pdg-m-search"
                type="search"
                aria-label="Search players"
                placeholder={`Search ${formattedLeaderboard.length} players…`}
                value={search}
                autoFocus
                onChange={e => setSearch(e.target.value)}
              />
            )}

            <section className="pdg-m-list" aria-label="Leaderboard">
              {localMode && (
                <button type="button" className={`pdg-star-filter is-phone ${starredOnly ? 'is-on' : ''}`} aria-pressed={starredOnly} onClick={() => setStarredOnly(v => !v)}>
                  ★ Starred only{stars.length ? ` (${stars.length})` : ''}
                </button>
              )}
              {phoneRows.slice(0, visibleCount).map((p, i) => {
                const starred = localMode && stars.includes(starKey(p.team, p.player));
                const firstOther = localMode && !starredOnly && stars.length > 0 && !starred && (i === 0 || stars.includes(starKey(phoneRows[i - 1].team, phoneRows[i - 1].player)));
                return (
                  <React.Fragment key={`${p.team}__${p.player}`}>
                    {localMode && !starredOnly && stars.length > 0 && i === 0 && starred && <span className="pdg-m-section is-star">★ Starred · shown first</span>}
                    {firstOther && <span className="pdg-m-section">Everyone</span>}
                    <PhonePlayerCard
                      p={p}
                      rank={rows.indexOf(p) + 1}
                      perGame={perGame}
                      starred={starred}
                      onStar={localMode ? () => toggleStar(p) : null}
                      onOpen={() => setOpenPlayerKey(`${p.team}__${p.player}`)}
                    />
                  </React.Fragment>
                );
              })}
              {rows.length === 0 && <div className="pdg-table-empty">{starredOnly ? 'You haven\'t starred anyone yet. Tap ☆ on a player.' : `No players match “${search}”`}</div>}
              {rows.length > visibleCount && (
                <button type="button" className="pdg-m-more" onClick={() => setVisibleCount(c => c + 30)}>
                  Show more ({rows.length - visibleCount} left)
                </button>
              )}
            </section>
          </>
        )}

        {showFilters && (
          <PhoneFiltersSheet
            onClose={() => setShowFilters(false)}
            dataSource={dataSource}
            onDataSource={handleDataSource}
            canUseOwn={sourceOptions.length > 1}
            sourceOptions={sourceOptions}
            datasetStructure={datasetStructure}
            selectedDatasetName={selectedDatasetName}
            setSelectedDatasetName={setSelectedDatasetName}
            games={gamesInDataset}
            selectedGameIds={selectedGameIds}
            onToggleGame={handleToggleGame}
            onSelectAll={handleSelectAll}
            onDeselectAll={handleDeselectAll}
            availableYears={availableYears}
            selectedYear={selectedYear}
            setSelectedYear={setSelectedYear}
            availableTeams={availableTeams}
            selectedTeam={selectedTeam}
            setSelectedTeam={setSelectedTeam}
            shotType={shotType}
            setShotType={setShotType}
            onReset={handleResetFilters}
            resultCount={formattedLeaderboard.length}
            loading={dataLoading}
          />
        )}

        {openPlayer && (
          <PhonePlayerDetail
            p={openPlayer}
            rank={openIndex + 1}
            perGame={perGame}
            setPerGame={setPerGame}
            onClose={() => setOpenPlayerKey(null)}
            userId={activeUserId}
            gameIds={selectedGameIds}
            trendFilters={{ year: selectedYear, shotType, datasetName: selectedDatasetName }}
          />
        )}

        {modals}
      </div>
    );
  }

  /* ---------------------------- LAPTOP ---------------------------- */
  return (
    <div className="pdg-page">
      <header className="pdg-header">
        <div><h1>Player Analytics</h1><p>GAA Performance Dashboard</p></div>
        <div className="pdg-header-buttons">
          <button className="pdg-admin-btn" onClick={() => setShowCalibration(true)}>
            <Icon d={PULSE} />
            Model Accuracy
          </button>
          {isAdmin && (
            <button className="pdg-admin-btn is-icon" aria-label="Admin settings" onClick={() => setShowAdmin(true)}>
              <Icon d={GEAR}><circle cx="12" cy="12" r="3" /></Icon>
            </button>
          )}
        </div>
      </header>

      {exampleNote}
      <section className="pdg-filterbar" aria-label="Filters">
        {sourceOptions.length > 1 && (
          <Segmented options={sourceOptions} value={dataSource} onChange={handleDataSource} />
        )}

        <label className="pdg-field pdg-field-dataset">
          <span className="pdg-field-label">Dataset</span>
          <select value={selectedDatasetName} onChange={e => setSelectedDatasetName(e.target.value)}>
            <option value="">Select a dataset…</option>
            {datasetStructure.map(ds => <option key={ds.datasetName} value={ds.datasetName}>{ds.datasetName} ({ds.games.length} games)</option>)}
          </select>
        </label>

        {selectedDatasetName && gamesInDataset.length > 0 && (
          <GamesDropdown
            games={gamesInDataset}
            selectedGameIds={selectedGameIds}
            onToggleGame={handleToggleGame}
            onSelectAll={handleSelectAll}
            onDeselectAll={handleDeselectAll}
          />
        )}

        <label className="pdg-field">
          <span className="pdg-field-label">Year</span>
          <select value={selectedYear} onChange={e => setSelectedYear(e.target.value)}>
            <option value="All">All years</option>
            {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>

        <label className="pdg-field">
          <span className="pdg-field-label">Team</span>
          <select value={selectedTeam} onChange={e => setSelectedTeam(e.target.value)}>
            <option value="All">All teams</option>
            {availableTeams.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>

        <div className="pdg-field">
          <span className="pdg-field-label">Shot type</span>
          <Segmented options={SHOT_TYPES} value={shotType} onChange={setShotType} className="is-small" />
        </div>

        <div className="pdg-filterbar-spacer" />
        <button type="button" className="pdg-btn-text" onClick={handleResetFilters}>Reset filters</button>
      </section>

      {renderEmptyStates()}

      {hasResults && (
        <>
          <section className="pdg-stats-row">
            {statCards.map(c => <StatCard key={c.label} {...c} />)}
          </section>

          <MainLeaderboard
            rows={rows}
            totalPlayers={formattedLeaderboard.length}
            userId={activeUserId}
            gameIds={selectedGameIds}
            trendFilters={{ year: selectedYear, shotType, datasetName: selectedDatasetName }}
            perGame={perGame}
            setPerGame={setPerGame}
            columnsMode={columnsMode}
            setColumnsMode={setColumnsMode}
            search={search}
            setSearch={setSearch}
            sortKey={sortKey}
            sortDir={sortDir}
            onSort={handleSort}
            stars={stars}
            onStar={localMode ? toggleStar : null}
            starredOnly={starredOnly}
            setStarredOnly={setStarredOnly}
          />
        </>
      )}

      {modals}
    </div>
  );
}
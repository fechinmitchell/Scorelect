// src/SavedGames.js
// Saved games, laptop and phone.
// - datasets on the left (chips on the phone), games grouped by month with search and sort
// - Open = load onto the pitch, Analyse = open in GAA Analysis (whole dataset or one game)
// - shared datasets can only be analysed or downloaded
// - deleting a whole dataset needs the dataset name typed in
// - rename a game, or join games (e.g. two halves) into one with the ends lined up
import React, { useEffect, useMemo, useState, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAuth } from 'firebase/auth';
import Swal from 'sweetalert2';
import Modal from 'react-modal';
import PropTypes from 'prop-types';
import { GameContext } from './GameContext';
import { SavedGamesContext } from './components/SavedGamesContext';
import { SportsDataHubContext } from './components/SportsDataHubContext';
import { useCalibrationModel } from './components/Model2026';
import { useClub, useAnalysisData } from './components/ClubContext';
import { normaliseGames, statsFor, groupStats, scoreLine, madeOf, fixtureName, toPitchCoords, parseGameName } from './components/gaaData';
import { renameGame, joinGames, alignParts, orderParts, suggestJoinedName, stripHalf } from './components/gameTools';
import { classifyGame, gameKeyOf, isOurTeam } from './components/scouting';
import useIsPhone from './components/useIsPhone';
import PublishDataset from './PublishDataset';
import UpdateDataset from './UpdateDataset';
import './SavedGames.css';

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:5001';
const LAST_DATASET_KEY = 'gaaDashboard.lastDataset';
const SWAL = { background: '#1a1a2e', color: '#ffffff', confirmButtonColor: '#8b5cf6' };
const SORTS = [
  { key: 'newest', label: 'Newest first' },
  { key: 'oldest', label: 'Oldest first' },
  { key: 'name', label: 'Name (A–Z)' },
];

/* ============================== helpers ============================== */
async function parseJSONNoNaN(response) {
  const rawText = await response.text();
  const safeText = rawText
    .replace(/\bNaN\b/g, 'null')
    .replace(/\bInfinity\b/g, '999999999')
    .replace(/\b-Infinity\b/g, '-999999999');
  return JSON.parse(safeText);
}

const toast = (title, icon = 'success') =>
  Swal.fire({ toast: true, position: 'top', timer: 2600, showConfirmButton: false, icon, title, ...SWAL });

const gameIdOf = (g) => g.gameId || g.gameName;
const analysisTypeOf = (g) => g.analysisType || (g.youtubeUrl ? 'video' : 'pitch');

function dateOf(g) {
  if (!g.matchDate) return null;
  const d = new Date(g.matchDate);
  return Number.isNaN(d.getTime()) ? null : d;
}
const fmtDay = (d) => (d ? d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' }) : '—');
const fmtFull = (d) => (d ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'No date');
const monthOf = (d) => (d ? d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }).toUpperCase() : 'NO DATE');

function isSharedDataset(name, info, uid) {
  if (/^shared\b/i.test(name)) return true;
  if (info && (info.isShared || info.shared)) return true;
  const owner = info && (info.ownerId || info.ownerUid || info.sharedBy);
  return !!(owner && uid && owner !== uid);
}

function dateRange(games) {
  const ds = games.map(dateOf).filter(Boolean).sort((a, b) => a - b);
  if (!ds.length) return '';
  const f = (d) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const y = ds[ds.length - 1].getFullYear();
  return ds.length === 1 ? fmtFull(ds[0]) : `${f(ds[0])} – ${f(ds[ds.length - 1])} ${y}`;
}

/* ============================== join preview pitch ============================== */
const TEAM_COLOURS = ['#a78bfa', '#fbbf24', '#38bdf8', '#f472b6'];
function MiniPitch({ shots, teams, video = false }) {
  const W = video ? 100 : 145;
  const H = video ? 100 : 88;
  const colour = (team) => {
    const i = teams.findIndex((t) => t.name === (team || 'Unknown'));
    return i >= 0 && i < TEAM_COLOURS.length ? TEAM_COLOURS[i] : '#8b8b99';
  };
  return (
    <svg className="sg-mini-pitch" viewBox={`-2 -2 ${W + 4} ${H + 4}`} role="img" aria-label="Where the joined shots will show">
      <rect x="0" y="0" width={W} height={H} rx="2" className="sg-mp-grass" />
      <line x1={W / 2} y1="0" x2={W / 2} y2={H} className="sg-mp-line" />
      {!video && [13, 20, 45, 100, 125, 132].map((x) => <line key={x} x1={x} y1="0" x2={x} y2={H} className="sg-mp-line is-faint" />)}
      {!video && <path d={`M 20 ${H / 2 - 40} A 40 40 0 0 1 20 ${H / 2 + 40}`} className="sg-mp-arc" />}
      {!video && <path d={`M 125 ${H / 2 - 40} A 40 40 0 0 0 125 ${H / 2 + 40}`} className="sg-mp-arc" />}
      {shots.map((s, i) => {
        const x = Number(s.x);
        const y = Number(s.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
        // pitch games save y with 0 at the bottom
        const sy = video ? y : H - y;
        return <circle key={i} cx={x} cy={sy} r={video ? 1.4 : 1.6} fill={colour(s.team)} className={s.half > 1 ? 'is-second' : ''} />;
      })}
    </svg>
  );
}
MiniPitch.propTypes = {
  shots: PropTypes.arrayOf(PropTypes.object).isRequired,
  teams: PropTypes.arrayOf(PropTypes.object).isRequired,
  video: PropTypes.bool,
};

/* ============================== icons ============================== */
const IconSearch = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
);
const IconRefresh = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></svg>
);
const IconChart = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
);

/* ============================== page ============================== */
const SavedGames = ({ userType, onLoadGame, selectedSport }) => {
  const saved = useContext(SavedGamesContext) || {};
  const { fetchError, fetchSavedGames, clearGameCache } = saved;
  // Coaches and players see their club's games, read-only
  const club = useClub();
  const viewer = club.isViewer;
  const { scouting } = club;
  // Owner/analysts in a club: which of your datasets the club can see
  const clubShared = club.activeClub && !viewer ? (club.activeClub.sharedDatasets || []) : null;
  const clubName = club.activeClub?.name || 'your club';
  const openClubData = () => navigate('/club', { state: { tab: 'data' } });
  const scoutingOn = scouting.ourNames.length > 0;
  const typeOf = (g) => classifyGame(g, scouting);
  const [typeFilter, setTypeFilter] = useState('all'); // all | ours | scouting
  const clubData = useAnalysisData();
  const datasets = useMemo(() => (viewer ? clubData.datasets : saved.datasets) || {}, [viewer, clubData.datasets, saved.datasets]);
  const loading = viewer ? clubData.loading : saved.loading;
  // Club games already carry their shots
  const fetchFullGameData = useMemo(() => (viewer
    ? async (id) => Object.values(datasets).flatMap((d) => d.games || []).find((g) => g.gameId === id) || {}
    : saved.fetchFullGameData), [viewer, datasets, saved.fetchFullGameData]);
  const { fetchPublishedDatasets } = useContext(SportsDataHubContext) || {};
  const { setLoadedCoords } = useContext(GameContext);
  const { calibrationModel } = useCalibrationModel();
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const auth = getAuth();
  const uid = auth.currentUser?.uid;
  const isGAA = String(selectedSport || '').toUpperCase() === 'GAA';

  const [selectedName, setSelectedName] = useState(() => {
    try { return localStorage.getItem(LAST_DATASET_KEY) || ''; } catch { return ''; }
  });
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [loadingGame, setLoadingGame] = useState(null);

  const [gameMenu, setGameMenu] = useState(null); // game the options sheet is open for
  const [showMove, setShowMove] = useState(false);

  const [datasetMenuOpen, setDatasetMenuOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [isPublishModalOpen, setIsPublishModalOpen] = useState(false);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [renameOpen, setRenameOpen] = useState(false);
  const [renameText, setRenameText] = useState('');
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinIds, setJoinIds] = useState([]);   // ids of the games picked, in order
  const [joinName, setJoinName] = useState('');
  const [joinNameTouched, setJoinNameTouched] = useState(false);
  const [joinRemove, setJoinRemove] = useState(true);
  const [joinPreview, setJoinPreview] = useState({ status: 'idle' });
  const [working, setWorking] = useState(false);

  /* ----- datasets for this sport ----- */
  const sportDatasets = useMemo(() => {
    const list = [];
    Object.entries(datasets || {}).forEach(([name, info]) => {
      const games = (info?.games || []).filter((g) => g.sport === selectedSport);
      if (!games.length) return;
      const latest = games.map(dateOf).filter(Boolean).sort((a, b) => b - a)[0] || null;
      list.push({
        name,
        games,
        isPublished: !!info.isPublished,
        shared: viewer || isSharedDataset(name, info, uid),
        latest,
        shots: games.reduce((n, g) => n + (Number(g.gameDataCount) || 0), 0),
      });
    });
    // Your own datasets first (latest activity first), then shared ones
    return list.sort((a, b) => (a.shared - b.shared) || ((b.latest || 0) - (a.latest || 0)) || a.name.localeCompare(b.name));
  }, [datasets, selectedSport, uid, viewer]);

  const current = sportDatasets.find((d) => d.name === selectedName) || sportDatasets[0] || null;
  const ownDatasets = sportDatasets.filter((d) => !d.shared);
  const totalGames = sportDatasets.reduce((n, d) => n + d.games.length, 0);

  useEffect(() => {
    if (current && current.name !== selectedName) setSelectedName(current.name);
  }, [current, selectedName]);

  /* ----- games of the selected dataset: search, sort, group by month ----- */
  const groups = useMemo(() => {
    if (!current) return [];
    const q = search.trim().toLowerCase();
    const rows = current.games
      .filter((g) => typeFilter === 'all' || !scoutingOn || classifyGame(g, scouting) === typeFilter)
      .map((g) => ({ g, d: dateOf(g), fixture: fixtureName(g.gameName) }))
      .filter(({ g, d, fixture }) => !q
        || String(g.gameName || '').toLowerCase().includes(q)
        || fixture.toLowerCase().includes(q)
        || fmtFull(d).toLowerCase().includes(q));
    rows.sort((a, b) => {
      if (sort === 'name') return a.fixture.localeCompare(b.fixture);
      const av = a.d ? a.d.getTime() : 0;
      const bv = b.d ? b.d.getTime() : 0;
      return sort === 'oldest' ? av - bv : bv - av;
    });
    if (sort === 'name') return [{ month: '', rows }];
    const out = [];
    rows.forEach((r) => {
      const m = monthOf(r.d);
      if (!out.length || out[out.length - 1].month !== m) out.push({ month: m, rows: [] });
      out[out.length - 1].rows.push(r);
    });
    return out;
  }, [current, search, sort, typeFilter, scoutingOn, scouting]);

  /* ----- score summary in the game sheet ----- */
  const [sheetGame, setSheetGame] = useState({ status: 'idle', game: null });
  useEffect(() => {
    if (!gameMenu || !isGAA || analysisTypeOf(gameMenu) === 'video') {
      setSheetGame({ status: 'idle', game: null });
      return undefined;
    }
    let cancelled = false;
    setSheetGame({ status: 'loading', game: null });
    Promise.resolve(fetchFullGameData(gameIdOf(gameMenu)))
      .then((full) => { if (!cancelled) setSheetGame({ status: 'ready', game: { ...gameMenu, ...full } }); })
      .catch(() => { if (!cancelled) setSheetGame({ status: 'error', game: null }); });
    return () => { cancelled = true; };
  }, [gameMenu, isGAA, fetchFullGameData]);

  const gameSummary = useMemo(() => {
    if (sheetGame.status !== 'ready') return { status: sheetGame.status, teams: [] };
    const shots = normaliseGames([sheetGame.game], calibrationModel);
    const teams = [...groupStats(shots, (s) => s.team).entries()]
      .map(([name, list]) => ({ name, stats: statsFor(list) }))
      .sort((x, y) => y.stats.totalShots - x.stats.totalShots)
      .slice(0, 2);
    return { status: 'ready', teams };
  }, [sheetGame, calibrationModel]);

  /* ============================== actions ============================== */
  const analyse = (datasetName, game) => {
    try { localStorage.setItem(LAST_DATASET_KEY, datasetName); } catch { /* ignore */ }
    navigate('/analysis/gaa-dashboard', {
      state: { dataset: datasetName, ...(game ? { filters: { game: gameIdOf(game) } } : {}) },
    });
  };

  const handleLoadGame = async (game) => {
    const gameId = gameIdOf(game);
    setLoadingGame(gameId);
    setGameMenu(null);
    try {
      Swal.fire({ title: 'Loading game…', allowOutsideClick: false, ...SWAL, didOpen: () => Swal.showLoading() });
      const fullGameData = await fetchFullGameData(gameId);
      Swal.close();

      const normalizedData = Array.isArray(fullGameData.gameData)
        ? fullGameData.gameData
        : Object.values(fullGameData.gameData || {});

      if (normalizedData.length === 0 && !fullGameData.youtubeUrl) {
        Swal.fire({ title: 'Nothing to load', text: 'This game has no tagged shots.', icon: 'error', ...SWAL });
        return;
      }

      const analysisType = analysisTypeOf(fullGameData);

      if (analysisType === 'video') {
        // Video games still open in the video tool
        const tags = normalizedData.map((tag) => {
          let x = 50;
          let y = 50;
          if (tag.position && typeof tag.position === 'object' && tag.position.x !== undefined && tag.position.y !== undefined) {
            x = tag.position.x; y = tag.position.y;
          } else if (tag.x !== undefined && tag.y !== undefined) {
            x = tag.x; y = tag.y;
          }
          return {
            ...tag,
            position: { x, y },
            x,
            y,
            playerName: tag.playerName || tag.player || '',
            playerNumber: tag.playerNumber || '',
            timestamp: tag.timestamp || 0,
            category: tag.category || '',
            action: tag.action || '',
            team: tag.team || 'home',
            outcome: tag.outcome || '',
            notes: tag.notes || '',
            pressure: tag.pressure || '0',
            foot: tag.foot || 'Right',
            minute: tag.minute || '',
          };
        });
        navigate('/tagging/manual', {
          state: {
            youtubeUrl: fullGameData.youtubeUrl,
            tags,
            teamsData: fullGameData.teamsData,
            datasetName: fullGameData.datasetName || fullGameData.gameName,
            sport: fullGameData.sport,
          },
        });
      } else if (fullGameData.sport === 'GAA') {
        const processedData = toPitchCoords(normalizedData);
        setLoadedCoords(processedData);
        navigate('/pitch');
      } else {
        const processedData = normalizedData.map((item) => ({
          ...item,
          playerName: item.playerName || item.player || '',
          playerNumber: item.playerNumber || '',
          position: item.position || { x: 50, y: 50 },
          x: item.x || item.position?.x || 50,
          y: item.y || item.position?.y || 50,
          pressure: item.pressure || '0',
          foot: item.foot || 'Right',
          outcome: item.outcome || '',
        }));
        onLoadGame(fullGameData.sport, processedData);
      }
      toast(`Loaded ${fixtureName(fullGameData.gameName) || 'game'}`);
    } catch (error) {
      console.error('Error loading game data:', error);
      Swal.close();
      Swal.fire({ title: 'Error', text: error.message || 'Failed to load game data.', icon: 'error', ...SWAL });
    } finally {
      setLoadingGame(null);
    }
  };

  const authedFetch = async (path, method, body) => {
    const user = auth.currentUser;
    if (!user) throw new Error('Please sign in again.');
    const token = await user.getIdToken();
    return fetch(`${API_URL}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ uid: user.uid, ...body }),
    });
  };

  const handleDeleteGame = async (game) => {
    const gameId = gameIdOf(game);
    const res = await Swal.fire({
      title: 'Delete this game?',
      text: `"${fixtureName(game.gameName)}" (${fmtFull(dateOf(game))}) will be deleted for good.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Delete game',
      cancelButtonText: 'Cancel',
      ...SWAL,
      confirmButtonColor: '#ff5a5a',
    });
    if (!res.isConfirmed) return;
    try {
      const response = await authedFetch('/delete-game', 'DELETE', { gameId });
      const text = await response.text();
      let data = {};
      try { data = JSON.parse(text); } catch { throw new Error(text || 'Unknown error occurred.'); }
      if (!response.ok) throw new Error(data.error || 'Failed to delete the game.');
      clearGameCache(gameId);
      setGameMenu(null);
      toast('Game deleted');
      fetchSavedGames();
    } catch (error) {
      console.error('Error deleting game:', error);
      Swal.fire({ title: 'Error', text: error.message || 'Failed to delete the game.', icon: 'error', ...SWAL });
    }
  };

  const moveGameToDataset = async (game, targetDatasetName) => {
    try {
      const response = await authedFetch('/move-game', 'POST', {
        gameId: gameIdOf(game),
        sourceDataset: current.name,
        targetDataset: targetDatasetName,
      });
      const data = await parseJSONNoNaN(response);
      if (!response.ok) throw new Error(data.error || 'Failed to move the game.');
      clearGameCache(gameIdOf(game));
      setGameMenu(null);
      setShowMove(false);
      toast(`Moved to ${targetDatasetName}`);
      fetchSavedGames();
    } catch (error) {
      console.error('Error moving game:', error);
      Swal.fire({ title: 'Error', text: error.message || 'Failed to move the game.', icon: 'error', ...SWAL });
    }
  };

  /* ----- ours / scouting ----- */
  const setGameType = async (game, type) => {
    const key = gameKeyOf(game);
    const auto = classifyGame(game, { ...scouting, gameTypes: {} });
    const gameTypes = { ...scouting.gameTypes };
    if (type === auto) delete gameTypes[key]; else gameTypes[key] = type;
    try {
      await club.saveScouting({ gameTypes });
      toast(type === 'scouting' ? 'Marked as scouting' : 'Marked as one of yours');
    } catch (error) {
      Swal.fire({ title: 'Couldn’t save', text: error.message || 'Please try again.', icon: 'error', ...SWAL });
    }
  };
  const otherTeamOf = (game) => {
    const teams = parseGameName(game.gameName).teams || [];
    return teams.find((t) => !isOurTeam(t, scouting)) || teams[0] || '';
  };
  const openOpposition = (game) => {
    setGameMenu(null);
    navigate('/opposition', { state: { team: otherTeamOf(game), gameName: game.gameName } });
  };

  /* ----- rename ----- */
  const startRename = () => { setRenameText(gameMenu?.gameName || ''); setRenameOpen(true); setShowMove(false); };
  const handleRename = async () => {
    if (!gameMenu || working) return;
    const name = renameText.trim();
    if (!name || name === gameMenu.gameName) { setRenameOpen(false); return; }
    setWorking(true);
    try {
      await renameGame(uid, gameMenu, name);
      clearGameCache();
      setRenameOpen(false);
      setGameMenu(null);
      toast(`Renamed to ${name}`);
      fetchSavedGames();
    } catch (error) {
      console.error('Error renaming game:', error);
      Swal.fire({ title: 'Couldn’t rename', text: error.message || 'Failed to rename the game.', icon: 'error', ...SWAL });
    } finally {
      setWorking(false);
    }
  };

  /* ----- join ----- */
  const startJoin = (game) => {
    setGameMenu(null);
    setJoinIds(game ? [gameIdOf(game)] : []);
    setJoinName('');
    setJoinNameTouched(false);
    setJoinRemove(true);
    setJoinOpen(true);
  };
  const toggleJoin = (id) => setJoinIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const joinGamesPicked = useMemo(() => {
    if (!current) return [];
    const picked = joinIds.map((id) => current.games.find((g) => gameIdOf(g) === id)).filter(Boolean);
    return orderParts(picked);
  }, [joinIds, current]);
  const [joinOrderFlipped, setJoinOrderFlipped] = useState(false);
  const joinOrdered = useMemo(
    () => (joinOrderFlipped ? [...joinGamesPicked].reverse() : joinGamesPicked),
    [joinGamesPicked, joinOrderFlipped],
  );
  useEffect(() => { setJoinOrderFlipped(false); }, [joinIds]);

  // suggest a name from the picked games until the user types their own
  useEffect(() => {
    if (!joinOpen || joinNameTouched) return;
    setJoinName(joinGamesPicked.length ? suggestJoinedName(joinGamesPicked.map((g) => g.gameName)) : '');
  }, [joinOpen, joinNameTouched, joinGamesPicked]);

  // games in this dataset, the likely other half first
  const joinCandidates = useMemo(() => {
    if (!current || !joinOpen) return [];
    const anchor = joinGamesPicked[0];
    const base = anchor ? stripHalf(anchor.gameName).toLowerCase() : '';
    const day = anchor && dateOf(anchor) ? dateOf(anchor).toDateString() : '';
    return current.games
      .map((g) => {
        const sameBase = !!base && stripHalf(g.gameName).toLowerCase() === base;
        const sameDay = !!day && !!dateOf(g) && dateOf(g).toDateString() === day;
        return { g, likely: anchor && gameIdOf(g) !== gameIdOf(anchor) && (sameBase || sameDay) };
      })
      .sort((a, b) => (b.likely - a.likely) || ((dateOf(b.g) || 0) - (dateOf(a.g) || 0)));
  }, [current, joinOpen, joinGamesPicked]);

  // load the picked games and line them up for the preview
  useEffect(() => {
    if (!joinOpen || joinOrdered.length < 2) { setJoinPreview({ status: 'idle' }); return undefined; }
    let cancelled = false;
    setJoinPreview({ status: 'loading' });
    Promise.all(joinOrdered.map((g) => Promise.resolve(fetchFullGameData(gameIdOf(g))).then((full) => ({ ...g, ...full, gameName: g.gameName }))))
      .then((parts) => {
        if (cancelled) return;
        const types = new Set(parts.map((p) => analysisTypeOf(p)));
        if (types.size > 1) { setJoinPreview({ status: 'error', message: 'A video game and a pitch game can’t be joined.' }); return; }
        setJoinPreview({ status: 'ready', video: types.has('video'), ...alignParts(parts) });
      })
      .catch((e) => { if (!cancelled) setJoinPreview({ status: 'error', message: e.message || 'Couldn’t load the games.' }); });
    return () => { cancelled = true; };
  }, [joinOpen, joinOrdered, fetchFullGameData]);

  const handleJoin = async () => {
    if (working || joinOrdered.length < 2 || !joinName.trim()) return;
    setWorking(true);
    try {
      const res = await joinGames(uid, joinOrdered, { name: joinName, datasetName: current?.name, removeOriginals: joinRemove });
      clearGameCache();
      setJoinOpen(false);
      toast(`Joined into ${res.name} (${res.shots} shots)`);
      fetchSavedGames();
    } catch (error) {
      console.error('Error joining games:', error);
      Swal.fire({ title: 'Couldn’t join the games', text: error.message || 'Failed to join the games.', icon: 'error', ...SWAL });
    } finally {
      setWorking(false);
    }
  };

  const handleDownloadDataset = async (datasetName) => {
    try {
      Swal.fire({ title: 'Preparing download…', allowOutsideClick: false, ...SWAL, didOpen: () => Swal.showLoading() });
      const response = await authedFetch('/download-dataset', 'POST', { datasetName });
      if (!response.ok) {
        const errorData = await parseJSONNoNaN(response);
        throw new Error(errorData.error || 'Failed to download dataset.');
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${datasetName}_games.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      Swal.close();
      toast('Download started');
    } catch (error) {
      console.error('Error downloading dataset:', error);
      Swal.fire({ title: 'Error', text: error.message || 'Failed to download dataset.', icon: 'error', ...SWAL });
    }
  };

  const handleDeleteDataset = async () => {
    if (!current || deleteText.trim() !== current.name) return;
    try {
      const response = await authedFetch('/delete-dataset', 'POST', { datasetName: current.name });
      const data = await parseJSONNoNaN(response);
      if (!response.ok) throw new Error(data.error || 'Failed to delete the dataset.');
      clearGameCache();
      setDeleteOpen(false);
      setDatasetMenuOpen(false);
      setDeleteText('');
      toast(`${current.name} deleted`);
      fetchSavedGames();
      if (fetchPublishedDatasets) fetchPublishedDatasets();
    } catch (error) {
      console.error('Error deleting dataset:', error);
      Swal.fire({ title: 'Error', text: error.message || 'Failed to delete the dataset.', icon: 'error', ...SWAL });
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    if (viewer) { club.reloadClubData(); setRefreshing(false); toast('Club games updated'); return; }
    try {
      clearGameCache();
      await Promise.resolve(fetchSavedGames());
      if (fetchPublishedDatasets) await Promise.resolve(fetchPublishedDatasets());
      toast('Saved games updated');
    } catch (error) {
      console.error('Error refreshing:', error);
      Swal.fire({ title: 'Error', text: 'Failed to refresh data.', icon: 'error', ...SWAL });
    } finally {
      setRefreshing(false);
    }
  };

  const onPublished = () => {
    setIsPublishModalOpen(false);
    toast('Dataset published');
    fetchSavedGames();
    if (fetchPublishedDatasets) fetchPublishedDatasets();
  };
  const onUpdated = () => {
    setIsUpdateModalOpen(false);
    toast('Published dataset updated');
    fetchSavedGames();
    if (fetchPublishedDatasets) fetchPublishedDatasets();
  };

  const openGameMenu = (game) => { setShowMove(false); setRenameOpen(false); setGameMenu(game); };
  const openDatasetMenu = () => { setDeleteOpen(false); setDeleteText(''); setDatasetMenuOpen(true); };

  /* ============================== states ============================== */
  const pageClass = `sg-page ${isPhone ? 'is-phone' : ''}`;
  const title = <h1 className="sg-title">{viewer ? 'Club games' : 'Saved Games'}</h1>;

  if (loading) {
    return (
      <div className={pageClass}>
        <header className="sg-header">{title}</header>
        <section className="sg-card sg-empty" aria-busy="true"><div className="sg-spinner" /><p>Loading your saved games…</p></section>
      </div>
    );
  }
  if (fetchError) {
    return (
      <div className={pageClass}>
        <header className="sg-header">{title}</header>
        <section className="sg-card sg-empty" role="alert">
          <h2>Couldn't load your saved games</h2>
          <p>{fetchError}</p>
          <button type="button" className="sg-btn sg-btn-primary" onClick={handleRefresh}>Try again</button>
        </section>
      </div>
    );
  }
  if (userType === '') {
    return (
      <div className={pageClass}>
        <header className="sg-header">{title}</header>
        <section className="sg-card sg-empty"><h2>Saved games are a paid feature</h2><p>Upgrade to save matches and come back to them later.</p>
          <button type="button" className="sg-btn sg-btn-primary" onClick={() => navigate('/upgrade')}>See plans</button></section>
      </div>
    );
  }
  if (!sportDatasets.length) {
    return (
      <div className={pageClass}>
        <header className="sg-header">{title}</header>
        <section className="sg-card sg-empty">
          <h2>{viewer ? `${club.activeClub?.name || 'Your club'} hasn't shared any games yet` : `No saved ${selectedSport} games yet`}</h2>
          <p>Tag a match on the pitch and save it. It will show up here.</p>
          <button type="button" className="sg-btn sg-btn-primary" onClick={() => navigate('/pitch')}>Tag a match</button>
        </section>
      </div>
    );
  }

  /* ============================== pieces ============================== */
  const shotsText = (g) => (g.gameDataCount ? `${g.gameDataCount} shots` : 'shots not counted');
  const datasetMeta = (d) => [
    `${d.games.length} game${d.games.length === 1 ? '' : 's'}`,
    dateRange(d.games),
    d.shots ? `${d.shots.toLocaleString()} shots tagged` : '',
    viewer ? (club.activeClub?.name || '') : d.shared ? 'Shared with you' : (d.isPublished ? 'Published' : ''),
  ].filter(Boolean).join(' · ');

  const searchBox = (
    <label className="sg-search">
      <IconSearch />
      <span className="sg-visually-hidden">Search games</span>
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={isPhone ? 'Search games' : 'Search games, teams or dates'}
      />
    </label>
  );

  const noMatches = groups.every((g) => !g.rows.length);

  const typeCounts = current ? current.games.reduce((n, g) => { n[typeOf(g)] += 1; return n; }, { ours: 0, scouting: 0 }) : { ours: 0, scouting: 0 };
  const typeChips = scoutingOn && typeCounts.scouting > 0 && (
    <div className="sg-type-chips" role="group" aria-label="Show games">
      {[['all', 'All', current?.games.length || 0], ['ours', 'Ours', typeCounts.ours], ['scouting', 'Scouting', typeCounts.scouting]].map(([k, l, n]) => (
        <button key={k} type="button" className={`sg-type-chip ${typeFilter === k ? 'is-on' : ''}`} aria-pressed={typeFilter === k} onClick={() => setTypeFilter(k)}>
          {l}<span>{n}</span>
        </button>
      ))}
    </div>
  );
  const typeBadge = (g) => (scoutingOn && typeCounts.scouting > 0
    ? (typeOf(g) === 'scouting' ? <span className="sg-tag is-scout">Scouting</span> : <span className="sg-tag is-ours">Ours</span>)
    : null);

  const laptop = (
    <>
      <header className="sg-header">
        {title}
        <span className="sg-muted">{selectedSport} · {sportDatasets.length} dataset{sportDatasets.length === 1 ? '' : 's'} · {totalGames} games</span>
        <div className="sg-spacer" />
        {searchBox}
        <button type="button" className="sg-icon-btn" onClick={handleRefresh} disabled={refreshing} aria-label="Refresh"><IconRefresh /></button>
      </header>

      <div className="sg-layout">
        <nav className="sg-datasets" aria-label="Datasets">
          <span className="sg-kicker">DATASETS</span>
          {sportDatasets.map((d) => (
            <button
              key={d.name}
              type="button"
              className={`sg-dataset ${current?.name === d.name ? 'is-on' : ''}`}
              onClick={() => { setSelectedName(d.name); setSearch(''); }}
            >
              <span className="sg-dataset-top">
                <strong>{d.name}</strong>
                {d.shared && !viewer && <span className="sg-badge">Shared</span>}
                {clubShared && clubShared.includes(d.name) && <span className="sg-badge is-club">Club</span>}
              </span>
              <span className="sg-muted">{d.games.length} game{d.games.length === 1 ? '' : 's'}{d.latest ? ` · last ${fmtFull(d.latest)}` : ''}</span>
            </button>
          ))}
          <p className="sg-note">Games are added to a dataset when you save a match on the pitch.</p>
          {clubShared && <button type="button" className="sg-link-btn sg-club-link" onClick={openClubData}>Choose what {clubName} sees</button>}
        </nav>

        {current && (
          <section className="sg-card sg-panel" aria-label={current.name}>
            <div className="sg-panel-head">
              <div className="sg-panel-title">
                <h2>{current.name}</h2>
                <span className="sg-muted">{datasetMeta(current)}</span>
              </div>
              <div className="sg-spacer" />
              {isGAA && <button type="button" className="sg-btn sg-btn-primary" onClick={() => analyse(current.name)}><IconChart />Analyse dataset</button>}
              {!viewer && <button type="button" className="sg-btn" onClick={() => handleDownloadDataset(current.name)}>Download</button>}
              {!current.shared && (current.isPublished
                ? <button type="button" className="sg-btn" onClick={() => setIsUpdateModalOpen(true)}>Update published</button>
                : <button type="button" className="sg-btn" onClick={() => setIsPublishModalOpen(true)}>Publish</button>)}
              {!current.shared && <button type="button" className="sg-icon-btn" onClick={openDatasetMenu} aria-label="More dataset options">⋯</button>}
            </div>

            <div className="sg-toolbar">
              <label className="sg-sort">Sort
                <select value={sort} onChange={(e) => setSort(e.target.value)}>
                  {SORTS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              </label>
              {typeChips}
              {!viewer && !current.shared && current.games.length > 1 && (
                <button type="button" className="sg-btn sg-btn-sm sg-btn-outline" onClick={() => startJoin(null)}>Join games</button>
              )}
              <span className="sg-spacer" />
              <span className="sg-muted">{viewer ? 'Analyse = open in GAA Analysis' : `Open = load onto the pitch${isGAA ? ' · Analyse = open in GAA Analysis' : ''}`}</span>
            </div>

            <div className="sg-table" role="table" aria-label="Games">
              <div className="sg-row sg-row-head" role="row">
                <span role="columnheader">Date</span><span role="columnheader">Match</span><span role="columnheader">Shots</span><span role="columnheader" />
              </div>
              {noMatches && <p className="sg-empty-row">No games match “{search}”.</p>}
              {groups.map((grp) => (
                <React.Fragment key={grp.month || 'all'}>
                  {grp.month && grp.rows.length > 0 && <div className="sg-month">{grp.month}</div>}
                  {grp.rows.map(({ g, d, fixture }) => {
                    const id = gameIdOf(g);
                    const busy = loadingGame === id;
                    return (
                      <div key={id} className="sg-row" role="row">
                        <span className="sg-date">{fmtDay(d)}</span>
                        <span className="sg-match">
                          <strong>{fixture}{analysisTypeOf(g) === 'video' && <span className="sg-type">Video</span>}{typeBadge(g)}</strong>
                          {fixture !== g.gameName && <span className="sg-raw">{g.gameName}</span>}
                        </span>
                        <span>{g.gameDataCount || '—'}</span>
                        <span className="sg-actions">
                          {!viewer && <button type="button" className="sg-btn sg-btn-sm sg-btn-outline" onClick={() => handleLoadGame(g)} disabled={busy}>{busy ? 'Loading…' : 'Open'}</button>}
                          {isGAA && analysisTypeOf(g) !== 'video' && (
                            <button type="button" className="sg-btn sg-btn-sm sg-btn-soft" onClick={() => analyse(current.name, g)}>Analyse</button>
                          )}
                          {!viewer && <button type="button" className="sg-icon-btn sg-icon-sm" onClick={() => openGameMenu(g)} aria-label={`More options for ${fixture}`}>⋯</button>}
                        </span>
                      </div>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );

  const phone = (
    <>
      <header className="sg-header">
        {title}
        <div className="sg-spacer" />
        <button type="button" className="sg-icon-btn" onClick={handleRefresh} disabled={refreshing} aria-label="Refresh"><IconRefresh /></button>
      </header>

      <div className="sg-chips" role="tablist" aria-label="Datasets">
        {sportDatasets.map((d) => (
          <button
            key={d.name}
            type="button"
            role="tab"
            aria-selected={current?.name === d.name}
            className={`sg-chip ${current?.name === d.name ? 'is-on' : ''}`}
            onClick={() => { setSelectedName(d.name); setSearch(''); }}
          >
            {d.name} <span>{d.games.length}</span>
          </button>
        ))}
      </div>

      {current && (
        <section className="sg-card sg-ds-card">
          <div className="sg-ds-top">
            <div className="sg-panel-title">
              <strong>{current.name}</strong>
              <span className="sg-muted">{datasetMeta(current)}</span>
            </div>
            {!viewer && <button type="button" className="sg-icon-btn" onClick={openDatasetMenu} aria-label="Dataset options">⋯</button>}
          </div>
          {clubShared && (
            <button type="button" className={`sg-club-row ${clubShared.includes(current.name) ? 'is-on' : ''}`} onClick={openClubData}>
              <span>{clubShared.includes(current.name) ? `Shared with ${clubName}` : 'Only you can see this'}</span>
              <span className="sg-club-change">Change</span>
            </button>
          )}
          {isGAA && <button type="button" className="sg-btn sg-btn-primary sg-btn-block" onClick={() => analyse(current.name)}><IconChart />Analyse this dataset</button>}
        </section>
      )}

      <div className="sg-phone-tools">
        {searchBox}
        <select className="sg-phone-sort" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort games">
          {SORTS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </div>

      {typeChips}
      {noMatches && <p className="sg-empty-row">No games match “{search}”.</p>}
      {groups.map((grp) => (
        <React.Fragment key={grp.month || 'all'}>
          {grp.month && grp.rows.length > 0 && <div className="sg-month">{grp.month}</div>}
          {grp.rows.map(({ g, d, fixture }) => {
            const id = gameIdOf(g);
            const busy = loadingGame === id;
            return (
              <div key={id} className={`sg-game-card ${analysisTypeOf(g) === 'video' ? 'is-video' : ''}`}>
                <div className="sg-game-text">
                  <strong>{fixture}</strong>
                  <span className="sg-muted sg-meta">{typeBadge(g)}{fmtDay(d)} · {shotsText(g)}</span>
                </div>
                {viewer ? (
                  isGAA && <button type="button" className="sg-btn sg-btn-sm sg-btn-soft" onClick={() => analyse(current.name, g)}>Analyse</button>
                ) : (
                  <>
                    <button type="button" className="sg-btn sg-btn-sm sg-btn-outline" onClick={() => handleLoadGame(g)} disabled={busy}>{busy ? '…' : 'Open'}</button>
                    <button type="button" className="sg-icon-btn sg-icon-sm" onClick={() => openGameMenu(g)} aria-label={`More options for ${fixture}`}>⋯</button>
                  </>
                )}
              </div>
            );
          })}
        </React.Fragment>
      ))}
    </>
  );

  const sheetClass = isPhone ? 'sg-modal is-sheet' : 'sg-modal';
  const overlayClass = isPhone ? 'sg-overlay is-sheet' : 'sg-overlay';
  const moveTargets = ownDatasets.filter((d) => d.name !== current?.name);

  return (
    <div className={pageClass}>
      {isPhone ? phone : laptop}

      {/* Game options */}
      <Modal isOpen={!!gameMenu} onRequestClose={() => setGameMenu(null)} className={sheetClass} overlayClassName={overlayClass} contentLabel="Game options">
        {gameMenu && (
          <>
            <div className="sg-sheet-head">
              <div>
                <h2>{fixtureName(gameMenu.gameName)}</h2>
                <span className="sg-muted">{fmtFull(dateOf(gameMenu))} · {shotsText(gameMenu)} · {current?.name}</span>
              </div>
              <button type="button" className="sg-link-btn" onClick={() => setGameMenu(null)}>Close</button>
            </div>

            {gameSummary.status === 'loading' && <div className="sg-summary is-loading"><span /><span /><span /><span /></div>}
            {gameSummary.status === 'ready' && gameSummary.teams.length > 0 && (
              <div className="sg-summary">
                {gameSummary.teams.map((t) => (
                  <div key={t.name}><strong>{scoreLine(t.stats)}</strong><span>{t.name}</span></div>
                ))}
                <div><strong>{Math.round(gameSummary.teams[0].stats.accuracy)}%</strong><span>Accuracy</span></div>
                <div><strong>{madeOf(gameSummary.teams[0].stats.twoMade, gameSummary.teams[0].stats.twoAtt)}</strong><span>2-pointers</span></div>
              </div>
            )}

            {scoutingOn && (
              <div className="sg-gametype">
                <span className="sg-kicker">THIS GAME IS</span>
                <div className="sg-gametype-btns" role="radiogroup" aria-label="Game type">
                  <button type="button" role="radio" aria-checked={typeOf(gameMenu) === 'ours'} className={typeOf(gameMenu) === 'ours' ? 'is-ours' : ''} disabled={!club.canEdit} onClick={() => setGameType(gameMenu, 'ours')}>
                    One of ours<small>counts in your season</small>
                  </button>
                  <button type="button" role="radio" aria-checked={typeOf(gameMenu) === 'scouting'} className={typeOf(gameMenu) === 'scouting' ? 'is-scout' : ''} disabled={!club.canEdit} onClick={() => setGameType(gameMenu, 'scouting')}>
                    Scouting<small>feeds Opposition</small>
                  </button>
                </div>
                {club.canEdit && <span className="sg-note">Set from the team names. Change it if it’s wrong.</span>}
              </div>
            )}

            <div className="sg-options">
              {scoutingOn && club.canSeeScouting && otherTeamOf(gameMenu) && (
                <button type="button" className="sg-option" onClick={() => openOpposition(gameMenu)}>
                  <i className="is-blue">◎</i><span><strong>See {otherTeamOf(gameMenu)} in Opposition</strong><small>Their shots, scorers and frees</small></span>
                </button>
              )}
              <button type="button" className="sg-option" onClick={() => handleLoadGame(gameMenu)}>
                <i className="is-purple">▶</i><span><strong>Open on the pitch</strong><small>Keep tagging or edit shots</small></span>
              </button>
              {isGAA && analysisTypeOf(gameMenu) !== 'video' && (
                <button type="button" className="sg-option" onClick={() => analyse(current.name, gameMenu)}>
                  <i className="is-green">↗</i><span><strong>Analyse this game</strong><small>Opens GAA Analysis filtered to this game</small></span>
                </button>
              )}
              {!current?.shared && (
                <button type="button" className="sg-option" onClick={() => (renameOpen ? setRenameOpen(false) : startRename())}>
                  <i className="is-amber">✎</i><span><strong>Rename</strong><small>{gameMenu.gameName}</small></span>
                </button>
              )}
              {renameOpen && (
                <form className="sg-rename" onSubmit={(e) => { e.preventDefault(); handleRename(); }}>
                  <input
                    type="text"
                    value={renameText}
                    onChange={(e) => setRenameText(e.target.value)}
                    aria-label="New name"
                    autoFocus
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button type="button" className="sg-btn" onClick={() => setRenameOpen(false)}>Cancel</button>
                  <button type="submit" className="sg-btn sg-btn-primary" disabled={working || !renameText.trim() || renameText.trim() === gameMenu.gameName}>
                    {working ? 'Saving…' : 'Save'}
                  </button>
                </form>
              )}
              {!current?.shared && current?.games.length > 1 && (
                <button type="button" className="sg-option" onClick={() => startJoin(gameMenu)}>
                  <i className="is-green">⊕</i><span><strong>Join with another game</strong><small>e.g. put the 1st and 2nd half together</small></span>
                </button>
              )}
              {!current?.shared && (
                <button type="button" className="sg-option" onClick={() => setShowMove((v) => !v)} disabled={!moveTargets.length}>
                  <i className="is-blue">⇄</i><span><strong>Move to another dataset</strong><small>{moveTargets.length ? moveTargets.map((d) => d.name).join(', ') : 'You have no other datasets'}</small></span>
                </button>
              )}
              {showMove && (
                <div className="sg-move-list">
                  {moveTargets.map((d) => (
                    <button key={d.name} type="button" className="sg-btn sg-btn-outline" onClick={() => moveGameToDataset(gameMenu, d.name)}>Move to {d.name}</button>
                  ))}
                </div>
              )}
              {!current?.shared && (
                <button type="button" className="sg-option is-danger" onClick={() => handleDeleteGame(gameMenu)}>
                  <i className="is-red">✕</i><span><strong>Delete game</strong><small>Asks you to confirm first</small></span>
                </button>
              )}
            </div>
          </>
        )}
      </Modal>

      {/* Dataset options + safe delete */}
      <Modal isOpen={datasetMenuOpen && !!current} onRequestClose={() => setDatasetMenuOpen(false)} className={sheetClass} overlayClassName={overlayClass} contentLabel="Dataset options">
        {current && (
          <>
            <div className="sg-sheet-head">
              <div>
                <h2>{current.name}</h2>
                <span className="sg-muted">{current.games.length} game{current.games.length === 1 ? '' : 's'}{current.shared ? ' · Shared with you' : current.isPublished ? ' · Published' : ''}</span>
              </div>
              <button type="button" className="sg-link-btn" onClick={() => setDatasetMenuOpen(false)}>Close</button>
            </div>
            <div className="sg-options">
              {isGAA && (
                <button type="button" className="sg-option" onClick={() => { setDatasetMenuOpen(false); analyse(current.name); }}>
                  <i className="is-green">↗</i><span><strong>Analyse dataset</strong></span>
                </button>
              )}
              <button type="button" className="sg-option" onClick={() => { setDatasetMenuOpen(false); handleDownloadDataset(current.name); }}>
                <i className="is-purple">↓</i><span><strong>Download (JSON)</strong></span>
              </button>
              {!current.shared && (
                <button
                  type="button"
                  className="sg-option"
                  onClick={() => { setDatasetMenuOpen(false); if (current.isPublished) setIsUpdateModalOpen(true); else setIsPublishModalOpen(true); }}
                >
                  <i className="is-amber">↻</i><span><strong>{current.isPublished ? 'Update published version' : 'Publish dataset'}</strong></span>
                </button>
              )}
              {!current.shared && current.games.length > 1 && (
                <button type="button" className="sg-option" onClick={() => { setDatasetMenuOpen(false); startJoin(null); }}>
                  <i className="is-green">⊕</i><span><strong>Join games</strong><small>Put halves of the same match together</small></span>
                </button>
              )}
              {!current.shared && !deleteOpen && (
                <button type="button" className="sg-option is-danger" onClick={() => setDeleteOpen(true)}>
                  <i className="is-red">✕</i><span><strong>Delete dataset</strong><small>Deletes all {current.games.length} games</small></span>
                </button>
              )}
            </div>

            {deleteOpen && !current.shared && (
              <div className="sg-danger-box">
                <strong>Delete the whole dataset?</strong>
                <p>All {current.games.length} games in {current.name} will be deleted for good. Type <b>{current.name}</b> to confirm.</p>
                <input
                  type="text"
                  value={deleteText}
                  onChange={(e) => setDeleteText(e.target.value)}
                  aria-label="Type the dataset name to confirm"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                />
                <div className="sg-danger-actions">
                  <button type="button" className="sg-btn" onClick={() => { setDeleteOpen(false); setDeleteText(''); }}>Cancel</button>
                  <button type="button" className="sg-btn sg-btn-danger" onClick={handleDeleteDataset} disabled={deleteText.trim() !== current.name}>
                    Delete {current.games.length} games
                  </button>
                </div>
              </div>
            )}
            {current.shared && <p className="sg-note">This dataset was shared with you, so you can analyse or download it but not change or delete it.</p>}
          </>
        )}
      </Modal>

      {/* Join games */}
      <Modal isOpen={joinOpen && !!current} onRequestClose={() => !working && setJoinOpen(false)} className={`${sheetClass} sg-join`} overlayClassName={overlayClass} contentLabel="Join games">
        {current && (
          <>
            <div className="sg-sheet-head">
              <div>
                <h2>Join games</h2>
                <span className="sg-muted">Pick the parts of one match, e.g. the 1st and 2nd half. They become one game in {current.name}.</span>
              </div>
              <button type="button" className="sg-link-btn" onClick={() => setJoinOpen(false)} disabled={working}>Close</button>
            </div>

            <div className="sg-join-body">
              <div className="sg-join-pick">
                <span className="sg-kicker">GAMES IN {current.name.toUpperCase()}</span>
                <div className="sg-join-list">
                  {joinCandidates.map(({ g, likely }) => {
                    const id = gameIdOf(g);
                    const on = joinIds.includes(id);
                    const pos = joinOrdered.findIndex((x) => gameIdOf(x) === id);
                    return (
                      <label key={id} className={`sg-join-row ${on ? 'is-on' : ''}`}>
                        <input type="checkbox" checked={on} onChange={() => toggleJoin(id)} />
                        <span className="sg-join-text">
                          <strong>{g.gameName}</strong>
                          <small>{fmtFull(dateOf(g))} · {shotsText(g)}</small>
                        </span>
                        {on && joinOrdered.length > 1 && <span className="sg-join-pos">Part {pos + 1}</span>}
                        {!on && likely && <span className="sg-badge is-green">Other half?</span>}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="sg-join-result">
                <span className="sg-kicker">JOINED GAME</span>
                <label className="sg-join-name">Name
                  <input
                    type="text"
                    value={joinName}
                    onChange={(e) => { setJoinName(e.target.value); setJoinNameTouched(true); }}
                    placeholder="e.g. Bective_v_OMahonys_Championship"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </label>

                {joinOrdered.length < 2 && <p className="sg-note">Pick at least two games.</p>}
                {joinOrdered.length >= 2 && (
                  <div className="sg-join-order">
                    {joinOrdered.map((g, i) => (
                      <span key={gameIdOf(g)}><b>{i + 1}</b>{g.gameName}</span>
                    ))}
                    {joinOrdered.length === 2 && (
                      <button type="button" className="sg-link-btn" onClick={() => setJoinOrderFlipped((v) => !v)}>Swap order</button>
                    )}
                  </div>
                )}

                {joinPreview.status === 'loading' && <div className="sg-mini-pitch is-loading" />}
                {joinPreview.status === 'error' && <p className="sg-join-error">{joinPreview.message}</p>}
                {joinPreview.status === 'ready' && (
                  <>
                    <MiniPitch shots={joinPreview.shots} teams={joinPreview.teams} video={joinPreview.video} />
                    <div className="sg-join-legend">
                      {joinPreview.teams.slice(0, 4).map((t, i) => (
                        <span key={t.name}><i style={{ background: TEAM_COLOURS[i] }} />{t.name} · {t.n} shots · shooting {t.end === 'right' ? 'right' : 'left'}</span>
                      ))}
                    </div>
                    <ul className="sg-join-notes">
                      {joinPreview.notes.map((n) => (
                        <li key={n.part}>
                          Part {n.part}: {n.turned.length
                            ? <>turned {n.turned.join(' and ')} around so each team shoots at the same end as part 1.</>
                            : <>no change needed, teams already shoot at the same ends.</>}
                        </li>
                      ))}
                      <li>{joinPreview.shots.length} shots in total. Each shot keeps which half it came from.</li>
                    </ul>
                  </>
                )}

                <label className="sg-join-check">
                  <input type="checkbox" checked={joinRemove} onChange={(e) => setJoinRemove(e.target.checked)} />
                  <span>Delete the separate games once joined<small>Leave this on so the shots aren’t counted twice in your analysis.</small></span>
                </label>
                {current.isPublished && <p className="sg-note">This dataset is published. Use “Update published” afterwards so others see the joined game.</p>}

                <div className="sg-danger-actions">
                  <button type="button" className="sg-btn" onClick={() => setJoinOpen(false)} disabled={working}>Cancel</button>
                  <button
                    type="button"
                    className="sg-btn sg-btn-primary"
                    onClick={handleJoin}
                    disabled={working || joinOrdered.length < 2 || !joinName.trim() || joinPreview.status !== 'ready'}
                  >
                    {working ? 'Joining…' : `Join ${joinOrdered.length || ''} games`}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </Modal>

      {isPublishModalOpen && current && (
        <PublishDataset
          isOpen={isPublishModalOpen}
          onClose={() => setIsPublishModalOpen(false)}
          datasetName={current.name}
          onPublishSuccess={onPublished}
          apiUrl={API_URL}
          userType={userType}
        />
      )}
      {isUpdateModalOpen && current && (
        <UpdateDataset
          isOpen={isUpdateModalOpen}
          onClose={() => setIsUpdateModalOpen(false)}
          datasetName={current.name}
          onUpdateSuccess={onUpdated}
          apiUrl={API_URL}
          userType={userType}
        />
      )}
    </div>
  );
};

SavedGames.propTypes = {
  userType: PropTypes.string.isRequired,
  onLoadGame: PropTypes.func.isRequired,
  selectedSport: PropTypes.string.isRequired,
};

export default SavedGames;
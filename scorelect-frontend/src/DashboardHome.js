// src/DashboardHome.js
// Home: the first page after sign-in.
// - one big "Tag a new match" button
// - Last match: both scores, accuracy, 2-pointers, score vs expected, top scorer, mini shot map
// - Season so far (dataset you last analysed): W/D/L, average score, accuracy, 2-pointers,
//   score vs expected for the last 10 games, top scorers, recent games
// The last match shows first; the season loads in the background and is kept for the session.
import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { getAuth } from 'firebase/auth';
import Swal from 'sweetalert2';
import { useAnalysisData, useClub, starKey } from './components/ClubContext';
import { classifyGame, isOurTeam } from './components/scouting';
import { GameContext } from './GameContext';
import { useCalibrationModel } from './components/Model2026';
import {
  HALF, PITCH_H, normaliseGames, statsFor, groupStats, scoreLine, madeWithPct,
  loadOneGame, loadDatasetGames, fixtureName, toPitchCoords,
} from './components/gaaData';
import useIsPhone from './components/useIsPhone';
import Welcome from './components/ClubCode';
import { trialDaysLeft } from './components/clubs';
import './DashboardHome.css';

const LAST_DATASET_KEY = 'gaaDashboard.lastDataset';
const MY_TEAM_KEY = 'home.myTeam';
const SWAL = { background: '#1a1a2e', color: '#ffffff', confirmButtonColor: '#8b5cf6' };
const KIND_COLORS = { point: '#3fd06a', goal: '#ffe14d', miss: '#ff5a5a', blocked: '#ff9fd0' };
const KIND_ORDER = { miss: 0, blocked: 1, point: 2, goal: 3 };

/* ============================== helpers ============================== */
const signed = (n) => `${n >= 0 ? '+' : ''}${(Number(n) || 0).toFixed(1)}`;
const pct = (n) => `${Math.round(Number(n) || 0)}%`;
const gameIdOf = (g, i = 0) => g.gameId || g.gameName || `game-${i + 1}`;

function dateOf(g) {
  if (!g || !g.matchDate) return null;
  const d = new Date(g.matchDate);
  return Number.isNaN(d.getTime()) ? null : d;
}
const fmtDay = (d) => (d ? d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' }) : '—');
const byDateDesc = (a, b) => (dateOf(b)?.getTime() || 0) - (dateOf(a)?.getTime() || 0);

function readStore(storage, key) {
  try { return JSON.parse(storage.getItem(key) || 'null'); } catch { return null; }
}
function writeStore(storage, key, value) {
  try { storage.setItem(key, JSON.stringify(value)); } catch { /* full or private mode */ }
}

// Weighted accuracy over a list of per-game lines
const accuracyOf = (lines) => {
  const shots = lines.reduce((n, l) => n + l.shots, 0);
  return shots ? lines.reduce((n, l) => n + l.accuracy * l.shots, 0) / shots : 0;
};

// Everything the season card needs, small enough to keep in sessionStorage
function seasonSummary(games, calibrationModel, scouting) {
  const shots = normaliseGames(games, calibrationModel);
  const byTeam = groupStats(shots, (s) => s.team);
  // Your team: one of your team names if set, else the team with the most shots
  const myTeam = [...byTeam.entries()]
    .sort((a, b) => (isOurTeam(b[0], scouting) - isOurTeam(a[0], scouting)) || (b[1].length - a[1].length))[0]?.[0] || '';
  const myShots = byTeam.get(myTeam) || [];
  const totals = statsFor(myShots);

  const lines = games.map((g, i) => {
    const id = gameIdOf(g, i);
    const teams = groupStats(shots.filter((s) => s.gameId === id), (s) => s.team);
    const mine = statsFor(teams.get(myTeam) || []);
    const oppEntry = [...teams.entries()].filter(([t]) => t !== myTeam).sort((a, b) => b[1].length - a[1].length)[0];
    const opp = oppEntry ? statsFor(oppEntry[1]) : null;
    let result = null;
    if (mine.totalShots && opp) result = mine.score > opp.score ? 'W' : mine.score < opp.score ? 'L' : 'D';
    return {
      gameId: id,
      gameName: g.gameName || id,
      matchDate: g.matchDate || null,
      opponent: oppEntry ? oppEntry[0] : '',
      mine: { line: scoreLine(mine), score: mine.score, xScore: mine.xScore },
      opp: opp ? { line: scoreLine(opp), score: opp.score } : null,
      shots: mine.totalShots,
      accuracy: mine.accuracy,
      result,
    };
  }).filter((l) => l.shots > 0).sort(byDateDesc);

  const played = lines.length || 1;
  const players = [...groupStats(myShots, (s) => s.playerName).entries()]
    .map(([name, list]) => {
      const st = statsFor(list);
      return { name, line: scoreLine(st), score: st.score, accuracy: st.accuracy, diff: st.diff };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  // Every player (any team), for starred players: season line and their latest match
  const gameDate = {};
  games.forEach((g, i) => { gameDate[gameIdOf(g, i)] = dateOf(g)?.getTime() || 0; });
  const allPlayers = {};
  groupStats(shots, (s) => starKey(s.team, s.playerName)).forEach((list, key) => {
    const st = statsFor(list);
    const byGame = groupStats(list, (s) => s.gameId);
    const lastId = [...byGame.keys()].sort((a, b) => (gameDate[b] || 0) - (gameDate[a] || 0))[0];
    const lastSt = lastId ? statsFor(byGame.get(lastId)) : null;
    allPlayers[key] = {
      name: list[0].playerName, team: list[0].team, line: scoreLine(st), score: st.score, diff: st.diff,
      last: lastSt ? scoreLine(lastSt) : '—', lastShots: lastSt ? lastSt.totalShots : 0,
    };
  });

  return {
    myTeam,
    games: lines.length,
    wins: lines.filter((l) => l.result === 'W').length,
    draws: lines.filter((l) => l.result === 'D').length,
    losses: lines.filter((l) => l.result === 'L').length,
    avgGoals: Math.round(totals.goals / played),
    avgPoints: Math.round(totals.points / played),
    avgScore: totals.score / played,
    accuracy: totals.accuracy,
    last5Accuracy: accuracyOf(lines.slice(0, 5)),
    twoMade: totals.twoMade,
    twoAtt: totals.twoAtt,
    diff: totals.diff,
    trend: lines.slice(0, 10).reverse().map((l) => ({ score: l.mine.score, x: l.mine.xScore })),
    recent: lines.slice(0, 5),
    players,
    allPlayers,
  };
}

/* ============================== small pieces ============================== */
function ShotMap({ shots, vertical, width, height }) {
  const depth = 46; // phone strip shows up to 46m out
  const ordered = [...shots].filter((s) => !s._noPos).sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
  return (
    <svg
      className="hm-pitch"
      viewBox={vertical ? `0 0 ${PITCH_H} ${depth}` : `0 0 ${HALF} ${PITCH_H}`}
      width={width}
      height={height}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="Shot map"
    >
      <g transform={vertical ? `matrix(0 1 -1 0 ${PITCH_H} 0)` : undefined}>
        <rect width={HALF} height={PITCH_H} fill="#16572a" />
        <g fill="none" stroke="#ffffff" strokeOpacity="0.8" strokeWidth="0.35">
          <rect x="0.2" y="0.2" width={HALF - 0.4} height={PITCH_H - 0.4} />
          <path d="M13 0V88M20 0V88M45 0V88M65 0V88M20 31A13 13 0 0 1 20 57M20 9.36A40 40 0 0 1 20 78.64" />
          <rect x="0.2" y="34.5" width="12.8" height="19" />
        </g>
        <path d="M0.5 40.75V47.25" stroke="#ffffff" strokeWidth="1" />
        {ordered.map((s) => (
          <circle key={s._id} cx={s.fx} cy={s.fy} r="1.5" fill={KIND_COLORS[s.kind]} stroke={s.ev.isPlaced ? '#ffffff' : 'none'} strokeWidth="0.4" />
        ))}
      </g>
    </svg>
  );
}

function TrendChart({ points }) {
  if (points.length < 2) return <p className="hm-muted hm-small">Score per game shows once you have two games.</p>;
  const all = points.flatMap((p) => [p.score, p.x]);
  const lo = Math.min(...all) - 2;
  const hi = Math.max(...all) + 2;
  const xy = (v, i) => `${((i * 300) / (points.length - 1)).toFixed(1)},${(88 - ((v - lo) / (hi - lo || 1)) * 84).toFixed(1)}`;
  return (
    <svg className="hm-trend" viewBox="0 0 300 92" preserveAspectRatio="none" role="img" aria-label="Score per game against expected score">
      <polyline points={points.map((p, i) => xy(p.x, i)).join(' ')} fill="none" stroke="#8a8a98" strokeWidth="1.6" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
      <polyline points={points.map((p, i) => xy(p.score, i)).join(' ')} fill="none" stroke="#a78bfa" strokeWidth="2.4" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const DiffPill = ({ value }) => <span className={`hm-pill ${value >= 0 ? 'is-up' : 'is-down'}`}>{signed(value)}</span>;
const Skeleton = ({ h = 60 }) => <div className="hm-skeleton" style={{ height: h }} />;

/* ============================== page ============================== */
const DashboardHome = ({ selectedSport }) => {
  // Your club's games when you're in a club, otherwise your own saved games
  // (or the example team, Kerry 2025, if you have neither)
  const { datasets = {}, fetchFullGameData, loading, sourceKey, isExample = false } = useAnalysisData();
  const club = useClub();
  const { scouting } = club;
  const viewer = club.isViewer;                 // coaches and players only view
  // Everyone should have a club. Players and coaches can only look until they join one;
  // analysts can join or set one up. Tagging needs a club with a live plan or trial.
  const waitingForClub = club.hasNoClub && !!club.accountType;
  const lookingWithoutClub = waitingForClub && club.accountType !== 'analyst';
  const onlyLooking = viewer || lookingWithoutClub;
  const canTag = club.canTag;
  const planEnded = !!club.activeClub && !viewer && !canTag;
  // The owner gets a reminder in the last week of the free trial
  const daysLeft = club.role === 'owner' ? trialDaysLeft(club.activeClub) : null;
  const trialEnding = daysLeft !== null && daysLeft <= 7;
  const [joinOpen, setJoinOpen] = useState(false);
  // First steps (who are you, your club code), shown above the example
  const showWelcome = isExample && club.profileReady
    && (joinOpen || !club.accountType || (waitingForClub && !club.joinSkipped));
  const { setLoadedCoords } = useContext(GameContext);
  const { calibrationModel } = useCalibrationModel();
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const isGAA = String(selectedSport || 'GAA').toUpperCase() === 'GAA';

  /* ----- datasets with GAA pitch games ----- */
  const gaaDatasets = useMemo(() => Object.entries(datasets || {})
    .map(([name, info]) => ({
      name,
      info,
      // only your own games count for the season; scouting games are on the Opposition page
      games: (info?.games || []).filter((g) => g.sport === 'GAA' && (g.analysisType || 'pitch') !== 'video'
        && classifyGame(g, scouting) === 'ours'),
    }))
    .filter((d) => d.games.length)
    .sort((a, b) => b.games.length - a.games.length), [datasets, scouting]);

  const [seasonName, setSeasonName] = useState(() => {
    try { return localStorage.getItem(LAST_DATASET_KEY) || ''; } catch { return ''; }
  });
  const season = gaaDatasets.find((d) => d.name === seasonName) || gaaDatasets[0] || null;
  const latestGame = useMemo(() => (season ? [...season.games].sort(byDateDesc)[0] : null), [season]);

  /* ----- last match (one game, shows first) ----- */
  const [lastGame, setLastGame] = useState({ status: 'idle', game: null });
  useEffect(() => {
    if (!isGAA || !season || !latestGame) return undefined;
    let cancelled = false;
    setLastGame({ status: 'loading', game: null });
    loadOneGame(latestGame, season.info, fetchFullGameData)
      .then((full) => { if (!cancelled) setLastGame({ status: 'ready', game: { ...latestGame, ...full } }); })
      .catch((e) => { console.warn('[Home] last match', e); if (!cancelled) setLastGame({ status: 'error', game: null }); });
    return () => { cancelled = true; };
  }, [isGAA, season, latestGame, fetchFullGameData]);

  /* ----- season (whole dataset, in the background, kept for the session) ----- */
  const seasonKey = season ? `home.season.${sourceKey}.${season.name}.${season.games.length}.${scouting.ourNames.join('|')}` : '';
  const [seasonGames, setSeasonGames] = useState(null);
  const [cachedSummary, setCachedSummary] = useState(null);
  const [seasonStatus, setSeasonStatus] = useState('idle');
  useEffect(() => {
    if (!isGAA || !season) return undefined;
    const cached = readStore(sessionStorage, seasonKey);
    setSeasonGames(null);
    setCachedSummary(cached);
    if (cached) { setSeasonStatus('ready'); return undefined; }
    let cancelled = false;
    setSeasonStatus('loading');
    loadDatasetGames({ ...season.info, games: season.games }, fetchFullGameData, () => cancelled)
      .then(({ games }) => {
        if (cancelled) return;
        if (!games.length) { setSeasonStatus('error'); return; }
        setSeasonGames(games);
        setSeasonStatus('ready');
      })
      .catch((e) => { console.warn('[Home] season', e); if (!cancelled) setSeasonStatus('error'); });
    return () => { cancelled = true; };
  }, [isGAA, season, seasonKey, fetchFullGameData]);

  const summary = useMemo(
    () => {
      if (!season) return null; // e.g. just joined or switched club, new games still loading
      return seasonGames ? seasonSummary(seasonGames, calibrationModel, scouting) : cachedSummary;
    },
    [season, seasonGames, calibrationModel, cachedSummary, scouting]
  );

  // Keep it for the session (only once the scoring model has loaded)
  useEffect(() => {
    if (!seasonGames || !summary || !calibrationModel) return;
    writeStore(sessionStorage, seasonKey, summary);
    if (summary.myTeam && !isExample) writeStore(localStorage, MY_TEAM_KEY, summary.myTeam);
  }, [seasonGames, summary, calibrationModel, seasonKey, isExample]);

  const myTeam = summary?.myTeam || readStore(localStorage, MY_TEAM_KEY) || '';

  /* ----- last match numbers ----- */
  const last = useMemo(() => {
    if (lastGame.status !== 'ready' || !lastGame.game) return null;
    const shots = normaliseGames([lastGame.game], calibrationModel);
    const teams = [...groupStats(shots, (s) => s.team).entries()]
      .map(([name, list]) => ({ name, list, stats: statsFor(list) }))
      .sort((a, b) => (b.name === myTeam) - (a.name === myTeam) || b.list.length - a.list.length)
      .slice(0, 2);
    if (!teams.length) return null;
    const mine = teams[0];
    const top = [...groupStats(mine.list, (s) => s.playerName).entries()]
      .map(([name, list]) => ({ name, stats: statsFor(list) }))
      .sort((a, b) => b.stats.score - a.stats.score)[0];
    return { teams, mine, top, shots: mine.list };
  }, [lastGame, calibrationModel, myTeam]);

  /* ----- actions ----- */
  const analyse = (game) => {
    if (!season) { navigate('/analysis/gaa-dashboard'); return; }
    if (!isExample) { try { localStorage.setItem(LAST_DATASET_KEY, season.name); } catch { /* ignore */ } }
    navigate('/analysis/gaa-dashboard', {
      state: { dataset: season.name, ...(game ? { filters: { game: game.gameId || gameIdOf(game) } } : {}) },
    });
  };

  const openOnPitch = async (game) => {
    try {
      Swal.fire({ title: 'Loading game…', allowOutsideClick: false, ...SWAL, didOpen: () => Swal.showLoading() });
      const full = lastGame.game && gameIdOf(lastGame.game) === gameIdOf(game)
        ? lastGame.game
        : await loadOneGame(game, season?.info, fetchFullGameData);
      Swal.close();
      setLoadedCoords(toPitchCoords(full.gameData));
      navigate('/pitch', { state: { gameLoaded: true } });
    } catch (e) {
      console.error(e);
      Swal.fire({ title: 'Error', text: 'Failed to load this game. Please try again.', icon: 'error', ...SWAL });
    }
  };

  const tagNew = () => navigate(isGAA ? '/pitch' : '/soccer-pitch');
  const today = new Date().toLocaleDateString(undefined, isPhone
    ? { weekday: 'short', day: 'numeric', month: 'short' }
    : { weekday: 'long', day: 'numeric', month: 'long' });
  const pageClass = `hm-page ${isPhone ? 'is-phone' : ''}`;

  const header = (
    <header className="hm-header">
      <div className="hm-hello">
        <h1 className="hm-brand">Scorelect</h1>
        <span className="hm-muted">{today}</span>
      </div>
      {!isPhone && (
        <>
          <div className="hm-spacer" />
          {isGAA && <button type="button" className={canTag ? 'hm-btn' : 'hm-btn hm-btn-hero'} onClick={() => analyse(null)}>{onlyLooking ? 'Open GAA Analysis' : 'Analyse a dataset'}</button>}
          {canTag && <button type="button" className="hm-btn hm-btn-hero" onClick={tagNew}><span aria-hidden="true">+</span>Tag a new match</button>}
        </>
      )}
    </header>
  );

  const phoneActions = isPhone && (
    <>
      {canTag && <button type="button" className="hm-btn hm-btn-hero hm-btn-block" onClick={tagNew}><span aria-hidden="true">+</span>Tag a new match</button>}
      <div className="hm-two">
        {isGAA && <button type="button" className="hm-btn" onClick={() => analyse(null)}>Analyse</button>}
        {onlyLooking
          ? <button type="button" className="hm-btn" onClick={() => navigate('/player-data-gaa')}>Player Data</button>
          : <button type="button" className="hm-btn" onClick={() => navigate('/saved-games')}>Saved games</button>}
      </div>
    </>
  );

  /* ----- not signed in ----- */
  if (club.authReady && !club.user && !getAuth().currentUser) return <Navigate to="/signin" replace />;

  const joinButton = waitingForClub && !showWelcome && <button type="button" className="jc-btn is-primary" onClick={() => setJoinOpen(true)}>{lookingWithoutClub ? 'Enter club code' : 'Join or set up a club'}</button>;

  const trialBanner = trialEnding && (
    <div className="jc-banner" role="status">
      <span><strong>Your free trial ends {daysLeft === 0 ? 'today' : daysLeft === 1 ? 'tomorrow' : `in ${daysLeft} days`}.</strong> Pay for the year to keep tagging matches. Your saved matches stay either way.</span>
      <button type="button" className="jc-btn is-primary" onClick={() => navigate('/club', { state: { tab: 'plan' } })}>Plan and billing</button>
    </div>
  );

  /* ----- first-time / other sports ----- */
  if (!isGAA || (!loading && !gaaDatasets.length)) {
    return (
      <div className={pageClass}>
        {header}
        {trialBanner}
        {phoneActions}
        {viewer ? (
          <section className="hm-card hm-start">
            <h2>No matches yet</h2>
            <p className="hm-muted">{club.activeClub?.name} hasn't saved any matches yet. They'll show here as soon as your analyst saves one.</p>
          </section>
        ) : lookingWithoutClub ? (
          <section className="hm-card hm-start">
            <h2>Join your club to see your stats</h2>
            <p className="hm-muted">Ask your coach or analyst for the club code.</p>
            {joinButton}
          </section>
        ) : !canTag ? (
          <section className="hm-card hm-start">
            <h2>{planEnded ? 'Tagging is paused' : 'Set up your club to start tagging'}</h2>
            <p className="hm-muted">{planEnded ? `${club.activeClub.name}'s plan isn't active (${club.status.label.toLowerCase()}).` : 'You need a club before you can tag matches. If yours is already on Scorelect, join it with a code.'}</p>
            <button type="button" className="hm-btn hm-btn-hero" onClick={() => navigate('/club', planEnded ? { state: { tab: club.role === 'owner' ? 'plan' : 'members' } } : undefined)}>{planEnded ? 'Open Club' : 'Join or set up a club'}</button>
          </section>
        ) : (
        <section className="hm-card hm-start">
          <h2>Get started</h2>
          <ol>
            <li><strong>Tag a match.</strong> Tap where each shot was taken and pick the result.</li>
            <li><strong>Save it</strong> to a dataset, for example your club and season.</li>
            <li><strong>Analyse.</strong> Scores, accuracy, 2-pointers and shot maps for every player.</li>
          </ol>
          {!isPhone && <button type="button" className="hm-btn hm-btn-hero" onClick={tagNew}><span aria-hidden="true">+</span>Tag your first match</button>}
        </section>
        )}
      </div>
    );
  }

  /* ----- cards ----- */
  const lastDate = dateOf(latestGame);
  const lastCard = (
    <section className="hm-card hm-last" aria-label="Last match">
      <span className="hm-kicker">{isExample ? 'EXAMPLE · LAST MATCH' : 'LAST MATCH'}{lastDate ? ` · ${fmtDay(lastDate).toUpperCase()}` : ''}</span>
      {lastGame.status === 'loading' || loading ? (
        <><Skeleton h={70} /><Skeleton h={isPhone ? 150 : 90} /></>
      ) : !last ? (
        <p className="hm-muted">Couldn't load {isExample ? 'this' : 'your last'} match.</p>
      ) : (
        <div className="hm-last-body">
          <div className="hm-last-main">
            <div className="hm-scoreboard">
              {last.teams.map((t, i) => (
                <React.Fragment key={t.name}>
                  <strong className={i ? 'is-opp' : ''}>{t.name}</strong>
                  <span className={`hm-score ${i ? 'is-opp' : ''}`}>{scoreLine(t.stats)} <small>({t.stats.score})</small></span>
                </React.Fragment>
              ))}
            </div>
            {isPhone && <ShotMap shots={last.shots} vertical width="100%" />}
            <div className="hm-mini-grid">
              <div className="hm-mini">
                <span>Accuracy</span><strong>{pct(last.mine.stats.accuracy)}</strong>
                <small className={summary ? (last.mine.stats.accuracy >= summary.accuracy ? 'is-up' : 'is-down') : ''}>{summary ? `season ${pct(summary.accuracy)}` : last.mine.name}</small>
              </div>
              <div className="hm-mini">
                <span>2-pointers</span><strong className="is-accent">{last.mine.stats.twoMade}</strong>
                <small>{madeWithPct(last.mine.stats.twoMade, last.mine.stats.twoAtt)}</small>
              </div>
              <div className="hm-mini">
                <span>vs expected</span><strong>{signed(last.mine.stats.diff)}</strong>
                <small className={last.mine.stats.diff >= 0 ? 'is-up' : 'is-down'}>xScore {last.mine.stats.xScore.toFixed(1)}</small>
              </div>
            </div>
            {last.top && !isPhone && (
              <span className="hm-top">Top scorer: <strong>{last.top.name}</strong> {scoreLine(last.top.stats)}{last.top.stats.twoMade ? ` (${last.top.stats.twoMade} two-pointer${last.top.stats.twoMade === 1 ? '' : 's'})` : ''}</span>
            )}
            <div className="hm-actions">
              <button type="button" className="hm-btn hm-btn-primary" onClick={() => analyse(latestGame)}>{isPhone ? 'Analyse this match' : 'Analyse match'}</button>
              {!isPhone && canTag && <button type="button" className="hm-btn hm-btn-outline" onClick={() => openOnPitch(latestGame)}>Open on pitch</button>}
            </div>
          </div>
          {!isPhone && <ShotMap shots={last.shots} width={210} height={255} />}
        </div>
      )}
    </section>
  );

  const seasonTiles = summary && [
    { l: 'Games', v: summary.games, sub: `${summary.wins} W · ${summary.draws} D · ${summary.losses} L` },
    { l: 'Avg score', v: `${summary.avgGoals}-${String(summary.avgPoints).padStart(2, '0')}`, sub: `${summary.avgScore.toFixed(1)} per game` },
    {
      l: 'Accuracy',
      v: pct(summary.accuracy),
      // Only compare with the last 5 once there are more than 5 games
      sub: summary.games > 5
        ? `${summary.last5Accuracy >= summary.accuracy ? '+' : ''}${Math.round(summary.last5Accuracy - summary.accuracy)}% last 5 games`
        : `over ${summary.games} game${summary.games === 1 ? '' : 's'}`,
      tone: summary.games > 5 ? (summary.last5Accuracy >= summary.accuracy ? 'is-up' : 'is-down') : '',
    },
    { l: '2-pointers', v: summary.twoMade, sub: madeWithPct(summary.twoMade, summary.twoAtt), accent: true },
  ];

  const seasonCard = (
    <section className="hm-card hm-season" aria-label="Season so far">
      <div className="hm-card-top">
        <span className="hm-kicker">{isExample ? 'EXAMPLE SEASON' : 'SEASON SO FAR'}{summary?.myTeam ? ` · ${summary.myTeam.toUpperCase()}` : ''}</span>
        {!isExample && <label className="hm-ds-pick">
          <span className="hm-visually-hidden">Dataset</span>
          <select value={season?.name || ''} onChange={(e) => setSeasonName(e.target.value)}>
            {gaaDatasets.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}
          </select>
        </label>}
      </div>
      {seasonStatus === 'error' ? (
        <p className="hm-muted">Couldn't load this dataset. Try another one, or open it in Analysis.</p>
      ) : !summary ? (
        <><div className="hm-tiles">{[0, 1, 2, 3].map((i) => <Skeleton key={i} h={72} />)}</div><Skeleton h={80} /><span className="hm-muted hm-small">Loading {season?.games.length} games…</span></>
      ) : (
        <>
          <div className="hm-tiles">
            {seasonTiles.map((t) => (
              <div key={t.l} className="hm-mini">
                <span>{t.l}</span><strong className={t.accent ? 'is-accent' : ''}>{t.v}</strong><small className={t.tone || ''}>{t.sub}</small>
              </div>
            ))}
          </div>
          <div className="hm-trend-wrap">
            <span className="hm-muted hm-small">Score per game, last {summary.trend.length} · <span className="hm-key-score">● score</span> <span className="hm-key-x">- - expected</span></span>
            <TrendChart points={summary.trend} />
          </div>
        </>
      )}
    </section>
  );

  const recentCard = (
    <section className={isPhone ? 'hm-recent-phone' : 'hm-card hm-list-card'} aria-label="Recent games">
      <div className="hm-card-top">
        <h3>Recent games</h3>
        {isExample
          ? <button type="button" className="hm-link" onClick={() => analyse(null)}>All games →</button>
          : <button type="button" className="hm-link" onClick={() => navigate('/saved-games')}>{isPhone ? 'Saved games →' : 'All saved games →'}</button>}
      </div>
      {!summary ? (
        [0, 1, 2].map((i) => <Skeleton key={i} h={isPhone ? 60 : 40} />)
      ) : summary.recent.map((r) => {
        const tone = r.result === 'W' ? 'is-win' : r.result === 'L' ? 'is-loss' : 'is-draw';
        const resultText = r.opp ? `${r.result} ${r.mine.line} / ${r.opp.line}` : r.mine.line;
        const game = season.games.find((g, i) => gameIdOf(g, i) === r.gameId) || { gameId: r.gameId, gameName: r.gameName };
        return isPhone ? (
          <div key={r.gameId} className={`hm-game-card ${tone}`}>
            <span className="hm-game-text"><strong>{fixtureName(r.gameName)}</strong><span className="hm-muted">{fmtDay(dateOf(r))} · {resultText}</span></span>
            <button type="button" className="hm-btn hm-btn-soft hm-btn-sm" onClick={() => analyse(game)}>Analyse</button>
          </div>
        ) : (
          <div key={r.gameId} className="hm-row hm-recent-row">
            <span className="hm-muted">{fmtDay(dateOf(r))}</span>
            <strong>{fixtureName(r.gameName)}</strong>
            <span className={`hm-result ${tone}`}>{resultText}</span>
            <span className="hm-row-actions">
              {canTag && <button type="button" className="hm-btn hm-btn-outline hm-btn-sm" onClick={() => openOnPitch(game)}>Open</button>}
              <button type="button" className="hm-btn hm-btn-soft hm-btn-sm" onClick={() => analyse(game)}>Analyse</button>
            </span>
          </div>
        );
      })}
    </section>
  );

  const scorersCard = (
    <section className="hm-card hm-list-card" aria-label="Top scorers">
      <div className="hm-card-top">
        <h3>{isExample ? `Top scorers${summary?.myTeam ? ` · ${summary.myTeam}` : ''}` : isPhone ? 'Top scorers' : 'Top scorers this season'}</h3>
        <button type="button" className="hm-link" onClick={() => navigate('/player-data-gaa')}>{isPhone ? 'All →' : 'Player data →'}</button>
      </div>
      {!summary ? (
        [0, 1, 2].map((i) => <Skeleton key={i} h={40} />)
      ) : summary.players.slice(0, isPhone ? 3 : 5).map((p, i) => (
        <div key={p.name} className="hm-row hm-scorer-row">
          <span className="hm-rank">{i + 1}</span>
          <strong>{p.name}</strong>
          <span className="hm-strong">{p.line}</span>
          {!isPhone && <span className="hm-muted">{pct(p.accuracy)}</span>}
          <DiffPill value={p.diff} />
        </div>
      ))}
    </section>
  );

  // Players you starred in Player Data
  const starred = (club.stars || []).map((k) => summary?.allPlayers?.[k]).filter(Boolean);
  const starsCard = (club.stars || []).length > 0 && (
    <section className="hm-card hm-list-card hm-stars" aria-label="Your starred players">
      <div className="hm-card-top">
        <h3>★ Your starred players</h3>
        <button type="button" className="hm-link" onClick={() => navigate('/player-data-gaa')}>Edit</button>
      </div>
      {!summary ? [0, 1].map((i) => <Skeleton key={i} h={40} />) : starred.length ? starred.map((p) => (
        <div key={`${p.team}|${p.name}`} className="hm-row hm-star-row">
          <span className="hm-star-who"><strong>{p.name}</strong><small className="hm-muted">{p.team} · last match {p.last}</small></span>
          <span className="hm-strong">{p.line}</span>
          <DiffPill value={p.diff} />
        </div>
      )) : <p className="hm-muted hm-small">Your starred players aren't in {isExample ? 'this example' : season?.name || 'this dataset'}.</p>}
    </section>
  );
  const starHint = (viewer || lookingWithoutClub) && !(club.stars || []).length && (
    <button type="button" className="hm-card hm-hint" onClick={() => navigate('/player-data-gaa')}>
      <span aria-hidden="true">☆</span><span><strong>Follow players</strong><small>Star players in Player Data and their scores show here.</small></span>
    </button>
  );
  const exampleBanner = isExample && (
    <div className="jc-banner" role="note">
      <span><strong>This is an example, using Kerry's 2025 championship.</strong> {club.accountType === 'analyst' ? 'Join or set up your club to see your own matches here.' : 'Join your club to see your own stats here.'}</span>
      {joinButton}
    </div>
  );
  const clubBanner = !club.activeClub && club.user && !club.loading && !isExample && !lookingWithoutClub && (
    <button type="button" className="hm-card hm-hint" onClick={() => navigate('/club')}>
      <span aria-hidden="true">+</span><span><strong>Join or set up your club</strong><small>You need a club to tag matches. Players and coaches join free.</small></span>
    </button>
  );

  const pausedBanner = planEnded && (
    <div className="jc-banner" role="status">
      <span><strong>Tagging is paused.</strong> {club.activeClub.name}'s plan isn't active ({club.status.label.toLowerCase()}). Everyone can still see your matches.</span>
      {club.role === 'owner' && <button type="button" className="jc-btn is-primary" onClick={() => navigate('/club', { state: { tab: 'plan' } })}>Plan and billing</button>}
    </div>
  );

  return (
    <div className={pageClass}>
      {header}
      {pausedBanner}
      {trialBanner}
      {showWelcome && <Welcome onDone={() => setJoinOpen(false)} />}
      {exampleBanner}
      {phoneActions}
      {clubBanner}
      {isPhone ? (
        <>
          {lastCard}
          {starsCard || starHint}
          {seasonCard}
          {scorersCard}
          {recentCard}
        </>
      ) : (
        <>
          <div className="hm-grid">{lastCard}{seasonCard}</div>
          {(starsCard || starHint) && <div className="hm-grid is-single">{starsCard || starHint}</div>}
          <div className="hm-grid">{recentCard}{scorersCard}</div>
        </>
      )}
    </div>
  );
};

export default DashboardHome;
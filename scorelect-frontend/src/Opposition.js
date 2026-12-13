// src/Opposition.js
// Opposition: everything you've tagged on one other team, from scouting games
// (two other teams) and your own games against them. Laptop and phone, with an
// A4 "Opposition report" PDF.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Modal from 'react-modal';
import Swal from 'sweetalert2';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { useCalibrationModel } from './components/Model2026';
import { useAnalysisData, useClub } from './components/ClubContext';
import {
  normaliseGames, statsFor, groupStats, scoreLine, madeWithPct, fixtureName, loadDatasetGames,
} from './components/gaaData';
import { canonTeam, classifyGame, isOurTeam, squashName } from './components/scouting';
import TeamNames, { teamsFromGames } from './components/TeamNames';
import useIsPhone from './components/useIsPhone';
import './Opposition.css';
import './Club.css';

const SWAL = { background: '#1a1a2e', color: '#ffffff', confirmButtonColor: '#8b5cf6' };
const TEAM_KEY = 'opposition.team';
const REPORT_W = 794; // A4 portrait at 96dpi
const REPORT_H = 1123;
const CACHE = new Map(); // loaded games for this session, by data source

const COLOURS = { goal: '#fbbf24', point: '#3fd06a', two: '#a855f7', miss: '#ff6b6b', blocked: '#9ca3af' };
const fmtDay = (d) => (d ? d.toLocaleDateString('en-IE', { day: 'numeric', month: 'short' }) : '—');
const fmtDate = (d) => (d ? d.toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const toDate = (v) => { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };
const pct = (n) => `${Math.round(n || 0)}%`;
const one = (n) => (Math.round((n || 0) * 10) / 10).toString();
const pts = (n) => `${one(n)} pt${one(n) === '1' ? '' : 's'}`;
const initialsOf = (name) => String(name || '').replace(/[^A-Za-zÀ-ÿ' ]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

function shotStyle(s) {
  const ev = s.ev;
  if (ev.goals) return { fill: COLOURS.goal, ring: false };
  if (ev.points) return { fill: ev.twoPointer ? COLOURS.two : COLOURS.point, ring: false };
  if (ev.act.includes('block')) return { fill: COLOURS.blocked, ring: true };
  return { fill: COLOURS.miss, ring: true };
}

/* ---------------- shot map: every shot attacks one goal ---------------- */
function ShotMap({ shots, vertical = false, light = false }) {
  const grass = light ? '#e9f5ec' : '#14361f';
  const line = light ? 'rgba(20,60,30,.55)' : 'rgba(255,255,255,.55)';
  const faint = light ? 'rgba(20,60,30,.25)' : 'rgba(255,255,255,.2)';
  // Goal-left frame from gaaData: fx = metres out from the end line, fy = across.
  // Laptop: goal on the right (turned 180°). Phone: goal at the top.
  const L = 74; // end line
  const place = (s) => (vertical ? { x: 88 - s.fy, y: 1 + s.fx } : { x: L - s.fx, y: 88 - s.fy });
  const W = vertical ? 88 : 75;
  const H = vertical ? 75 : 88;
  const at = (d) => (vertical ? { y1: 1 + d, y2: 1 + d, x1: 0, x2: 88 } : { x1: L - d, x2: L - d, y1: 0, y2: 88 });
  const goal = vertical ? { cx: 44, cy: 1 } : { cx: L, cy: 44 };
  const clipId = `op-clip-${vertical ? 'v' : 'h'}${light ? '-print' : ''}`;
  return (
    <svg className="op-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Shot map, ${shots.length} shots`}>
      <defs>
        <clipPath id={clipId}>
          {vertical ? <rect x="0" y="1" width="88" height="74" /> : <rect x="0" y="0" width={L} height="88" />}
        </clipPath>
      </defs>
      <rect x="0" y="0" width={W} height={H} fill={grass} />
      <line {...at(0)} stroke={line} strokeWidth="0.45" />
      {[13, 20, 45].map((d) => <line key={d} {...at(d)} stroke={faint} strokeWidth="0.3" />)}
      <line {...at(72.5)} stroke={line} strokeWidth="0.35" />
      <circle cx={goal.cx} cy={goal.cy} r="40" fill="none" stroke={faint} strokeWidth="0.35" strokeDasharray="1.4 1.4" clipPath={`url(#${clipId})`} />
      {vertical
        ? <rect x="34.5" y="1" width="19" height="13" fill="none" stroke={faint} strokeWidth="0.3" />
        : <rect x={L - 13} y="34.5" width="13" height="19" fill="none" stroke={faint} strokeWidth="0.3" />}
      {shots.map((s) => {
        const p = place(s);
        const st = shotStyle(s);
        return st.ring
          ? <circle key={s._id} cx={p.x} cy={p.y} r="1.25" fill="none" stroke={st.fill} strokeWidth="0.55" />
          : <circle key={s._id} cx={p.x} cy={p.y} r="1.35" fill={st.fill} stroke="rgba(0,0,0,.45)" strokeWidth="0.25" />;
      })}
    </svg>
  );
}

const Legend = () => (
  <div className="op-legend">
    <span><i style={{ background: COLOURS.point }} />Point</span>
    <span><i style={{ background: COLOURS.goal }} />Goal</span>
    <span><i style={{ background: COLOURS.two }} />2-pointer</span>
    <span><i className="is-ring" style={{ borderColor: COLOURS.miss }} />Miss</span>
  </div>
);

/* ================================ page ================================ */
const Opposition = () => {
  const { datasets = {}, fetchFullGameData, loading: dataLoading, sourceKey } = useAnalysisData();
  const club = useClub();
  const { scouting } = club;
  const { calibrationModel } = useCalibrationModel();
  const location = useLocation();
  const navigate = useNavigate();
  const isPhone = useIsPhone();

  /* ----- every GAA pitch game you can see ----- */
  const sources = useMemo(() => {
    const seen = new Set();
    return Object.entries(datasets || {}).map(([name, info]) => ({
      name,
      info,
      games: (info?.games || []).filter((g) => {
        if ((g.sport && g.sport !== 'GAA') || (g.analysisType || 'pitch') === 'video') return false;
        const id = g.gameId || g.gameName;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      }),
    })).filter((d) => d.games.length);
  }, [datasets]);
  const total = sources.reduce((n, d) => n + d.games.length, 0);
  const cacheKey = `${sourceKey}|${sources.map((d) => `${d.name}:${d.games.length}`).join(',')}`;

  const [load, setLoad] = useState({ status: 'idle', games: [], done: 0, failed: 0 });
  useEffect(() => {
    if (dataLoading) return undefined;
    if (!sources.length) { setLoad({ status: 'ready', games: [], done: 0, failed: 0 }); return undefined; }
    if (CACHE.has(cacheKey)) { setLoad({ status: 'ready', ...CACHE.get(cacheKey) }); return undefined; }
    const run = { cancelled: false };
    const isCancelled = () => run.cancelled;
    setLoad({ status: 'loading', games: [], done: 0, failed: 0 });
    (async () => {
      const games = [];
      let failed = 0;
      for (const d of sources) {
        // eslint-disable-next-line no-await-in-loop
        const res = await loadDatasetGames({ ...d.info, games: d.games }, fetchFullGameData, isCancelled);
        if (run.cancelled) return;
        games.push(...res.games);
        failed += res.failed.length;
        setLoad({ status: 'loading', games: [], done: games.length + failed, failed });
      }
      const out = { games, done: games.length, failed };
      CACHE.set(cacheKey, out);
      setLoad({ status: 'ready', ...out });
    })().catch((e) => {
      console.warn('[Opposition] load', e);
      if (!run.cancelled) setLoad({ status: 'error', games: [], done: 0, failed: 0 });
    });
    return () => { run.cancelled = true; };
  }, [cacheKey, sources, fetchFullGameData, dataLoading]);

  /* ----- shots, games and teams ----- */
  const shots = useMemo(() => normaliseGames(load.games, calibrationModel)
    .map((s) => ({ ...s, canon: canonTeam(s.team, scouting) })), [load.games, calibrationModel, scouting]);

  const gameInfo = useMemo(() => {
    const map = new Map();
    load.games.forEach((g) => {
      const id = g.gameId || g.gameName;
      map.set(id, { id, name: g.gameName, date: toDate(g.matchDate), type: classifyGame(g, scouting), game: g });
    });
    return map;
  }, [load.games, scouting]);

  const teams = useMemo(() => {
    const map = new Map();
    shots.forEach((s) => {
      if (isOurTeam(s.canon, scouting)) return;
      const info = gameInfo.get(s.gameId);
      const t = map.get(s.canon) || { name: s.canon, games: new Set(), last: null, shots: 0 };
      t.games.add(s.gameId);
      t.shots += 1;
      if (info?.date && (!t.last || info.date > t.last)) t.last = info.date;
      map.set(s.canon, t);
    });
    return [...map.values()].sort((a, b) => ((b.last || 0) - (a.last || 0)) || (b.shots - a.shots) || a.name.localeCompare(b.name));
  }, [shots, gameInfo, scouting]);

  /* ----- which team ----- */
  const [team, setTeam] = useState(() => {
    try { return localStorage.getItem(TEAM_KEY) || ''; } catch { return ''; }
  });
  const askedFor = location.state && location.state.team;
  useEffect(() => {
    if (!askedFor || !teams.length) return;
    const want = squashName(canonTeam(askedFor, scouting));
    const hit = teams.find((t) => squashName(t.name) === want)
      || teams.find((t) => squashName(t.name).includes(want) || want.includes(squashName(t.name)));
    if (hit) setTeam(hit.name);
  }, [askedFor, teams, scouting]);
  const current = teams.find((t) => t.name === team) || teams[0] || null;
  useEffect(() => {
    if (current) { try { localStorage.setItem(TEAM_KEY, current.name); } catch { /* ignore */ } }
  }, [current]);

  const [filter, setFilter] = useState('all'); // all | scouting | ours
  useEffect(() => { setFilter('all'); }, [current?.name]);

  /* ----- numbers for the chosen team ----- */
  const view = useMemo(() => {
    if (!current) return null;
    const gameIds = [...current.games].filter((id) => filter === 'all' || gameInfo.get(id)?.type === filter);
    const counts = [...current.games].reduce((n, id) => { n[gameInfo.get(id)?.type || 'ours'] += 1; return n; }, { ours: 0, scouting: 0 });
    const idSet = new Set(gameIds);
    const mine = shots.filter((s) => s.canon === current.name && idSet.has(s.gameId));
    const n = Math.max(1, gameIds.length);
    const st = statsFor(mine);
    const fromPlay = statsFor(mine.filter((s) => !s.ev.isPlaced));
    const goalAtt = mine.filter((s) => s.ev.isGoalAttempt).length;

    // where the scores come from (share of the score value)
    const zone = { in20: 0, mid: 0, out40: 0 };
    mine.forEach((s) => {
      const v = s.ev.value;
      if (!v) return;
      if (s.ev.twoPtZone) zone.out40 += v;
      else if (s.ev.dist < 20) zone.in20 += v;
      else zone.mid += v;
    });
    const zoneTotal = zone.in20 + zone.mid + zone.out40 || 1;

    const players = [...groupStats(mine, (s) => s.playerName).entries()]
      .filter(([name]) => name && name !== 'Unknown')
      .map(([name, list]) => {
        const p = statsFor(list);
        const g = new Set(list.map((s) => s.gameId)).size || 1;
        const placed = list.filter((s) => s.ev.isPlaced);
        const longest = list.filter((s) => s.ev.scored).reduce((m, s) => Math.max(m, s.ev.dist), 0);
        return { name, stats: p, games: g, perGame: p.score / g, placed, longest };
      })
      .sort((a, b) => (b.stats.score - a.stats.score) || (b.stats.totalShots - a.stats.totalShots));

    const top = (fn) => players.reduce((best, p) => (fn(p) > 0 && (!best || fn(p) > fn(best)) ? p : best), null);
    const freeTaker = top((p) => p.stats.freeAtt + p.stats.ffAtt);
    const goalScorer = top((p) => p.stats.goals);
    const twoKicker = top((p) => p.stats.twoMade);
    const tagOf = (p) => (p === freeTaker ? 'FREES' : p === goalScorer ? 'GOALS' : p === twoKicker ? '2-POINTERS' : '');

    let free = null;
    if (freeTaker) {
      const pl = freeTaker.placed;
      const made = pl.filter((s) => s.ev.scored);
      const far = pl.filter((s) => s.ev.twoPtZone);
      free = {
        name: freeTaker.name,
        line: madeWithPct(freeTaker.stats.freeMade + freeTaker.stats.ffMade, freeTaker.stats.freeAtt + freeTaker.stats.ffAtt),
        longest: made.reduce((m, s) => Math.max(m, s.ev.dist), 0),
        far: far.length ? `${far.filter((s) => s.ev.scored).length} of ${far.length} from 40m+` : '',
      };
    }

    const games = gameIds.map((id) => {
      const info = gameInfo.get(id);
      const inGame = shots.filter((s) => s.gameId === id);
      const byTeam = [...groupStats(inGame, (s) => s.canon).entries()].sort((a, b) => b[1].length - a[1].length);
      const them = byTeam.find(([t]) => t === current.name);
      const other = byTeam.find(([t]) => t !== current.name);
      return {
        id,
        name: fixtureName(info?.name || id),
        date: info?.date || null,
        type: info?.type || 'ours',
        them: them ? scoreLine(statsFor(them[1])) : '–',
        other: other ? other[0] : '',
        otherScore: other ? scoreLine(statsFor(other[1])) : '–',
      };
    }).sort((a, b) => (b.date || 0) - (a.date || 0));

    return {
      n: gameIds.length,
      counts,
      shots: mine,
      st,
      kpis: [
        { l: 'AVG SCORE', v: `${Math.round(st.goals / n)}-${String(Math.round(st.points / n)).padStart(2, '0')}`, s: `${one(st.score / n)} points a game` },
        { l: 'SHOTS A GAME', v: one(st.totalShots / n), s: `${st.totalShots} shots` },
        { l: 'ACCURACY', v: pct(st.accuracy), s: `from play ${pct(fromPlay.accuracy)}` },
        { l: '2-POINTERS', v: String(st.twoMade), s: madeWithPct(st.twoMade, st.twoAtt) },
        { l: 'FREES', v: `${st.freeMade + st.ffMade}/${st.freeAtt + st.ffAtt}`, s: free ? `${free.name} takes most` : 'none tagged' },
        { l: 'GOALS', v: String(st.goals), s: `from ${goalAtt} attempt${goalAtt === 1 ? '' : 's'}` },
      ],
      zones: [
        { l: 'Inside 20m', v: Math.round((zone.in20 / zoneTotal) * 100) },
        { l: '20–40m', v: Math.round((zone.mid / zoneTotal) * 100) },
        { l: 'Outside 40m', v: Math.round((zone.out40 / zoneTotal) * 100), extra: st.twoMade ? `${st.twoMade} two-pointer${st.twoMade === 1 ? '' : 's'}` : '' },
      ],
      players: players.slice(0, 6).map((p) => ({ ...p, tag: tagOf(p) })),
      free,
      goal: {
        perGame: one(st.goals / n),
        line: `${st.goals} goal${st.goals === 1 ? '' : 's'} from ${goalAtt} attempt${goalAtt === 1 ? '' : 's'}`,
        top: goalScorer ? `${goalScorer.name} has ${goalScorer.stats.goals}` : '',
      },
      games,
    };
  }, [current, filter, shots, gameInfo]);

  /* ----- team names ----- */
  const [namesOpen, setNamesOpen] = useState(false);
  const teamRows = useMemo(() => teamsFromGames(load.games), [load.games]);

  /* ----- report ----- */
  const reportRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const downloadPdf = async () => {
    const el = reportRef.current;
    if (!el || !view) return;
    setBusy(true);
    try {
      const canvas = await html2canvas(el, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: REPORT_W + 200, windowHeight: REPORT_H + 200 });
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.94), 'JPEG', 0, 0, pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight());
      const safe = String(current.name).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
      pdf.save(`scorelect-opposition-${safe || 'report'}.pdf`);
    } catch (e) {
      console.error(e);
      Swal.fire({ title: 'Error', text: 'Failed to create the PDF.', icon: 'error', ...SWAL });
    } finally {
      setBusy(false);
    }
  };

  /* ================= states ================= */
  const pageClass = `op-page ${isPhone ? 'is-phone' : ''}`;
  const title = <h1 className="op-title">Opposition</h1>;
  const canEditNames = club.canEdit;

  if (!club.canSeeScouting) {
    return <div className={pageClass}><header className="op-header">{title}</header><section className="op-card op-empty"><h2>Opposition is turned off for players</h2><p>Your club’s analyst can turn it on in Club › Teams.</p></section></div>;
  }
  if (dataLoading || load.status === 'loading' || load.status === 'idle') {
    return (
      <div className={pageClass}>
        <header className="op-header">{title}</header>
        <section className="op-card op-empty" aria-busy="true"><div className="op-spinner" /><p>Loading games{total ? ` · ${load.done} of ${total}` : '…'}</p></section>
      </div>
    );
  }
  if (load.status === 'error') {
    return (
      <div className={pageClass}>
        <header className="op-header">{title}</header>
        <section className="op-card op-empty" role="alert"><h2>Couldn’t load your games</h2><button type="button" className="op-btn op-btn-primary" onClick={() => { CACHE.delete(cacheKey); setLoad({ status: 'idle', games: [], done: 0, failed: 0 }); window.location.reload(); }}>Try again</button></section>
      </div>
    );
  }
  if (!scouting.ourNames.length) {
    return (
      <div className={pageClass}>
        <header className="op-header">{title}</header>
        <section className="op-card op-intro">
          <h2>Which team is yours?</h2>
          <p>Add the name you tag your own team as. Every other team then shows up here, from your games against them and any games you scout between two other teams.</p>
        </section>
        <div className={`cl-sheet-wrap ${isPhone ? 'is-phone' : ''}`}>
          <TeamNames teams={teamRows} settings={scouting} canEdit={canEditNames} onSave={club.saveScouting} />
        </div>
      </div>
    );
  }
  if (!current || !view) {
    return (
      <div className={pageClass}>
        <header className="op-header">{title}</header>
        <section className="op-card op-empty">
          <h2>No other teams yet</h2>
          <p>Tag a match between two other teams (e.g. O’Mahonys v St Patrick’s) and save it. It shows up here as scouting.</p>
          <button type="button" className="op-btn op-btn-primary" onClick={() => navigate('/pitch')}>Tag a match</button>
        </section>
      </div>
    );
  }

  /* ================= pieces ================= */
  const lastSeen = view.games[0];
  const teamSelect = (
    <label className="op-team">
      <i aria-hidden="true">{initialsOf(current.name)}</i>
      <span className="op-team-text">
        <select value={current.name} onChange={(e) => setTeam(e.target.value)} aria-label="Choose a team">
          {teams.map((t) => <option key={t.name} value={t.name}>{t.name} ({t.games.size})</option>)}
        </select>
        {isPhone && lastSeen && <small>Last seen {fmtDay(lastSeen.date)} v {lastSeen.other || '—'}</small>}
      </span>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#c4b5fd" strokeWidth="2.5" strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg>
    </label>
  );
  const ourName = scouting.ourNames[scouting.ourNames.length - 1] || 'us';
  const chips = (
    <div className="op-chips" role="group" aria-label="Which games">
      {[['all', `All ${view.counts.ours + view.counts.scouting}`], ['scouting', `Scouted ${view.counts.scouting}`], ['ours', `v ${ourName} ${view.counts.ours}`]].map(([k, l]) => (
        <button key={k} type="button" aria-pressed={filter === k} className={filter === k ? 'is-on' : ''} onClick={() => setFilter(k)}>{l}</button>
      ))}
    </div>
  );
  const pdfButton = (
    <button type="button" className="op-btn op-btn-primary op-pdf" onClick={downloadPdf} disabled={busy || !view.n}>
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" /></svg>
      {busy ? 'Making PDF…' : isPhone ? 'Opposition report (PDF)' : 'Opposition report (A4)'}
    </button>
  );
  const namesButton = (
    <button type="button" className="op-btn" onClick={() => setNamesOpen(true)}>Team names</button>
  );
  const kpiGrid = (
    <section className="op-kpis">
      {view.kpis.map((k) => (
        <div key={k.l} className="op-kpi"><span>{k.l}</span><strong>{k.v}</strong><small>{k.s}</small></div>
      ))}
    </section>
  );
  const mapCard = (
    <section className="op-card op-map-card">
      <div className="op-card-head">
        <h2>Where they shoot from</h2>
        {!isPhone && <span className="op-muted">all shots turned to attack the same goal</span>}
        <div className="op-spacer" />
        {!isPhone && <Legend />}
      </div>
      <div className="op-map-wrap">
        <ShotMap shots={view.shots} vertical={isPhone} />
        {!isPhone && (
          <div className="op-zones">
            <strong>SCORES BY ZONE</strong>
            {view.zones.map((z) => <span key={z.l}>{z.l} · <b>{z.v}%</b>{z.extra ? ` (${z.extra})` : ''}</span>)}
          </div>
        )}
      </div>
      {isPhone && <Legend />}
      {isPhone && (
        <div className="op-zones is-inline">
          {view.zones.map((z) => <span key={z.l}>{z.l} <b>{z.v}%</b></span>)}
        </div>
      )}
    </section>
  );
  const tagClass = (t) => (t === 'FREES' ? 'is-free' : t === 'GOALS' ? 'is-goal' : t === '2-POINTERS' ? 'is-two' : '');
  const playersCard = (
    <section className="op-card">
      <div className="op-card-head"><h2>Danger men</h2><span className="op-muted">{view.n} game{view.n === 1 ? '' : 's'}</span></div>
      {!view.players.length && <p className="op-muted">No player names tagged for {current.name}.</p>}
      {!isPhone && view.players.length > 0 && (
        <div className="op-table" role="table" aria-label="Danger men">
          <div className="op-tr is-head" role="row"><span role="columnheader">Player</span><span role="columnheader">Scores</span><span role="columnheader">A game</span><span role="columnheader">Shots</span><span role="columnheader">Acc.</span></div>
          {view.players.map((p) => (
            <div key={p.name} className="op-tr" role="row">
              <span role="cell"><strong>{p.name}</strong>{p.tag && <em className={`op-tag ${tagClass(p.tag)}`}>{p.tag}</em>}</span>
              <span role="cell">{scoreLine(p.stats)}</span>
              <span role="cell">{pts(p.perGame)}</span>
              <span role="cell">{p.stats.totalShots}</span>
              <span role="cell">{pct(p.stats.accuracy)}</span>
            </div>
          ))}
        </div>
      )}
      {isPhone && view.players.map((p) => (
        <div key={p.name} className="op-player">
          <span>
            <span className="op-player-name"><strong>{p.name}</strong>{p.tag && <em className={`op-tag ${tagClass(p.tag)}`}>{p.tag}</em>}</span>
            <small>{p.stats.totalShots} shots · {pct(p.stats.accuracy)} · {pts(p.perGame)} a game</small>
          </span>
          <strong>{scoreLine(p.stats)}</strong>
        </div>
      ))}
    </section>
  );
  const factCards = (
    <section className="op-facts">
      <div className="op-card op-fact">
        <span className="op-kicker">FREE-TAKER</span>
        {view.free ? (
          <>
            <strong>{view.free.name}</strong>
            <span>{view.free.line}</span>
            <small>{[view.free.longest ? `Longest score ${Math.round(view.free.longest)}m` : '', view.free.far].filter(Boolean).join(' · ')}</small>
          </>
        ) : <small>No frees tagged.</small>}
      </div>
      <div className="op-card op-fact">
        <span className="op-kicker">GOAL THREAT</span>
        <strong>{view.goal.perGame} a game</strong>
        <span>{view.goal.line}</span>
        {view.goal.top && <small>{view.goal.top}</small>}
      </div>
    </section>
  );
  const gamesCard = (
    <section className="op-card">
      <h2>Games used</h2>
      {view.games.map((g) => (
        <div key={g.id} className="op-game">
          {!isPhone && <span className="op-muted op-game-date">{fmtDay(g.date)}</span>}
          <span className="op-game-name">
            <strong>{g.name}</strong>
            {isPhone && <small>{fmtDay(g.date)} · {current.name} {g.them} · {g.other} {g.otherScore}</small>}
          </span>
          <em className={`op-tag ${g.type === 'scouting' ? 'is-scout' : 'is-ours'}`}>{g.type === 'scouting' ? 'Scouted' : `v ${ourName}`}</em>
          {!isPhone && <span className="op-game-score">{g.them} · {g.otherScore}</span>}
        </div>
      ))}
    </section>
  );

  /* ----- A4 report (drawn off screen, captured to PDF) ----- */
  const report = (
    <div className="op-report-holder" aria-hidden="true">
      <div ref={reportRef} className="op-report" style={{ width: REPORT_W, height: REPORT_H }}>
        <header className="op-r-head">
          <div>
            <span className="op-r-kicker">OPPOSITION REPORT</span>
            <h1>{current.name}</h1>
            <p>{view.n} game{view.n === 1 ? '' : 's'} ({view.counts.scouting} scouted, {view.counts.ours} v {ourName}) · made {fmtDate(new Date())}</p>
          </div>
          <span className="op-r-brand">Scorelect</span>
        </header>
        <div className="op-r-kpis">
          {view.kpis.map((k) => <div key={k.l}><span>{k.l}</span><strong>{k.v}</strong><small>{k.s}</small></div>)}
        </div>
        <div className="op-r-row">
          <div className="op-r-map">
            <h2>Where they shoot from</h2>
            <ShotMap shots={view.shots} light />
            <div className="op-r-legend">
              <span><i style={{ background: COLOURS.point }} />Point</span><span><i style={{ background: COLOURS.goal }} />Goal</span><span><i style={{ background: COLOURS.two }} />2-pointer</span><span><i className="is-ring" style={{ borderColor: COLOURS.miss }} />Miss</span>
            </div>
            <div className="op-r-zones">{view.zones.map((z) => <span key={z.l}>{z.l}: <b>{z.v}%</b> of scores</span>)}</div>
          </div>
          <div className="op-r-side">
            <h2>Danger men</h2>
            <table>
              <thead><tr><th>Player</th><th>Scores</th><th>A game</th><th>Shots</th><th>Acc.</th></tr></thead>
              <tbody>
                {view.players.map((p) => (
                  <tr key={p.name}><td><b>{p.name}</b>{p.tag ? <em> {p.tag.toLowerCase()}</em> : null}</td><td>{scoreLine(p.stats)}</td><td>{one(p.perGame)}</td><td>{p.stats.totalShots}</td><td>{pct(p.stats.accuracy)}</td></tr>
                ))}
              </tbody>
            </table>
            <div className="op-r-facts">
              <div><span>FREE-TAKER</span><b>{view.free ? view.free.name : '—'}</b><small>{view.free ? view.free.line : 'No frees tagged'}</small></div>
              <div><span>GOAL THREAT</span><b>{view.goal.perGame} a game</b><small>{view.goal.line}</small></div>
            </div>
          </div>
        </div>
        <div className="op-r-games">
          <h2>Games used</h2>
          {view.games.slice(0, 10).map((g) => (
            <div key={g.id}><span>{fmtDay(g.date)}</span><span>{g.name}</span><span>{g.type === 'scouting' ? 'Scouted' : `v ${ourName}`}</span><span>{current.name} {g.them} · {g.other} {g.otherScore}</span></div>
          ))}
        </div>
      </div>
    </div>
  );

  const namesModal = (
    <Modal
      isOpen={namesOpen}
      onRequestClose={() => setNamesOpen(false)}
      className={`op-modal ${isPhone ? 'is-sheet' : ''}`}
      overlayClassName={`op-overlay ${isPhone ? 'is-sheet' : ''}`}
      contentLabel="Team names"
    >
      <div className={`cl-sheet-wrap ${isPhone ? 'is-phone' : ''}`}>
        <div className="op-modal-head">
          <h2>Team names</h2>
          <button type="button" className="op-link" onClick={() => setNamesOpen(false)}>Close</button>
        </div>
        <TeamNames teams={teamRows} settings={scouting} canEdit={canEditNames} onSave={club.saveScouting} showPlayersToggle={!!club.activeClub} />
      </div>
    </Modal>
  );

  if (isPhone) {
    return (
      <div className={pageClass}>
        <header className="op-header">{title}<div className="op-spacer" />{canEditNames && namesButton}</header>
        {teamSelect}
        {chips}
        <p className="op-muted op-source">{view.counts.scouting} scouted game{view.counts.scouting === 1 ? '' : 's'} and {view.counts.ours} of yours against them.</p>
        {kpiGrid}
        {mapCard}
        {playersCard}
        {factCards}
        {gamesCard}
        <div className="op-sticky">{pdfButton}</div>
        {report}
        {namesModal}
      </div>
    );
  }

  return (
    <div className={pageClass}>
      <header className="op-header">
        {title}
        {teamSelect}
        {lastSeen && <span className="op-muted">Last seen {fmtDay(lastSeen.date)} v {lastSeen.other || '—'}</span>}
        <div className="op-spacer" />
        {chips}
        {canEditNames && namesButton}
        {pdfButton}
      </header>
      <div className="op-source-bar">
        <em className="op-tag is-scout">{view.n} GAME{view.n === 1 ? '' : 'S'}</em>
        <span>{view.counts.scouting} scouted game{view.counts.scouting === 1 ? '' : 's'} and {view.counts.ours} of yours against them.{club.activeClub ? ` Everyone in ${club.activeClub.name} can see this.` : ''}</span>
      </div>
      {kpiGrid}
      <div className="op-grid">
        {mapCard}
        <div className="op-col">
          {playersCard}
          {factCards}
          {gamesCard}
        </div>
      </div>
      {report}
      {namesModal}
    </div>
  );
};

export default Opposition;
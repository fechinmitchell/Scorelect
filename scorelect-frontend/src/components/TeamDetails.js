// src/components/TeamDetails.js
// Team shot map. Stats follow the filters and use the same rules as
// Player Data and Team Trends (components/shotScoring.js).
import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useCalibrationModel, _engineerFeatures } from './Model2026';
import Swal from 'sweetalert2';
import { Stage } from 'react-konva';
import Modal from 'react-modal';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { FaDownload, FaCog } from 'react-icons/fa';

import {
  renderGAAPitch,
  renderOneSidePitchShots,
  getShotCategory,
} from './GAAPitchComponents';
import {
  evaluateShot, totalsFor, matchKey, resolveSource, loadShots,
} from './shotScoring';
import useIsPhone from './useIsPhone';

import './TeamDetails.css';
import './TeamPages.css';

/* ───────────────────────── Modal root */
Modal.setAppElement('#root');

/* ─── Pitch metrics ─────────────────────────────────────────────────── */
const pitchW = 145;
const pitchH = 88;
const halfX = pitchW / 2;   // 72.5 m
const goalX = 0;            // always measure to left goal
const goalY = pitchH / 2;   // 44 m
const canvas = { width: 930, height: 530 };
const xScale = canvas.width / pitchW;
const yScale = canvas.height / pitchH;
const HALF_W = xScale * (pitchW / 2); // 465 px at full size
const HALF_H = yScale * pitchH;       // 530 px at full size

/* ─── Colour defaults ──────────────────────────────────────────────── */
const fallbackColors = {
  goal: '#FFFF33',
  point: '#39FF14',
  miss: 'red',
  setplayscore: '#39FF14',
  setplaymiss: 'red',
  'penalty goal': '#FF8C00',
  blocked: 'red'
};

const defaultMapping = {
  free: 'setplayscore',
  'free miss': 'setplaymiss',
  'free wide': 'setplaymiss',
  'free short': 'setplaymiss',
  fortyfive: 'setplayscore',
  'fortyfive wide': 'setplaymiss',
  'fortyfive short': 'setplaymiss'
};

const LEGEND_LABELS = {
  goal: 'Goal',
  point: 'Point',
  miss: 'Miss',
  setplayscore: 'Placed ball scored',
  setplaymiss: 'Placed ball missed',
  'penalty goal': 'Penalty goal',
  blocked: 'Blocked',
};

// Quick filters
const SHOW_OPTIONS = [
  ['all', 'All shots'],
  ['scores', 'Scores'],
  ['misses', 'Misses'],
  ['goals', 'Goal attempts'],
  ['placed', 'Placed balls'],
];

const readStored = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key) || 'null') || fallback; } catch { return fallback; }
};

/* ─── Settings modal ─────────────────────────────────────────────── */
function SettingsModal({ isOpen, onRequestClose, actionMapping, setActionMapping, markerColors, setMarkerColors, isPhone }) {
  const mappingKeys = Object.keys(actionMapping);
  const colorKeys = Object.keys(markerColors);

  return (
    <Modal
      isOpen={isOpen}
      onRequestClose={onRequestClose}
      className={`team-details-modal-content ${isPhone ? 'tp-sheet' : ''}`}
      overlayClassName={`team-details-modal-overlay ${isPhone ? 'tp-sheet-overlay' : ''}`}
      contentLabel="Settings"
    >
      <h2 className="team-details-modal-title">Colours and settings</h2>

      <h3 className="color-modal-header">Action mapping</h3>
      <div className="color-modal-grid">
        {mappingKeys.map((k) => (
          <div key={k} className="team-details-modal-row">
            <span className="team-details-modal-label">{k}</span>
            <select
              className="Select"
              value={actionMapping[k]}
              onChange={(e) => setActionMapping({ ...actionMapping, [k]: e.target.value })}
            >
              <option value="setplayscore">Set-Play Score</option>
              <option value="setplaymiss">Set-Play Miss</option>
              <option value="goal">Goal</option>
              <option value="point">Point</option>
              <option value="miss">Miss</option>
              <option value="penalty goal">Penalty Goal</option>
              <option value="blocked">Blocked</option>
            </select>
          </div>
        ))}
      </div>

      <h3 className="color-modal-header">Marker colours</h3>
      <div className="color-modal-grid">
        {colorKeys.map((k) => (
          <div key={k} className="team-details-modal-row">
            <span className="team-details-modal-label">{LEGEND_LABELS[k] || k}</span>
            <input
              type="color"
              value={markerColors[k]?.fill ?? markerColors[k]}
              onChange={(e) => {
                const v = e.target.value;
                setMarkerColors(p => ({
                  ...p,
                  [k]: typeof p[k] === 'object' ? { ...p[k], fill: v } : v
                }));
              }}
            />
          </div>
        ))}
      </div>

      <div className="team-details-modal-actions">
        <button
          className="StyledButton"
          onClick={() => {
            localStorage.setItem('teamDetailsActionMapping', JSON.stringify(actionMapping));
            localStorage.setItem('teamDetailsMarkerColors', JSON.stringify(markerColors));
            Swal.fire({ title: 'Saved', text: 'Settings saved.', icon: 'success', background: '#1a1a2e', color: '#fff', confirmButtonColor: '#8b5cf6' });
            onRequestClose();
          }}
        >
          Save
        </button>
        <button className="StyledButton" style={{ background: 'var(--gray-light)' }} onClick={onRequestClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

/* ─── Render-type helper (marker colour group) ───────────────────── */
function getRenderType(raw, map) {
  const a = (raw || '').toLowerCase().trim();
  if (a === 'offensive mark' || a === 'free') return 'setplayscore';
  if (map[a]) return map[a];
  if (/miss|wide|short|post/.test(a)) return 'miss';
  return a;
}

/* ─── PDF helper ─────────────────────────────────────────────────── */
async function downloadPDFHandler(setBusy, team) {
  setBusy(true);
  try {
    const el = document.getElementById('pdf-content');
    if (!el) throw new Error('Nothing to export');
    const cnv = await html2canvas(el, { scale: 2, backgroundColor: '#0f0f1a' });
    const img = cnv.toDataURL('image/png');
    const pdf = new jsPDF('l', 'mm', 'a4');
    const W = pdf.internal.pageSize.getWidth();
    const H = pdf.internal.pageSize.getHeight();
    pdf.setFillColor(15, 15, 26);
    pdf.rect(0, 0, W, H, 'F');
    const p = pdf.getImageProperties(img);
    // Fit inside the page whichever way round the content is
    const ratio = Math.min(W / p.width, (H - 14) / p.height);
    const w = p.width * ratio;
    const h = p.height * ratio;
    pdf.addImage(img, 'PNG', (W - w) / 2, (H - 14 - h) / 2, w, h);
    pdf.setFontSize(12);
    pdf.setTextColor(230, 230, 250);
    pdf.text('scorelect.com', W - 40, H - 6);
    pdf.save(`${team}_shot_map.pdf`);
  } catch (e) {
    Swal.fire({ title: 'Error', text: e.message, icon: 'error', background: '#1a1a2e', color: '#fff', confirmButtonColor: '#8b5cf6' });
  }
  setBusy(false);
}

/* ─── Main component ─────────────────────────────────────────────── */
export default function TeamDetails() {
  const { teamName } = useParams();
  const { state, key: locationKey } = useLocation();
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const stageRef = useRef(null);
  const pitchWrapRef = useRef(null);
  const { calibrationModel } = useCalibrationModel();

  const passedUserId = state?.userId || null;
  const passedGameIds = state?.gameIds || null;

  const [markerColors, setMarkerColors] = useState(() => readStored('teamDetailsMarkerColors', fallbackColors));
  const [actionMapping, setActionMapping] = useState(() => readStored('teamDetailsActionMapping', defaultMapping));
  const [teamShots, setTeamShots] = useState([]);
  const [player, setPlayer] = useState('');
  const [action, setAction] = useState('');
  const [show, setShow] = useState('all');
  const [selected, setSelected] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [pitchScale, setPitchScale] = useState(1);

  /* ───── Fetch once per team / selection (settings changes no longer refetch) */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const src = await resolveSource({ userId: passedUserId, gameIds: passedGameIds });
        const all = await loadShots(src.userId, src.gameIds);
        if (cancelled) return;
        const mine = all.filter(s => (s.team || '').toLowerCase() === String(teamName || '').toLowerCase());
        setTeamShots(mine);
      } catch (e) {
        if (!cancelled) setError(e.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [teamName, passedUserId, passedGameIds]);

  /* ───── Each shot evaluated once (shared rules) */
  const evaluated = useMemo(
    () => teamShots.map(s => ({ shot: s, ev: evaluateShot(s, calibrationModel) })),
    [teamShots, calibrationModel]
  );

  /* ───── Display objects; recomputed (not refetched) when the mapping changes */
  const prepared = useMemo(() => evaluated.map(({ shot, ev }) => {
    let distMeters = ev.dist;
    try { distMeters = _engineerFeatures(shot).Shot_Distance; } catch { /* keep shared distance */ }
    return { ...shot, distMeters, renderType: getRenderType(shot.action, actionMapping), _ev: ev };
  }), [evaluated, actionMapping]);

  /* ───── Filter options */
  const playerOptions = useMemo(() => {
    const set = new Set();
    teamShots.forEach(s => { const n = String(s.playerName || '').trim(); if (n) set.add(n); });
    return Array.from(set).sort();
  }, [teamShots]);

  const actionOptions = useMemo(() => {
    const set = new Set();
    teamShots.forEach(s => { if (s.action) set.add(s.action); });
    return Array.from(set).sort();
  }, [teamShots]);

  /* ───── Filtered shots */
  const filtered = useMemo(() => prepared.filter(s => {
    if (player && String(s.playerName || '').trim() !== player) return false;
    if (action && s.action !== action) return false;
    const ev = s._ev;
    if (show === 'scores' && !ev.scored) return false;
    if (show === 'misses' && !ev.miss) return false;
    if (show === 'goals' && !ev.isGoalAttempt) return false;
    if (show === 'placed' && !ev.isPlaced) return false;
    return true;
  }), [prepared, player, action, show]);

  const filtersActive = !!player || !!action || show !== 'all';
  const resetFilters = () => { setPlayer(''); setAction(''); setShow('all'); };

  /* ───── Stats follow the filters */
  const stats = useMemo(() => {
    const t = totalsFor(filtered, calibrationModel);
    const count = (test) => filtered.filter(s => test(s._ev.act)).length;
    const countScored = (test) => filtered.filter(s => test(s._ev.act) && s._ev.scored).length;
    const isFree = (a) => a.includes('free');
    const isMark = (a) => a.includes('offensive mark');
    const is45 = (a) => a.includes('45') || a.includes('fortyfive');
    return {
      ...t,
      frees: count(isFree), freesScored: countScored(isFree),
      marks: count(isMark), marksScored: countScored(isMark),
      fortyFives: count(is45), fortyFivesScored: countScored(is45),
    };
  }, [filtered, calibrationModel]);

  const gamesAll = useMemo(() => new Set(teamShots.map(matchKey)).size, [teamShots]);

  /* ───── Colours */
  const dynamic = useMemo(() => ({
    goal: markerColors.goal,
    point: markerColors.point,
    miss: markerColors.miss,
    setplayscore: { fill: markerColors.setplayscore, stroke: 'white' },
    setplaymiss: { fill: markerColors.setplaymiss, stroke: 'white' },
    'penalty goal': markerColors['penalty goal'],
    blocked: markerColors.blocked
  }), [markerColors]);

  const legend = useMemo(() => Object.keys(LEGEND_LABELS).map(k => {
    const c = markerColors[k];
    const fill = typeof c === 'object' ? c.fill : c;
    return { key: k, label: LEGEND_LABELS[k], fill, ring: k === 'setplayscore' || k === 'setplaymiss' };
  }), [markerColors]);

  /* ───── Pitch fits its box (phone and narrow laptops) */
  const measure = useCallback(() => {
    const el = pitchWrapRef.current;
    if (!el) return;
    const available = el.clientWidth;
    if (!available) return;
    setPitchScale(Math.max(0.4, Math.min(1, available / HALF_W)));
  }, []);

  useEffect(() => {
    measure();
    const el = pitchWrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, loading]);

  const goBack = () => {
    if (locationKey && locationKey !== 'default') navigate(-1);
    else navigate('/team-data-gaa');
  };

  /* ───── Shot details */
  function shotDetails() {
    if (!selected) return null;
    const ev = selected._ev || evaluateShot(selected, calibrationModel);
    const cat = getShotCategory(selected.action);
    const rows = [
      ['Player', selected.playerName || 'N/A'],
      ['Action', selected.action || 'N/A'],
      ['Category', cat],
      ['Distance', `${ev.dist.toFixed(1)} m`],
      ['2-point zone', ev.twoPtZone ? 'Yes' : 'No'],
      ['Foot', selected.foot || 'N/A'],
      ['Pressure', selected.pressure || 'N/A'],
      ['Position', selected.position || 'N/A'],
      [ev.isGoalAttempt ? 'xG' : 'xP', (ev.isGoalAttempt ? ev.xG : ev.xP).toFixed(2)],
      ['Worth', ev.value ? `${ev.value} ${ev.value === 1 ? 'point' : 'points'}` : 'No score'],
    ];
    return (
      <div className="team-details-modal-body">
        {rows.map(([label, value]) => (
          <div key={label} className="team-details-modal-row">
            <span className="team-details-modal-label">{label}</span>
            <span className="team-details-modal-value">{value}</span>
          </div>
        ))}
      </div>
    );
  }

  const page = (children) => (
    <div className={`tp-page ${isPhone ? 'is-phone' : ''}`}>{children}</div>
  );

  if (loading) return page(<div className="tp-loading"><div className="tp-spinner" /><p>Loading team data…</p></div>);
  if (error) return page(<div className="tp-error">{error}</div>);
  if (!teamShots.length) {
    return page(
      <>
        <button type="button" className="tp-back" onClick={goBack}>‹ Team Data</button>
        <div className="tp-error">No shots found for {teamName}.</div>
      </>
    );
  }

  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}% scored` : 'none');
  const signed = (n) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`;
  const toneClass = (n) => (n > 0.05 ? 'up' : n < -0.05 ? 'down' : '');

  const tiles = [
    { label: 'Score', value: stats.score, sub: `${signed(stats.diff)} vs xScore ${stats.xScore.toFixed(1)}`, tone: toneClass(stats.diff) },
    { label: 'Shots', value: stats.totalShots, sub: `${(stats.totalShots / (stats.games || 1)).toFixed(1)} per game` },
    { label: 'Points', value: stats.points, sub: `xP ${stats.xPoints.toFixed(1)}`, tone: toneClass(stats.points - stats.xPoints), toneValue: true },
    { label: 'Goals', value: stats.goals, sub: `xG ${stats.xGoals.toFixed(1)}`, tone: toneClass(stats.goals - stats.xGoals), toneValue: true },
    { label: 'Scored', value: stats.scored, sub: `${stats.accuracy.toFixed(0)}% accuracy` },
    { label: '2-pointers', value: stats.twoPointers, sub: 'outside the arc' },
    { label: 'Misses', value: stats.misses, sub: 'wide, short, post, blocked' },
    { label: 'Frees', value: `${stats.freesScored}/${stats.frees}`, sub: pct(stats.freesScored, stats.frees) },
    { label: 'Marks', value: `${stats.marksScored}/${stats.marks}`, sub: pct(stats.marksScored, stats.marks) },
    { label: '45s', value: `${stats.fortyFivesScored}/${stats.fortyFives}`, sub: pct(stats.fortyFivesScored, stats.fortyFives) },
  ];

  const stageW = HALF_W * pitchScale;
  const stageH = HALF_H * pitchScale;

  return page(
    <>
      <header className="tp-head">
        <div className="tp-head-main">
          <button type="button" className="tp-back" onClick={goBack}>‹ Team Data</button>
          <h1>{teamName} <span>shot map · {gamesAll} {gamesAll === 1 ? 'game' : 'games'}</span></h1>
        </div>
        <div className="tp-head-actions">
          <button type="button" className="tp-btn" onClick={() => downloadPDFHandler(setBusy, teamName)} disabled={busy} aria-label="Download PDF">
            <FaDownload />{!isPhone && (busy ? 'Preparing…' : 'Download PDF')}
          </button>
          <button type="button" className="tp-btn is-icon" onClick={() => setShowSettings(true)} aria-label="Colours and settings">
            <FaCog />
          </button>
        </div>
      </header>

      <section className="tp-filterbar" aria-label="Filters">
        <label className="tp-field">
          <span>Player</span>
          <select value={player} onChange={e => setPlayer(e.target.value)}>
            <option value="">All players</option>
            {playerOptions.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>

        {isPhone ? (
          <label className="tp-field">
            <span>Show</span>
            <select value={show} onChange={e => setShow(e.target.value)}>
              {SHOW_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        ) : (
          <div className="tp-field">
            <span>Show</span>
            <div className="tp-seg" role="group" aria-label="Show">
              {SHOW_OPTIONS.map(([v, l]) => (
                <button key={v} type="button" className={show === v ? 'active' : ''} onClick={() => setShow(v)}>{l}</button>
              ))}
            </div>
          </div>
        )}

        <label className="tp-field tp-field-action">
          <span>Action</span>
          <select value={action} onChange={e => setAction(e.target.value)}>
            <option value="">Any action</option>
            {actionOptions.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>

        <div className="tp-filter-status">
          <span>Showing {filtered.length} of {teamShots.length} shots</span>
          {filtersActive && <button type="button" onClick={resetFilters}>Reset</button>}
        </div>
      </section>

      <div className="tp-details-body" id="pdf-content">
        <section className="tp-panel tp-pitch-panel" aria-label="Shot map">
          <div className="tp-pitch-wrap" ref={pitchWrapRef}>
            <div className="tp-pitch" style={{ width: stageW, height: stageH }}>
              <Stage ref={stageRef} width={stageW} height={stageH} scaleX={pitchScale} scaleY={pitchScale}>
                {renderGAAPitch({
                  canvasSizeMain: canvas,
                  pitchColorState: 'var(--dark)',
                  lightStripeColorState: '#228B22',
                  darkStripeColorState: '#006400',
                  lineColorState: '#fff',
                  xScale, yScale
                })}
                {renderOneSidePitchShots({
                  shots: filtered,
                  colors: dynamic,
                  xScale, yScale,
                  onShotClick: setSelected,
                  halfLineX: halfX,
                  goalX,
                  goalY,
                  actionMapping
                })}
              </Stage>
              {filtered.length === 0 && (
                <div className="tp-pitch-empty" role="status">
                  <p>No shots match these filters</p>
                  <button type="button" onClick={resetFilters}>Reset filters</button>
                </div>
              )}
            </div>
          </div>
          <div className="tp-map-legend">
            {legend.map(l => (
              <span key={l.key}>
                <i style={{ background: l.fill, boxShadow: l.ring ? '0 0 0 2px #fff inset' : undefined }} />
                {l.label}
              </span>
            ))}
          </div>
        </section>

        <section className="tp-stats" aria-label={`${teamName} stats`}>
          <div className="tp-stats-head">
            <h3>{player || teamName} stats</h3>
            <span>{filtersActive ? 'Follows your filters' : 'All shots'} · {isPhone ? 'tap' : 'click'} a shot for details</span>
          </div>
          <div className="tp-tiles">
            {tiles.map(t => (
              <div key={t.label} className="tp-tile">
                <span className="tp-card-label">{t.label}</span>
                <span className={`tp-tile-value ${t.toneValue ? t.tone : ''}`}>{t.value}</span>
                <span className={`tp-card-sub ${t.toneValue ? '' : (t.tone || '')}`}>{t.sub}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {selected && (
        <Modal
          isOpen
          onRequestClose={() => setSelected(null)}
          className={`team-details-modal-content ${isPhone ? 'tp-sheet' : ''}`}
          overlayClassName={`team-details-modal-overlay ${isPhone ? 'tp-sheet-overlay' : ''}`}
          contentLabel="Shot details"
        >
          <h2 className="team-details-modal-title">Shot details</h2>
          {shotDetails()}
          <div className="team-details-modal-actions">
            <button className="StyledButton" style={{ background: 'var(--gray-light)' }} onClick={() => setSelected(null)}>
              Close
            </button>
          </div>
        </Modal>
      )}

      <SettingsModal
        isOpen={showSettings}
        onRequestClose={() => setShowSettings(false)}
        actionMapping={actionMapping}
        setActionMapping={setActionMapping}
        markerColors={markerColors}
        setMarkerColors={setMarkerColors}
        isPhone={isPhone}
      />
    </>
  );
}
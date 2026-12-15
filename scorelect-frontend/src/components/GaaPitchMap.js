// src/components/GaaPitchMap.js
// The half-pitch shot map used on the GAA Dashboard, shared so other pages
// (Opposition) draw exactly the same pitch, colours and markers.
import React, { useMemo } from 'react';
import { PITCH_H, HALF } from './gaaData';

export const MARKER_COLORS_KEY = 'gaaDashboard.markerColors';
export const DEFAULT_MARKER_COLORS = { point: '#3fd06a', goal: '#ffd700', miss: '#ff5a5a', blocked: '#ff9fd0' };
export const MARKER_LABELS = { point: 'Point', goal: 'Goal', miss: 'Miss', blocked: 'Blocked' };
const KIND_ORDER = { miss: 0, blocked: 1, point: 2, goal: 3 };

// The colours you picked on the GAA Dashboard (cog button), or the defaults
export function loadMarkerColors() {
  const pick = (v) => (v && typeof v === 'object' ? v.fill : v);
  try {
    const own = JSON.parse(localStorage.getItem(MARKER_COLORS_KEY) || 'null');
    const old = JSON.parse(localStorage.getItem('markerColors') || '{}');
    const src = own || old || {};
    return {
      point: pick(src.point) || DEFAULT_MARKER_COLORS.point,
      goal: pick(src.goal) || DEFAULT_MARKER_COLORS.goal,
      miss: pick(src.miss) || DEFAULT_MARKER_COLORS.miss,
      blocked: pick(src.blocked) || DEFAULT_MARKER_COLORS.blocked,
    };
  } catch {
    return { ...DEFAULT_MARKER_COLORS };
  }
}

// Half pitch drawn with the goal on the left; "vertical" turns it so the goal is at the top.
// Shots need fx/fy (from normaliseGames), kind and ev.
export function GaaPitchMap({ shots, colors, vertical = false, onShotClick, width, height, small = false, dotR, label = 'Shot map' }) {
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
      aria-label={label}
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

export function GaaPitchLegend({ colors, note, className = 'gd-legend' }) {
  return (
    <div className={className}>
      {['point', 'goal', 'miss', 'blocked'].map((k) => (
        <span key={k}><i style={{ background: colors[k] }} />{MARKER_LABELS[k]}</span>
      ))}
      <span><i className="gd-legend-placed" />Placed ball</span>
      {note && <span className="gd-legend-note">{note}</span>}
    </div>
  );
}
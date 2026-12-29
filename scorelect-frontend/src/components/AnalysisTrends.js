// src/components/AnalysisTrends.js
// The Trends tab on GAA Analysis: a chart and a list, match by match, for a team or one player.
// It gets the shots the page has already filtered and scored, so its numbers always match the totals above.
import React, { useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { groupStats, statsFor } from './gaaData';
import { matchKey, opponentOf } from './shotScoring';
import './AnalysisTrends.css';

// Each view compares an actual line (solid) with a second line (dashed)
const VIEWS = [
  { id: 'score', label: 'Score', lines: [['score', 'Score', '#a78bfa'], ['xScore', 'xScore (expected)', '#c9c6d6']] },
  { id: 'points', label: 'Points', lines: [['points', 'Points', '#60a5fa'], ['xPoints', 'xP (expected)', '#c9c6d6']] },
  { id: 'goals', label: 'Goals', lines: [['goals', 'Goals', '#4ade80'], ['xGoals', 'xG (expected)', '#c9c6d6']] },
  { id: 'shots', label: 'Shots', lines: [['totalShots', 'Shots', '#fbbf24'], ['scored', 'Scored', '#4ade80']] },
];

const signed = (n) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`;
const toneClass = (n) => (n > 0.05 ? 'at-up' : n < -0.05 ? 'at-down' : 'at-flat');
const day = (d, opts) => new Date(d).toLocaleDateString('en-IE', opts);

// Phone: only the first and last date, so they never run into each other
function MatchTick({ x, y, payload, rows, compact, endsOnly }) {
  const row = rows[payload.value];
  if (!row) return null;
  const last = payload.value === rows.length - 1;
  const label = row.matchDate
    ? day(row.matchDate, compact ? { day: 'numeric', month: 'numeric' } : { day: 'numeric', month: 'short' })
    : `G${payload.value + 1}`;
  let anchor = 'middle';
  if (endsOnly && rows.length > 1) anchor = last ? 'end' : 'start';
  return <text x={x} y={y + 14} textAnchor={anchor} fill="#aeabbe" fontSize={12}>{label}</text>;
}

function ChartTooltip({ active, payload, lines }) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0].payload;
  return (
    <div className="at-tooltip">
      <strong>v {row.opponent}</strong>
      <span>{row.matchDate ? day(row.matchDate, { day: 'numeric', month: 'short', year: 'numeric' }) : 'No date'}</span>
      {lines.map(([key, label]) => (
        <span key={key}>{label}: <b>{key.startsWith('x') ? row[key].toFixed(1) : row[key]}</b></span>
      ))}
    </div>
  );
}

export default function AnalysisTrends({ shots, team, player, isPhone, onAllPlayers }) {
  const [viewId, setViewId] = useState('score');
  const { lines } = VIEWS.find((v) => v.id === viewId);

  // One row per match, oldest first
  const rows = useMemo(() => [...groupStats(shots, matchKey).entries()]
    .map(([key, list]) => ({
      key,
      matchDate: list[0].matchDate,
      opponent: opponentOf(list[0].gameName, team),
      ...statsFor(list),
    }))
    .sort((a, b) => {
      if (!a.matchDate || !b.matchDate) return (a.matchDate ? 0 : 1) - (b.matchDate ? 0 : 1);
      return new Date(a.matchDate) - new Date(b.matchDate);
    })
    .map((r, index) => ({ ...r, index })), [shots, team]);

  return (
    <>
      <div className="at-head">
        <h2>{player || team}</h2>
        <span>{player ? `${team}, ` : ''}{rows.length} {rows.length === 1 ? 'game' : 'games'}</span>
        {player && <button type="button" className="at-link" onClick={onAllPlayers}>Show all of {team}</button>}
      </div>

      <div className="at-body">
        <section className="at-card" aria-label="Chart by match">
          <div className="at-card-head">
            <h3>By match</h3>
            <div className="at-seg" role="group" aria-label="What to plot">
              {VIEWS.map((v) => (
                <button key={v.id} type="button" aria-pressed={v.id === viewId} onClick={() => setViewId(v.id)}>{v.label}</button>
              ))}
            </div>
          </div>
          <ResponsiveContainer width="100%" height={isPhone ? 240 : 360}>
            <LineChart data={rows} margin={{ top: 12, right: 20, left: isPhone ? -20 : -6, bottom: 4 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.08)" vertical={false} />
              <XAxis
                dataKey="index"
                interval={0}
                ticks={isPhone ? [...new Set([0, rows.length - 1])] : undefined}
                tickLine={false}
                axisLine={{ stroke: 'rgba(255,255,255,0.15)' }}
                height={26}
                tick={<MatchTick rows={rows} compact={!isPhone && rows.length > 14} endsOnly={isPhone} />}
              />
              <YAxis stroke="#aeabbe" tickLine={false} axisLine={false} allowDecimals={false} width={44} fontSize={12} />
              <Tooltip content={<ChartTooltip lines={lines} />} cursor={{ stroke: 'rgba(167,139,250,0.35)' }} />
              {lines.map(([key, label, colour], i) => (
                <Line
                  key={key}
                  type="linear"
                  dataKey={key}
                  name={label}
                  stroke={colour}
                  strokeWidth={i ? 2.5 : 3}
                  strokeDasharray={i ? '7 6' : undefined}
                  dot={i ? false : { r: 4, strokeWidth: 0, fill: colour }}
                  activeDot={{ r: 6 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
          <div className="at-legend">
            {lines.map(([key, label, colour], i) => (
              <span key={key}><i className={i ? 'is-dashed' : ''} style={{ borderColor: colour }} />{label}</span>
            ))}
            {isPhone && <span>Tap the chart to see each match</span>}
          </div>
        </section>

        {isPhone ? (
          <section className="at-matches" aria-label="Matches">
            <h3>Matches</h3>
            {[...rows].reverse().map((r) => (
              <div key={r.key} className="at-match">
                <div>
                  <strong>v {r.opponent}</strong>
                  <span>{r.matchDate ? `${day(r.matchDate, { day: 'numeric', month: 'short' })}, ` : ''}{r.totalShots} shots, {r.accuracy.toFixed(0)}%</span>
                </div>
                <div>
                  <b>{r.score}</b>
                  <span className={toneClass(r.diff)}>{signed(r.diff)} vs {r.xScore.toFixed(1)}</span>
                </div>
              </div>
            ))}
          </section>
        ) : (
          <section className="at-card" aria-label="Matches">
            <div className="at-card-head"><h3>Matches</h3></div>
            <div className="at-scroll">
              <table className="at-table">
                <thead><tr><th scope="col">Match</th><th scope="col">Shots</th><th scope="col">Score</th><th scope="col">xScore</th><th scope="col">Diff</th><th scope="col">Acc.</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key}>
                      <th scope="row">v {r.opponent}<small>{r.matchDate ? day(r.matchDate, { day: 'numeric', month: 'short', year: 'numeric' }) : 'No date'}</small></th>
                      <td>{r.totalShots}</td>
                      <td className="is-strong">{r.score}</td>
                      <td className="is-muted">{r.xScore.toFixed(1)}</td>
                      <td className={toneClass(r.diff)}>{signed(r.diff)}</td>
                      <td>{r.accuracy.toFixed(0)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </>
  );
}
AnalysisTrends.propTypes = {
  shots: PropTypes.arrayOf(PropTypes.object).isRequired,
  team: PropTypes.string.isRequired,
  player: PropTypes.string,
  isPhone: PropTypes.bool,
  onAllPlayers: PropTypes.func.isRequired,
};
AnalysisTrends.defaultProps = { player: '', isPhone: false };

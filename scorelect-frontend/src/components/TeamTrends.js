// src/components/TeamTrends.js
// Match-by-match trends for a team or one player.
// Numbers use the same rules as Player Data (components/shotScoring.js).
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { useCalibrationModel } from './Model2026';
import {
  evaluateShot, emptyTotals, addToTotals, finishTotals, totalsFor,
  matchKey, playerNameOf, teamOf, matchesYear, matchesShotType,
  opponentOf, resolveSource, loadShots,
} from './shotScoring';
import useIsPhone from './useIsPhone';
import './TeamPages.css';

// Each view compares an actual line (solid) with its expected line (dashed)
const VIEWS = [
  { id: 'score', label: 'Score vs xScore', short: 'Score', lines: [
    { key: 'score', label: 'Score', colour: '#a78bfa' },
    { key: 'xScore', label: 'xScore (expected)', colour: '#9a9ab8', dashed: true },
  ] },
  { id: 'points', label: 'Points vs xP', short: 'Points', lines: [
    { key: 'points', label: 'Points', colour: '#60a5fa' },
    { key: 'xPoints', label: 'xP (expected)', colour: '#9a9ab8', dashed: true },
  ] },
  { id: 'goals', label: 'Goals vs xG', short: 'Goals', lines: [
    { key: 'goals', label: 'Goals', colour: '#4ade80' },
    { key: 'xGoals', label: 'xG (expected)', colour: '#9a9ab8', dashed: true },
  ] },
  { id: 'shots', label: 'Shots', short: 'Shots', lines: [
    { key: 'totalShots', label: 'Shots', colour: '#fbbf24' },
    { key: 'scored', label: 'Scored', colour: '#4ade80' },
    { key: 'misses', label: 'Misses', colour: '#ff6b6b', dashed: true },
  ] },
];

const SHOT_TYPE_LABEL = { play: 'From play', placed: 'Placed balls' };

const signed = (n, d = 1) => `${n > 0 ? '+' : ''}${n.toFixed(d)}`;
const tone = (n) => (n > 0.05 ? 'up' : n < -0.05 ? 'down' : 'flat');

function ChevronLeft() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="m15 6-6 6 6 6" />
    </svg>
  );
}

// X-axis label: just the match date (the opponent is in the tooltip and the match list)
function MatchTick({ x, y, payload, rows, compact }) {
  const row = rows[payload.index];
  if (!row) return null;
  const label = row.matchDate
    ? new Date(row.matchDate).toLocaleDateString('en-IE', compact ? { day: 'numeric', month: 'numeric' } : { day: 'numeric', month: 'short' })
    : `G${payload.index + 1}`;
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} y={0} dy={14} textAnchor="middle" fill="#a1a1aa" fontSize={compact ? 10 : 12}>{label}</text>
    </g>
  );
}

function ChartTooltip({ active, payload, view }) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0].payload;
  return (
    <div className="tp-tooltip">
      <strong>v {row.opponent}</strong>
      <span>{row.dateLabel || 'No date'} · {row.totalShots} shots</span>
      {view.lines.map(l => (
        <span key={l.key} className="tp-tooltip-row">
          <i style={{ background: l.colour }} />{l.label}: <b>{Number(row[l.key]).toFixed(l.key.startsWith('x') ? 1 : 0)}</b>
        </span>
      ))}
    </div>
  );
}

export default function TeamTrends() {
  const { state, key: locationKey } = useLocation();
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const { calibrationModel } = useCalibrationModel();

  const [allShots, setAllShots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedTeam, setSelectedTeam] = useState(state?.teamName || '');
  const [selectedPlayer, setSelectedPlayer] = useState(state?.playerName || '');
  const [viewId, setViewId] = useState('score');
  // Player Data's year / shot-type filters come across so the totals match its row
  const [year, setYear] = useState(state?.year || 'All');
  const [shotType, setShotType] = useState(state?.shotType || 'all');

  const passedUserId = state?.userId || null;
  const passedGameIds = state?.gameIds || null;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const src = await resolveSource({ userId: passedUserId, gameIds: passedGameIds });
        const shots = await loadShots(src.userId, src.gameIds);
        if (!cancelled) setAllShots(shots);
      } catch (e) {
        if (!cancelled) setError(e.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [passedUserId, passedGameIds]);

  const teams = useMemo(() => {
    const set = new Set();
    allShots.forEach(s => set.add(teamOf(s)));
    return Array.from(set).sort();
  }, [allShots]);

  useEffect(() => {
    if (!selectedTeam && teams.length) setSelectedTeam(teams[0]);
  }, [teams, selectedTeam]);

  // Shots for this team (and player), after Player Data's filters
  const teamShots = useMemo(
    () => allShots.filter(s => teamOf(s) === selectedTeam && matchesYear(s, year) && matchesShotType(s, shotType)),
    [allShots, selectedTeam, year, shotType]
  );

  const players = useMemo(() => {
    const set = new Set();
    teamShots.forEach(s => {
      const name = String(s.playerName ?? '').trim();
      if (name) set.add(name);
    });
    return Array.from(set).sort();
  }, [teamShots]);

  const shots = useMemo(
    () => (selectedPlayer ? teamShots.filter(s => playerNameOf(s) === selectedPlayer) : teamShots),
    [teamShots, selectedPlayer]
  );

  const totals = useMemo(() => totalsFor(shots, calibrationModel), [shots, calibrationModel]);

  // One row per match, oldest first
  const rows = useMemo(() => {
    const byMatch = {};
    shots.forEach(s => {
      const k = matchKey(s);
      if (!byMatch[k]) {
        byMatch[k] = {
          key: k,
          matchDate: s.matchDate || null,
          dateLabel: s.matchDate
            ? new Date(s.matchDate).toLocaleDateString('en-IE', { day: 'numeric', month: 'short' })
            : '',
          opponent: opponentOf(s.gameName, selectedTeam),
          totals: emptyTotals(),
        };
      }
      addToTotals(byMatch[k].totals, evaluateShot(s, calibrationModel));
    });
    return Object.values(byMatch)
      .map(r => ({ ...r, ...finishTotals(r.totals, 1) }))
      .sort((a, b) => {
        if (!a.matchDate) return 1;
        if (!b.matchDate) return -1;
        return new Date(a.matchDate) - new Date(b.matchDate);
      })
      .map((r, index) => ({ ...r, index }));
  }, [shots, selectedTeam, calibrationModel]);

  const view = VIEWS.find(v => v.id === viewId) || VIEWS[0];

  const goBack = () => {
    if (locationKey && locationKey !== 'default') navigate(-1);
    else navigate('/player-data-gaa');
  };

  const filtersActive = year !== 'All' || shotType !== 'all';
  const filterText = [year !== 'All' ? year : null, shotType !== 'all' ? SHOT_TYPE_LABEL[shotType] : null].filter(Boolean).join(' · ');

  const page = (children) => (
    <div className={`tp-page ${isPhone ? 'is-phone' : ''}`}>{children}</div>
  );

  if (loading) return page(<div className="tp-loading"><div className="tp-spinner" /><p>Loading trend data…</p></div>);
  if (error) return page(<div className="tp-error">{error}</div>);

  const title = selectedPlayer || selectedTeam || 'Team';
  const subtitle = `${selectedPlayer ? `${selectedTeam} · ` : ''}${totals.games} ${totals.games === 1 ? 'game' : 'games'} · trends by match`;

  const cards = [
    { label: 'Score', value: totals.score, sub: `${signed(totals.diff)} vs xScore${isPhone ? '' : ` ${totals.xScore.toFixed(1)}`}`, tone: tone(totals.diff) },
    { label: 'Points', value: totals.points, sub: `${signed(totals.points - totals.xPoints)} vs xP${isPhone ? '' : ` ${totals.xPoints.toFixed(1)}`}`, tone: tone(totals.points - totals.xPoints) },
    { label: 'Goals', value: totals.goals, sub: `${signed(totals.goals - totals.xGoals)} vs xG${isPhone ? '' : ` ${totals.xGoals.toFixed(1)}`}`, tone: tone(totals.goals - totals.xGoals) },
    { label: 'Shots', value: totals.totalShots, sub: isPhone
      ? `${totals.accuracy.toFixed(0)}% accuracy`
      : `${(totals.totalShots / (totals.games || 1)).toFixed(1)} per game · ${totals.accuracy.toFixed(0)}% accuracy` },
  ];

  const matchList = isPhone ? [...rows].reverse() : rows;

  return page(
    <>
      <header className="tp-head">
        <div className="tp-head-main">
          <button type="button" className="tp-back" onClick={goBack}><ChevronLeft />Player Data</button>
          <h1>{title} <span>{subtitle}</span></h1>
        </div>
        <div className="tp-selects">
          <label className="tp-field">
            <span>Team</span>
            <select value={selectedTeam} onChange={e => { setSelectedTeam(e.target.value); setSelectedPlayer(''); }}>
              {teams.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label className="tp-field">
            <span>Player</span>
            <select value={selectedPlayer} onChange={e => setSelectedPlayer(e.target.value)} disabled={players.length === 0}>
              <option value="">All players</option>
              {players.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
        </div>
      </header>

      {filtersActive && (
        <div className="tp-note" role="status">
          <span>Same filters as Player Data: <b>{filterText}</b></span>
          <button type="button" onClick={() => { setYear('All'); setShotType('all'); }}>Show all shots</button>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="tp-error">No matches found for this {selectedPlayer ? 'player' : 'team'}.</div>
      ) : (
        <>
          <section className="tp-cards" aria-label="Totals">
            {cards.map(c => (
              <div key={c.label} className="tp-card">
                <span className="tp-card-label">{c.label}</span>
                <span className="tp-card-value">{c.value}</span>
                <span className={`tp-card-sub ${c.tone || ''}`}>{c.sub}</span>
              </div>
            ))}
          </section>

          <div className="tp-trend-body">
            <section className="tp-panel tp-chart" aria-label="Chart by match">
              <div className="tp-panel-head">
                {!isPhone && <h3>By match</h3>}
                <div className={isPhone ? 'tp-chips' : 'tp-seg'} role="group" aria-label="What to plot">
                  {VIEWS.map(v => (
                    <button key={v.id} type="button" className={viewId === v.id ? 'active' : ''} onClick={() => setViewId(v.id)}>
                      {isPhone ? v.short : v.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="tp-chart-box">
                <ResponsiveContainer width="100%" height={isPhone ? 230 : 380}>
                  <LineChart data={rows} margin={{ top: 12, right: isPhone ? 10 : 20, left: isPhone ? -22 : -6, bottom: 4 }}>
                    <CartesianGrid stroke="rgba(255,255,255,0.08)" vertical={false} />
                    <XAxis
                      dataKey="index"
                      interval={isPhone ? 'preserveStartEnd' : 0}
                      minTickGap={isPhone ? 6 : 4}
                      tickLine={false}
                      axisLine={{ stroke: 'rgba(255,255,255,0.15)' }}
                      height={26}
                      tick={<MatchTick rows={rows} compact={isPhone} />}
                    />
                    <YAxis stroke="#8a8a96" tickLine={false} axisLine={false} allowDecimals={false} width={44} fontSize={12} />
                    <Tooltip content={<ChartTooltip view={view} />} cursor={{ stroke: 'rgba(167,139,250,0.35)' }} />
                    {view.lines.map(l => (
                      <Line
                        key={l.key}
                        type="monotone"
                        dataKey={l.key}
                        name={l.label}
                        stroke={l.colour}
                        strokeWidth={l.dashed ? 2.5 : 3}
                        strokeDasharray={l.dashed ? '7 6' : undefined}
                        dot={l.dashed ? false : { r: 4, strokeWidth: 2, stroke: '#1a1a2e' }}
                        activeDot={{ r: 6 }}
                        isAnimationActive={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div className="tp-legend">
                {view.lines.map(l => (
                  <span key={l.key}>
                    <i className={l.dashed ? 'is-dashed' : ''} style={l.dashed ? { borderColor: l.colour } : { background: l.colour }} />
                    {l.label}
                  </span>
                ))}
              </div>
            </section>

            {isPhone ? (
              <section className="tp-matches" aria-label="Matches">
                <span className="tp-section-label">Matches · newest first</span>
                {matchList.map(r => (
                  <div key={r.key} className="tp-match-card">
                    <span className="tp-match-who">
                      <strong>v {r.opponent}</strong>
                      <span>{r.dateLabel ? `${r.dateLabel} · ` : ''}{r.totalShots} shots</span>
                    </span>
                    <span className="tp-match-score">
                      <b>{r.score}</b>
                      <span className={`tp-chip ${tone(r.diff)}`}>{signed(r.diff)} vs {r.xScore.toFixed(1)}</span>
                    </span>
                  </div>
                ))}
              </section>
            ) : (
              <section className="tp-panel tp-table" aria-label="Matches">
                <table>
                  <thead>
                    <tr><th>Match</th><th>Shots</th><th>Score</th><th>xScore</th><th>Diff</th><th>Acc.</th></tr>
                  </thead>
                  <tbody>
                    {matchList.map(r => (
                      <tr key={r.key}>
                        <td className="tp-td-match"><strong>v {r.opponent}</strong><span>{r.matchDate ? new Date(r.matchDate).toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric' }) : 'No date'}</span></td>
                        <td>{r.totalShots}</td>
                        <td className="tp-strong">{r.score}</td>
                        <td className="tp-muted">{r.xScore.toFixed(1)}</td>
                        <td><span className={`tp-chip ${tone(r.diff)}`}>{signed(r.diff)}</span></td>
                        <td>{r.accuracy.toFixed(0)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
          </div>
        </>
      )}
    </>
  );
}
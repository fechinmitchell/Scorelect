// src/Testing.js
// Testing: strength and fitness tests for the squad, laptop and phone.
// - /testing                     squad results for one test (?test=<id> picks the test)
// - /testing?player=<id>         one player's trends
// - /testing?view=record         enter results for the whole squad on one date
// - /testing?view=test           add a test (&test=<id> edits one)
// - /testing?view=players        add and remove players
// - /testing?view=submit         a player sends in their own result, for an analyst to approve
// Only the club's owner and analysts can change anything. Players and coaches can look.
// Submitting needs TESTING_IN_FIREBASE (see TestingData.js).
// Saving and all the sums are in TestingData.js.
// People who aren't in a club yet, and have nothing saved, see made-up results (exampleTesting.js) they can't change.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import useIsPhone from './components/useIsPhone';
import {
  EMPTY, GROUPS, MEASURES, TESTING_IN_FIREBASE, approveSubmission, bestOf, dayNumber, declineSubmission, describeChange,
  formatAverage, formatValue, guessPlayer, isBetter, loadFromBrowser, loadSubmissions, loadTesting, monthsAgo, newId,
  parseValue, playerResults, removeSubmission, saveTesting, showDate, squadAverages, submitResult, testDetail, testLabel,
  testResults, today, usualBetter,
} from './TestingData';
import { useClub } from './components/ClubContext';
import { EXAMPLE_TESTING } from './exampleTesting';
import './Testing.css';
import './TestingSubmissions.css';
import './components/ClubCode.css';

/* ============================== small pieces ============================== */
function Change({ test, from, to }) {
  const c = describeChange(test, from, to);
  return <span className={`sft-change is-${c.tone}`}>{c.text}</span>;
}

function Choice({ label, options, value, onChange, disabled, help }) {
  return (
    <div className="sft-field" role="group" aria-label={label}>
      <span className="sft-label">{label}</span>
      <div className="sft-choices">
        {options.map((o) => (
          <button key={o.value} type="button" className={o.value === value ? 'is-on' : ''} aria-pressed={o.value === value} disabled={disabled} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
      {help && <span className="sft-help">{help}</span>}
    </div>
  );
}

function TestSelect({ tests, value, onChange }) {
  return (
    <label className="sft-field">
      <span className="sft-label">Test</span>
      <select className="sft-input" value={value} onChange={(e) => onChange(e.target.value)}>
        {Object.entries(GROUPS).map(([key, g]) => {
          const list = tests.filter((t) => t.group === key);
          return list.length > 0 && (
            <optgroup key={key} label={g.label}>
              {list.map((t) => <option key={t.id} value={t.id}>{testLabel(t)}</option>)}
            </optgroup>
          );
        })}
      </select>
    </label>
  );
}

function Empty({ title, text, button, onClick }) {
  return (
    <section className="sft-card sft-empty">
      <h2>{title}</h2>
      <p>{text}</p>
      {button && <button type="button" className="sft-btn is-primary" onClick={onClick}>{button}</button>}
    </section>
  );
}

// Asks once more before deleting, without a browser pop-up
function ConfirmDelete({ label, question, onDelete }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="sft-link is-danger" onClick={() => setAsking(true)}>{label}</button>;
  return (
    <div className="sft-confirm" role="alert">
      <span>{question}</span>
      <button type="button" className="sft-btn is-danger" onClick={onDelete}>Delete</button>
      <button type="button" className="sft-btn" onClick={() => setAsking(false)}>Keep</button>
    </div>
  );
}

/* ============================== charts ============================== */
function axisTicks(test, values) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || Math.max(Math.abs(high) * 0.1, 1);
  const rough = span / 3;
  let step;
  if (test.unit === 'min:sec') {
    step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => s >= rough) || 1200;
  } else {
    const power = 10 ** Math.floor(Math.log10(rough));
    step = [1, 2, 5, 10].map((s) => s * power).find((s) => s >= rough * 0.999);
    if (test.unit === 'reps') step = Math.max(1, step);
  }
  const start = Math.max(0, Math.floor(low / step + 1e-9));
  const end = Math.max(start + 1, Math.ceil(high / step - 1e-9));
  return Array.from({ length: end - start + 1 }, (_, i) => (start + i) * step);
}

// Up is always better, so tests where lower is better are drawn upside down.
// `squad` is optional and drawn as a dashed line.
function TrendChart({ test, points, name, squad = [], isPhone, format = formatValue }) {
  const [active, setActive] = useState(null);
  const compare = squad.length > 0;
  const w = isPhone ? 326 : compare ? 600 : 860;
  const h = isPhone ? 210 : compare ? 270 : 250;
  const font = isPhone ? 12 : 13;
  const box = { left: 52, right: w - (compare ? 86 : 28), top: 28, bottom: h - 30 };

  const all = [...points, ...squad];
  const ticks = axisTicks(test, all.map((p) => p.value));
  const lowTick = ticks[0];
  const highTick = ticks[ticks.length - 1];
  const firstDay = Math.min(...all.map((p) => dayNumber(p.date)));
  const lastDay = Math.max(...all.map((p) => dayNumber(p.date)));
  const x = (date) => (firstDay === lastDay
    ? (box.left + box.right) / 2
    : box.left + 16 + ((box.right - box.left - 16) * (dayNumber(date) - firstDay)) / (lastDay - firstDay));
  const y = (v) => {
    const up = (v - lowTick) / (highTick - lowTick);
    return box.top + (box.bottom - box.top) * (test.better === 'lower' ? up : 1 - up);
  };
  const line = (list) => list.map((p) => `${x(p.date).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');

  // Date labels: always the newest, then as many older ones as fit
  const dates = [...new Set(all.map((p) => p.date))].sort();
  const manyYears = dates[0].slice(0, 4) !== dates[dates.length - 1].slice(0, 4);
  const gap = manyYears ? 84 : 54;
  const shownDates = dates.reduceRight((kept, d) => (kept.length === 0 || x(kept[0]) - x(d) >= gap ? [d, ...kept] : kept), []);

  const last = points[points.length - 1];
  const lastSquad = squad[squad.length - 1];
  // Keep the two names apart when the lines finish close together
  let nameY = last ? y(last.value) + 4 : 0;
  let squadY = lastSquad ? y(lastSquad.value) + 4 : 0;
  if (compare && last && Math.abs(nameY - squadY) < 16) {
    const middle = (nameY + squadY) / 2;
    const nameOnTop = nameY <= squadY;
    nameY = middle + (nameOnTop ? -8 : 8);
    squadY = middle + (nameOnTop ? 8 : -8);
  }
  const labelAll = !compare && points.length <= (isPhone ? 5 : 10);
  const tip = active !== null ? points[active] : null;

  return (
    <svg className="sft-chart" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${name}, ${testLabel(test)}: ${points.map((p) => `${showDate(p.date)} ${format(test, p.value)}`).join(', ')}`} onMouseLeave={() => setActive(null)}>
      {ticks.map((t) => (
        <g key={t}>
          <path d={`M${box.left} ${y(t)}H${box.right + 12}`} stroke="rgba(255,255,255,.08)" />
          <text x={box.left - 10} y={y(t) + 4} textAnchor="end" fontSize={font} fill="#a9a9b6">{formatValue(test, t, { unit: false })}</text>
        </g>
      ))}
      {shownDates.map((d) => (
        <text key={d} x={x(d)} y={h - 8} textAnchor="middle" fontSize={font} fill="#a9a9b6">{showDate(d, manyYears)}</text>
      ))}
      {compare && <polyline points={line(squad)} fill="none" stroke="#9a9ab8" strokeWidth="2" strokeDasharray="6 5" />}
      <polyline points={line(points)} fill="none" stroke="#a78bfa" strokeWidth="2.5" strokeLinejoin="round" />
      {points.map((p, i) => (
        <g key={p.date} onMouseEnter={() => setActive(i)} onClick={() => setActive(i)}>
          <circle cx={x(p.date)} cy={y(p.value)} r="16" fill="transparent" />
          <circle cx={x(p.date)} cy={y(p.value)} r={active === i ? 6.5 : 5} fill="#a78bfa" stroke="#1a1a2e" strokeWidth="2" />
          {labelAll && <text x={x(p.date)} y={y(p.value) - 12} textAnchor="middle" fontSize={font + 1} fontWeight="700" fill="#fff">{format(test, p.value, { unit: false })}</text>}
        </g>
      ))}
      {compare && last && (
        <>
          <text x={x(last.date) + 12} y={nameY} fontSize={font} fontWeight="700" fill="#fff">{name.length > 10 ? 'Player' : name}</text>
          <text x={x(lastSquad.date) + 12} y={squadY} fontSize={font} fill="#d4d4dc">Squad</text>
        </>
      )}
      {tip && !labelAll && (() => {
        const text = `${showDate(tip.date, false)}: ${format(test, tip.value)}`;
        const width = text.length * font * 0.58 + 18;
        const left = Math.min(Math.max(x(tip.date) - width / 2, 2), w - width - 2);
        const top = y(tip.value) > 48 ? y(tip.value) - 40 : y(tip.value) + 14;
        return (
          <g pointerEvents="none">
            <rect x={left} y={top} width={width} height="26" rx="7" fill="#0f0f1a" stroke="rgba(196,181,253,.5)" />
            <text x={left + width / 2} y={top + 17.5} textAnchor="middle" fontSize={font} fontWeight="600" fill="#fff">{text}</text>
          </g>
        );
      })()}
    </svg>
  );
}

function Spark({ test, results }) {
  if (results.length < 2) return null;
  const values = results.map((r) => r.value);
  const low = Math.min(...values);
  const range = Math.max(...values) - low;
  const pts = results.map((r, i) => {
    const up = range ? (r.value - low) / range : 0.5;
    return [4 + (i * 112) / (results.length - 1), 4 + 20 * (test.better === 'lower' ? up : 1 - up)];
  });
  const end = pts[pts.length - 1];
  return (
    <svg width="122" height="28" viewBox="0 0 122 28" aria-hidden="true" className="sft-spark">
      <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#a78bfa" strokeWidth="2" />
      <circle cx={end[0]} cy={end[1]} r="3.5" fill="#a78bfa" />
    </svg>
  );
}

const upIsBetter = (test) => {
  if (test.measure === 'time' && test.better === 'lower') return 'Faster times are at the top';
  return test.better === 'lower' ? 'Lower results are at the top' : 'Higher results are at the top';
};

/* ============================== squad ============================== */
function SquadView({ data, test, open, isPhone, readOnly }) {
  const results = testResults(data, test.id);
  const lastDate = results.length ? results[results.length - 1].date : null;

  const rows = data.players.map((p) => {
    const own = results.filter((r) => r.playerId === p.id);
    const latest = own[own.length - 1];
    return { player: p, own, latest, before: own[own.length - 2], current: Boolean(latest) && latest.date === lastDate };
  }).sort((a, b) => {
    if (a.current !== b.current) return a.current ? -1 : 1;
    if (!a.latest || !b.latest) return a.latest ? -1 : b.latest ? 1 : a.player.name.localeCompare(b.player.name);
    if (a.latest.value === b.latest.value) return a.player.name.localeCompare(b.player.name);
    return isBetter(test, a.latest.value, b.latest.value) ? -1 : 1;
  });

  if (!results.length) {
    return (
      <Empty title={testLabel(test)} text={readOnly ? 'No results yet.' : 'No results yet. Record the first set to start tracking your squad.'} button={readOnly ? null : 'Record results'} onClick={() => open({ view: 'record', test: test.id })} />
    );
  }

  const tested = rows.filter((r) => r.current);
  const compared = tested.filter((r) => r.before);
  const improved = compared.filter((r) => isBetter(test, r.latest.value, r.before.value));
  const averages = squadAverages(data, test.id);
  const tiles = [
    ['Squad average', formatAverage(test, averages[averages.length - 1].value), 'players tested that day'],
    [test.measure === 'time' && test.better === 'lower' ? 'Fastest' : 'Best', formatValue(test, tested[0].latest.value), tested[0].player.name],
    ['Improved', compared.length ? `${improved.length} of ${compared.length}` : 'None yet', compared.length ? 'since their last test' : 'needs a second test'],
    ['Tested', `${tested.length} of ${data.players.length}`, showDate(lastDate)],
  ];
  const status = (r) => {
    if (!r.latest) return <span className="sft-change is-same">No results</span>;
    if (!r.current) return <span className="sft-change is-same">{isPhone ? `Last tested ${showDate(r.latest.date, false)}` : 'Not tested'}</span>;
    return r.before ? <Change test={test} from={r.before.value} to={r.latest.value} /> : <span className="sft-change is-same">First test</span>;
  };

  return (
    <div className="sft-stack">
      <section className="sft-card">
        <div className="sft-card-head">
          <div>
            <h2>{test.name}</h2>
            <p>{testDetail(test)}</p>
            {test.notes && <p>{test.notes}</p>}
          </div>
          {!readOnly && <button type="button" className="sft-link" onClick={() => open({ view: 'test', test: test.id })}>Edit test</button>}
        </div>
        <div className="sft-tiles">
          {tiles.map(([label, value, note]) => (
            <div key={label}><span>{label}</span><strong>{value}</strong><span>{note}</span></div>
          ))}
        </div>
        <h3>Squad average over time</h3>
        <p className="sft-note">{upIsBetter(test)}</p>
        <TrendChart test={test} points={averages} name="Squad average" isPhone={isPhone} format={formatAverage} />
      </section>

      <section className="sft-card">
        <h3>Players</h3>
        {isPhone ? rows.map((r) => (
          <button key={r.player.id} type="button" className="sft-player" onClick={() => open({ player: r.player.id, test: test.id })}>
            <strong>{r.player.name}</strong>
            <span><b>{r.latest ? formatValue(test, r.latest.value) : '–'}</b>{status(r)}</span>
            <i aria-hidden="true">›</i>
          </button>
        )) : (
          <div className="sft-scroll">
            <table className="sft-table">
              <thead><tr><th scope="col">Player</th><th scope="col">Latest</th><th scope="col">Since last test</th><th scope="col">Personal best</th><th scope="col">Last tested</th><th scope="col">Trend</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.player.id}>
                    <th scope="row"><button type="button" className="sft-name" onClick={() => open({ player: r.player.id, test: test.id })}>{r.player.name}</button></th>
                    <td><b>{r.latest ? formatValue(test, r.latest.value) : '–'}</b></td>
                    <td>{status(r)}</td>
                    <td>{r.latest ? formatValue(test, bestOf(test, r.own.map((o) => o.value))) : '–'}</td>
                    <td>{r.latest ? showDate(r.latest.date) : '–'}</td>
                    <td><Spark test={test} results={r.own} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function TestList({ tests, current, open }) {
  return (
    <nav className="sft-card sft-tests" aria-label="Tests">
      {Object.entries(GROUPS).map(([key, g]) => {
        const list = tests.filter((t) => t.group === key);
        return list.length > 0 && (
          <div key={key}>
            <h2>{g.label}</h2>
            {list.map((t) => (
              <button key={t.id} type="button" className={t.id === current ? 'is-on' : ''} aria-current={t.id === current ? 'page' : undefined} onClick={() => open({ test: t.id })}>
                <strong>{t.name}</strong><span>{testDetail(t)}</span>
              </button>
            ))}
          </div>
        );
      })}
    </nav>
  );
}

/* ============================== one player ============================== */
function HistoryRow({ data, test, result, before, commit, isPhone }) {
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState('');
  const [date, setDate] = useState('');
  const [error, setError] = useState('');

  const start = () => {
    setTyped(formatValue(test, result.value, { unit: false }));
    setDate(result.date);
    setError('');
    setEditing(true);
  };
  const save = async () => {
    const parsed = parseValue(test, typed);
    if (parsed.error) { setError(parsed.error); return; }
    if (!date || date > today()) { setError('Choose a date that is not in the future'); return; }
    if (data.results.some((r) => r.id !== result.id && r.testId === test.id && r.playerId === result.playerId && r.date === date)) {
      setError('There is already a result on that date');
      return;
    }
    if (await commit({ ...data, results: data.results.map((r) => (r.id === result.id ? { ...r, value: parsed.value, date } : r)) })) setEditing(false);
  };

  if (editing) {
    return (
      <tr>
        <td colSpan="4">
          <div className="sft-edit">
            <input className="sft-input" type="date" aria-label="Date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
            <input className="sft-input" aria-label="Result" value={typed} onChange={(e) => setTyped(e.target.value)} />
            <button type="button" className="sft-btn is-primary" onClick={save}>Save</button>
            <button type="button" className="sft-btn" onClick={() => setEditing(false)}>Cancel</button>
            <ConfirmDelete label="Delete result" question="Delete this result?" onDelete={() => commit({ ...data, results: data.results.filter((r) => r.id !== result.id) })} />
          </div>
          {error && <p className="sft-error" role="alert">{error}</p>}
        </td>
      </tr>
    );
  }
  return (
    <tr>
      <th scope="row">{showDate(result.date, !isPhone)}</th>
      <td>{formatValue(test, result.value)}</td>
      <td>{before ? <Change test={test} from={before.value} to={result.value} /> : <span className="sft-change is-same">First test</span>}</td>
      <td className="is-right">{commit && <button type="button" className="sft-link" onClick={start} aria-label={`Edit ${showDate(result.date)} result`}>Edit</button>}</td>
    </tr>
  );
}

function PlayerCard({ data, test, player, inRange, commit, isPhone }) {
  const all = playerResults(data, test.id, player.id);
  const shown = all.filter((r) => inRange(r.date));
  const squad = squadAverages(data, test.id).filter((a) => inRange(a.date));
  const first = shown[0];
  const last = shown[shown.length - 1];
  const change = shown.length > 1 ? describeChange(test, first.value, last.value) : null;
  return (
    <section className="sft-card">
      <div className="sft-card-head">
        <div><h2>{test.name}</h2><p>{testDetail(test)}</p></div>
        {last && (
          <div className="sft-latest">
            <strong>{formatValue(test, last.value)}</strong>
            {change && <span className={`sft-change is-${change.tone}`}>{change.text} since {showDate(first.date, false)}</span>}
          </div>
        )}
      </div>
      {!last ? <p className="sft-note">No results in these dates.</p> : (
        <>
          <TrendChart test={test} points={shown} squad={squad} name={player.name} isPhone={isPhone} />
          <p className="sft-note">Dashed line: squad average. {upIsBetter(test)}.</p>
          <table className="sft-table is-history">
            <thead><tr><th scope="col">Date</th><th scope="col">Result</th><th scope="col">Change</th><th scope="col"><span className="sft-hidden">Edit</span></th></tr></thead>
            <tbody>
              {[...shown].reverse().map((r) => (
                <HistoryRow key={r.id} data={data} test={test} result={r} before={all[all.indexOf(r) - 1]} commit={commit} isPhone={isPhone} />
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

function PlayerView({ data, player, testId, open, commit, isPhone }) {
  const [range, setRange] = useState('all');
  const taken = data.tests.filter((t) => data.results.some((r) => r.testId === t.id && r.playerId === player.id));
  const main = taken.find((t) => t.id === testId) || taken[0];
  // Show a strength test beside a fitness test when the player has both
  const second = main && (taken.find((t) => t.group !== main.group) || taken.find((t) => t.id !== main.id));
  const others = taken.filter((t) => t !== main && t !== second);
  const years = [...new Set(data.results.filter((r) => r.playerId === player.id).map((r) => r.date.slice(0, 4)))].sort().reverse();
  const sixMonths = monthsAgo(6);
  const inRange = (date) => range === 'all' || (range === '6m' ? date >= sixMonths : date.startsWith(range));

  return (
    <>
      <header className="sft-head">
        <div className="sft-title">
          <button type="button" className="sft-link sft-back" onClick={() => open(testId ? { test: testId } : {})}>← Testing</button>
          <h1>{player.name}</h1>
        </div>
        <label className="sft-field"><span className="sft-label">Player</span>
          <select className="sft-input" value={player.id} onChange={(e) => open({ player: e.target.value, ...(main ? { test: main.id } : {}) })}>
            {data.players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="sft-field"><span className="sft-label">Dates</span>
          <select className="sft-input" value={range} onChange={(e) => setRange(e.target.value)}>
            <option value="all">All dates</option>
            <option value="6m">Last 6 months</option>
            {years.map((yr) => <option key={yr} value={yr}>{yr}</option>)}
          </select>
        </label>
      </header>
      {!main ? (
        <Empty title="No results yet" text={`${player.name} has no test results.`} button={commit ? 'Record results' : null} onClick={() => open({ view: 'record' })} />
      ) : (
        <>
          <div className={`sft-pair ${second ? '' : 'is-single'}`}>
            {[main, second].filter(Boolean).map((t) => (
              <PlayerCard key={`${t.id}-${player.id}`} data={data} test={t} player={player} inRange={inRange} commit={commit} isPhone={isPhone} />
            ))}
          </div>
          {others.length > 0 && (
            <section>
              <h2 className="sft-section">Other tests</h2>
              <div className="sft-others">
                {others.map((t) => {
                  const own = playerResults(data, t.id, player.id);
                  const latest = own[own.length - 1];
                  const before = own[own.length - 2];
                  return (
                    <button key={t.id} type="button" onClick={() => open({ player: player.id, test: t.id })}>
                      <span>{testLabel(t)}</span><strong>{formatValue(t, latest.value)}</strong>
                      {before ? <Change test={t} from={before.value} to={latest.value} /> : <span className="sft-change is-same">First test</span>}
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}

/* ============================== record results ============================== */
function RecordView({ data, startTest, open, commit, isPhone }) {
  const [testId, setTestId] = useState(startTest.id);
  const [date, setDate] = useState(today());
  const [typed, setTyped] = useState({}); // only the players you have changed
  const [saving, setSaving] = useState(false);
  const inputs = useRef([]);
  const test = data.tests.find((t) => t.id === testId) || startTest;

  // Keep what was typed when the date changes, but forget cleared boxes, so nothing saved on the new date is deleted by accident
  const changeDate = (next) => {
    setDate(next);
    setTyped((t) => Object.fromEntries(Object.entries(t).filter(([, text]) => text.trim() !== '')));
  };

  const rows = data.players.map((p) => {
    const own = playerResults(data, test.id, p.id);
    const saved = own.find((r) => r.date === date);
    const earlier = own.filter((r) => r.date < date);
    const before = earlier[earlier.length - 1];
    const savedText = saved ? formatValue(test, saved.value, { unit: false }) : '';
    const text = typed[p.id] ?? savedText;
    const parsed = text.trim() === '' ? {} : parseValue(test, text);
    const changed = text.trim() !== savedText && !(saved && parsed.value === saved.value);
    const best = parsed.value !== undefined && own.some((r) => r !== saved)
      && own.every((r) => r === saved || isBetter(test, parsed.value, r.value));
    return { player: p, saved, before, text, parsed, changed, removing: changed && text.trim() === '' && Boolean(saved), best };
  });
  const changes = rows.filter((r) => r.changed);
  const hasErrors = rows.some((r) => r.parsed.error);
  const badDate = !date || date > today();
  const filled = rows.filter((r) => r.parsed.value !== undefined).length;

  const save = async () => {
    setSaving(true);
    let { results } = data;
    changes.forEach((r) => {
      results = results.filter((x) => x !== r.saved);
      if (!r.removing) results = [...results, { id: r.saved?.id || newId(), testId: test.id, playerId: r.player.id, date, value: r.parsed.value }];
    });
    const ok = await commit({ ...data, results });
    setSaving(false);
    if (ok) open({ test: test.id });
  };
  const tidyTime = (r) => {
    if (test.unit === 'min:sec' && r.parsed.value !== undefined) setTyped((t) => ({ ...t, [r.player.id]: formatValue(test, r.parsed.value) }));
  };
  const note = (r) => {
    if (r.parsed.error) return <span className="sft-error">{r.parsed.error}</span>;
    if (r.removing) return <span className="sft-error">Will be deleted</span>;
    if (r.parsed.value === undefined) return isPhone ? null : <span className="sft-change is-same">Not tested</span>;
    return (
      <>
        {r.before ? <Change test={test} from={r.before.value} to={r.parsed.value} /> : <span className="sft-change is-same">First test</span>}
        {r.best && <span className="sft-best">Personal best</span>}
        {r.saved && r.changed && <span className="sft-change is-same">Replaces {formatValue(test, r.saved.value)}</span>}
      </>
    );
  };
  const input = (r, i) => (
    <input
      ref={(el) => { inputs.current[i] = el; }}
      className={`sft-input sft-result ${r.parsed.error ? 'is-error' : ''}`}
      aria-label={`${r.player.name}, ${testLabel(test)}, in ${test.unit}`}
      aria-invalid={Boolean(r.parsed.error)}
      inputMode={test.unit === 'min:sec' || test.unit === 'reps' ? 'numeric' : 'decimal'}
      autoComplete="off"
      placeholder={test.unit === 'min:sec' ? '0:00' : ''}
      value={r.text}
      onChange={(e) => setTyped((t) => ({ ...t, [r.player.id]: e.target.value }))}
      onBlur={() => tidyTime(r)}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (inputs.current[i + 1] || e.currentTarget).focus(); } }}
    />
  );
  const last = (r) => (r.before ? formatValue(test, r.before.value) : 'None');

  return (
    <div className="sft-narrow">
      <header className="sft-title">
        <button type="button" className="sft-link sft-back" onClick={() => open({ test: test.id })}>← Testing</button>
        <h1>Record results</h1>
      </header>
      <section className="sft-card sft-when">
        <TestSelect tests={data.tests} value={test.id} onChange={(next) => { setTestId(next); setTyped({}); }} />
        <label className="sft-field"><span className="sft-label">Test date</span>
          <input className="sft-input" type="date" value={date} max={today()} onChange={(e) => changeDate(e.target.value)} />
          {badDate && <span className="sft-error">Choose a date that is not in the future</span>}
        </label>
      </section>
      <section className="sft-card">
        <p className="sft-intro">
          {test.unit === 'min:sec' && 'Type 453 for 4:53. '}Leave a player blank if they were not tested.
        </p>
        {isPhone ? rows.map((r, i) => (
          <div key={r.player.id} className="sft-entry">
            <div><strong>{r.player.name}</strong><span>Last: {last(r)}</span></div>
            <div className="sft-entry-note">{note(r)}</div>
            {input(r, i)}
          </div>
        )) : (
          <table className="sft-table">
            <thead><tr><th scope="col">Player</th><th scope="col">Last result</th><th scope="col">New result</th><th scope="col">Since last test</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.player.id}>
                  <th scope="row">{r.player.name}</th>
                  <td>{last(r)}</td>
                  <td><span className="sft-with-unit">{input(r, i)}{test.unit}</span></td>
                  <td><span className="sft-notes">{note(r)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <div className="sft-save">
        <span>{hasErrors ? 'Fix the results marked in red' : `${filled} of ${rows.length} players entered`}</span>
        <button type="button" className="sft-btn is-primary" disabled={saving || hasErrors || badDate || changes.length === 0} onClick={save}>
          {changes.length === 0 ? 'Save results' : `Save ${changes.length} ${changes.length === 1 ? 'result' : 'results'}`}
        </button>
      </div>
    </div>
  );
}

/* ============================== add or edit a test ============================== */
const BLANK_TEST = { group: 'strength', name: '', measure: 'weight', reps: 3, unit: 'kg', better: 'higher', notes: '' };

function TestForm({ data, editing, open, commit }) {
  const [form, setForm] = useState(editing ? { ...BLANK_TEST, ...editing } : BLANK_TEST);
  const [otherReps, setOtherReps] = useState(![1, 3, 5].includes(form.reps));
  const [error, setError] = useState('');
  const count = editing ? data.results.filter((r) => r.testId === editing.id).length : 0;
  const locked = count > 0;
  const set = (change) => { setForm((f) => ({ ...f, ...change })); setError(''); };
  const setMeasure = (group, measure) => set({ group, measure, unit: MEASURES[measure].units[0], better: usualBetter(group, measure) });

  const save = async (e) => {
    e.preventDefault();
    const name = form.name.trim();
    const reps = form.measure === 'weight' ? Number(form.reps) : null;
    if (!name) { setError('Enter a name for the test'); return; }
    if (form.measure === 'weight' && !(Number.isInteger(reps) && reps >= 1 && reps <= 50)) { setError('Enter a rep max from 1 to 50'); return; }
    const next = { ...form, name, reps, notes: form.notes.trim(), id: editing ? editing.id : newId() };
    if (data.tests.some((t) => t.id !== next.id && testLabel(t).toLowerCase() === testLabel(next).toLowerCase())) {
      setError(`You already have a test called ${testLabel(next)}`);
      return;
    }
    const tests = editing ? data.tests.map((t) => (t.id === next.id ? next : t)) : [...data.tests, next];
    if (await commit({ ...data, tests })) open({ test: next.id });
  };
  const remove = async () => {
    if (await commit({
      ...data,
      tests: data.tests.filter((t) => t.id !== editing.id),
      results: data.results.filter((r) => r.testId !== editing.id),
    })) open({});
  };
  const units = MEASURES[form.measure].units;
  const cancel = () => open(editing ? { test: editing.id } : {});

  return (
    <form className="sft-narrow is-form" onSubmit={save} noValidate>
      <header className="sft-title">
        <button type="button" className="sft-link sft-back" onClick={cancel}>← Testing</button>
        <h1>{editing ? 'Edit test' : 'Add a test'}</h1>
      </header>
      {locked && <p className="sft-intro">This test has results, so you can change its name and notes but not how it is measured.</p>}
      <Choice label="Type of test" disabled={locked} value={form.group} options={Object.entries(GROUPS).map(([value, g]) => ({ value, label: g.label }))} onChange={(group) => setMeasure(group, GROUPS[group].measures[0])} />
      <label className="sft-field"><span className="sft-label">{form.group === 'strength' ? 'Exercise' : 'Test name'}</span>
        <input className="sft-input" value={form.name} maxLength={60} placeholder={form.group === 'strength' ? 'Bench press' : 'Bronco'} onChange={(e) => set({ name: e.target.value })} />
      </label>
      <Choice label="What do you record?" disabled={locked} value={form.measure} options={GROUPS[form.group].measures.map((m) => ({ value: m, label: MEASURES[m].label }))} onChange={(m) => setMeasure(form.group, m)} />
      {form.measure === 'weight' && (
        <Choice
          label="Rep max"
          disabled={locked}
          value={otherReps ? 'other' : form.reps}
          options={[{ value: 1, label: '1 rep' }, { value: 3, label: '3 rep' }, { value: 5, label: '5 rep' }, { value: 'other', label: 'Other' }]}
          onChange={(v) => { setOtherReps(v === 'other'); set({ reps: v === 'other' ? '' : v }); }}
          help={otherReps || !form.reps ? null : `The most a player can lift for ${form.reps} ${form.reps === 1 ? 'rep' : 'reps'}.`}
        />
      )}
      {form.measure === 'weight' && otherReps && (
        <label className="sft-field"><span className="sft-label">Number of reps</span>
          <input className="sft-input" inputMode="numeric" disabled={locked} value={form.reps} onChange={(e) => set({ reps: e.target.value })} />
        </label>
      )}
      {units.length > 1 && <Choice label={form.measure === 'time' ? 'Time format' : 'Unit'} disabled={locked} value={form.unit} options={units.map((u) => ({ value: u, label: u }))} onChange={(unit) => set({ unit })} />}
      <Choice
        label="Which result is better?"
        disabled={locked}
        value={form.better}
        options={[{ value: 'higher', label: 'Higher' }, { value: 'lower', label: 'Lower' }]}
        onChange={(better) => set({ better })}
        help={form.measure === 'time' ? (form.better === 'lower' ? 'A faster time counts as an improvement.' : 'A longer time counts as an improvement.') : null}
      />
      <label className="sft-field"><span className="sft-label">How it is run (optional)</span>
        <input className="sft-input" value={form.notes} maxLength={200} onChange={(e) => set({ notes: e.target.value })} />
      </label>
      {error && <p className="sft-error" role="alert">{error}</p>}
      <div className="sft-actions">
        <button type="button" className="sft-btn" onClick={cancel}>Cancel</button>
        <button type="submit" className="sft-btn is-primary">Save test</button>
      </div>
      {editing && <ConfirmDelete label="Delete this test" question={`Delete ${testLabel(editing)}${count ? ` and its ${count} ${count === 1 ? 'result' : 'results'}` : ''}? This cannot be undone.`} onDelete={remove} />}
    </form>
  );
}

/* ============================== players ============================== */
function PlayersView({ data, open, commit }) {
  const [list, setList] = useState('');
  const [message, setMessage] = useState('');
  const add = async () => {
    const known = new Set(data.players.map((p) => p.name.toLowerCase()));
    const fresh = [];
    let repeats = 0;
    // "11 C. Nolan", "11. C. Nolan" and "C. Nolan" all work
    list.split('\n').map((l) => l.trim().replace(/^#?\d+[.)\s-]*\s*/, '').trim()).filter(Boolean).forEach((name) => {
      if (known.has(name.toLowerCase())) { repeats += 1; return; }
      known.add(name.toLowerCase());
      fresh.push({ id: newId(), name });
    });
    if (fresh.length && !(await commit({ ...data, players: [...data.players, ...fresh] }))) return;
    setList('');
    setMessage(`${fresh.length} ${fresh.length === 1 ? 'player' : 'players'} added${repeats ? `, ${repeats} already in the list` : ''}.`);
  };
  return (
    <div className="sft-narrow is-form">
      <header className="sft-title">
        <button type="button" className="sft-link sft-back" onClick={() => open({})}>← Testing</button>
        <h1>Players</h1>
      </header>
      <label className="sft-field"><span className="sft-label">Add players</span>
        <textarea className="sft-input" rows="6" value={list} placeholder={'C. Nolan\nD. Ferris\nS. Keane'} onChange={(e) => { setList(e.target.value); setMessage(''); }} />
        <span className="sft-help">Type or paste one player per line. Jersey numbers are removed.</span>
      </label>
      <div className="sft-actions">
        <button type="button" className="sft-btn is-primary" disabled={!list.trim()} onClick={add}>Add players</button>
      </div>
      {message && <p className="sft-intro" role="status">{message}</p>}
      {data.players.length > 0 && (
        <section className="sft-card">
          <h2>{data.players.length} {data.players.length === 1 ? 'player' : 'players'}</h2>
          {data.players.map((p) => {
            const count = data.results.filter((r) => r.playerId === p.id).length;
            return (
              <div key={p.id} className="sft-roster">
                <strong>{p.name}</strong>
                <ConfirmDelete
                  label="Delete"
                  question={`Delete ${p.name}${count ? ` and ${count} ${count === 1 ? 'result' : 'results'}` : ''}? This cannot be undone.`}
                  onDelete={() => commit({ ...data, players: data.players.filter((x) => x.id !== p.id), results: data.results.filter((r) => r.playerId !== p.id) })}
                />
              </div>
            );
          })}
        </section>
      )}
      {data.players.length > 0 && data.tests.length === 0 && (
        <button type="button" className="sft-btn is-primary" onClick={() => open({ view: 'test' })}>Next: add a test</button>
      )}
    </div>
  );
}

/* ============================== results sent in by players ============================== */
function SubmitView({ data, startTest, mine, open, onSubmit }) {
  const [testId, setTestId] = useState(startTest.id);
  const [date, setDate] = useState(today());
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const test = data.tests.find((t) => t.id === testId) || startTest;

  const send = async (e) => {
    e.preventDefault();
    const parsed = parseValue(test, typed);
    if (parsed.error) { setError(parsed.error); return; }
    if (!date || date > today()) { setError('Choose a date that is not in the future'); return; }
    if (mine.some((s) => s.status === 'pending' && s.testId === test.id && s.date === date)) {
      setError('You already have a result waiting for that test and date');
      return;
    }
    setSending(true);
    const ok = await onSubmit({ testId: test.id, date, value: parsed.value });
    setSending(false);
    if (ok) open({ test: test.id });
  };

  return (
    <form className="sft-narrow is-form" onSubmit={send} noValidate>
      <header className="sft-title">
        <button type="button" className="sft-link sft-back" onClick={() => open({ test: test.id })}>← Testing</button>
        <h1>Submit a result</h1>
      </header>
      <p className="sft-intro">Your analyst checks it before it's added.</p>
      <TestSelect tests={data.tests} value={test.id} onChange={(id) => { setTestId(id); setTyped(''); setError(''); }} />
      <label className="sft-field"><span className="sft-label">Date you did it</span>
        <input className="sft-input" type="date" value={date} max={today()} onChange={(e) => { setDate(e.target.value); setError(''); }} />
      </label>
      <label className="sft-field"><span className="sft-label">Result, in {test.unit}</span>
        <input
          className="sft-input"
          inputMode={test.unit === 'min:sec' || test.unit === 'reps' ? 'numeric' : 'decimal'}
          autoComplete="off"
          placeholder={test.unit === 'min:sec' ? '0:00' : ''}
          value={typed}
          onChange={(e) => { setTyped(e.target.value); setError(''); }}
        />
        {test.unit === 'min:sec' && <span className="sft-help">Type 453 for 4:53.</span>}
      </label>
      {error && <p className="sft-error" role="alert">{error}</p>}
      <div className="sft-actions">
        <button type="button" className="sft-btn" onClick={() => open({ test: test.id })}>Cancel</button>
        <button type="submit" className="sft-btn is-primary" disabled={sending || !typed.trim()}>{sending ? 'Sending…' : 'Submit result'}</button>
      </div>
    </form>
  );
}

// What a player has sent in that hasn't been approved
function MySubmissions({ data, list, onRemove }) {
  const shown = list.filter((s) => s.status !== 'approved' && data.tests.some((t) => t.id === s.testId));
  if (!shown.length) return null;
  return (
    <section className="sft-card sft-subs">
      <h2>Your submitted results</h2>
      {shown.map((s) => {
        const test = data.tests.find((t) => t.id === s.testId);
        const waiting = s.status === 'pending';
        return (
          <div key={s.id} className="sft-sub">
            <div><strong>{formatValue(test, s.value)}</strong><span>{testLabel(test)}, {showDate(s.date)}</span></div>
            <span className={`sft-change ${waiting ? 'is-same' : 'is-bad'}`}>{waiting ? 'Waiting for approval' : 'Not approved'}</span>
            <button type="button" className="sft-link" onClick={() => onRemove(s)}>{waiting ? 'Withdraw' : 'Remove'}</button>
          </div>
        );
      })}
    </section>
  );
}

function ApprovalRow({ data, sub, onApprove, onDecline }) {
  const test = data.tests.find((t) => t.id === sub.testId);
  const [choice, setChoice] = useState(null); // null until the analyst picks someone
  const [busy, setBusy] = useState(false);
  const playerId = choice ?? guessPlayer(data.players, sub);
  const own = test && playerId && playerId !== 'new' ? playerResults(data, test.id, playerId) : [];
  const replaces = own.find((r) => r.date === sub.date);
  const earlier = own.filter((r) => r.date < sub.date);
  const before = earlier[earlier.length - 1];
  const run = async (job) => { setBusy(true); await job(); setBusy(false); };

  return (
    <div className="sft-sub is-approval">
      <div><strong>{sub.name}</strong><span>{test ? `${testLabel(test)}, ${showDate(sub.date)}` : 'This test has been deleted'}</span></div>
      {test && (
        <div>
          <strong>{formatValue(test, sub.value)}</strong>
          {replaces ? <span className="sft-error">Replaces {formatValue(test, replaces.value)}</span>
            : before ? <Change test={test} from={before.value} to={sub.value} />
              : playerId && <span className="sft-change is-same">First test</span>}
        </div>
      )}
      {test && (
        <label className="sft-field"><span className="sft-label">Add it to</span>
          <select className="sft-input" value={playerId} onChange={(e) => setChoice(e.target.value)}>
            <option value="" disabled>Choose a player</option>
            {data.players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value="new">Add {sub.name} as a new player</option>
          </select>
        </label>
      )}
      <div className="sft-actions">
        <button type="button" className="sft-btn" disabled={busy} onClick={() => run(() => onDecline(sub))}>Decline</button>
        {test && <button type="button" className="sft-btn is-primary" disabled={busy || !playerId} onClick={() => run(() => onApprove(sub, playerId))}>Approve</button>}
      </div>
    </div>
  );
}

function Approvals({ data, list, onApprove, onDecline }) {
  if (!list.length) return null;
  return (
    <section className="sft-card sft-subs">
      <h2>{list.length} {list.length === 1 ? 'result' : 'results'} to approve</h2>
      {list.map((s) => <ApprovalRow key={s.id} data={data} sub={s} onApprove={onApprove} onDecline={onDecline} />)}
    </section>
  );
}

/* ============================== page ============================== */
export default function Testing() {
  const isPhone = useIsPhone();
  const club = useClub();
  const [params, setParams] = useSearchParams();
  const [saved, setData] = useState(EMPTY);
  const [loadState, setState] = useState('loading'); // loading, ready or failed
  const [saveError, setSaveError] = useState(false);

  const [submissions, setSubmissions] = useState([]);
  const [inBrowser, setInBrowser] = useState(null); // results saved here before the club's were shared

  // Where results are saved: the club's records, or this browser
  const uid = club.user?.uid;
  const clubId = TESTING_IN_FIREBASE && club.activeClub ? club.activeClub.id : null;
  const waiting = TESTING_IN_FIREBASE && club.loading && !club.activeClub;
  const isEditor = !club.isViewer;
  const canSubmit = Boolean(clubId) && club.role === 'player';

  useEffect(() => {
    if (waiting) return undefined;
    let here = true;
    setState('loading');
    setSubmissions([]);
    setInBrowser(null);
    loadTesting(clubId)
      .then((loaded) => {
        if (!here) return;
        setData(loaded);
        setState('ready');
        if (!clubId) return;
        if (isEditor && !loaded.players.length && !loaded.tests.length) {
          try { const old = loadFromBrowser(); if (old.players.length || old.tests.length) setInBrowser(old); } catch { /* nothing to bring over */ }
        }
        if (isEditor || canSubmit) {
          loadSubmissions(clubId, uid, isEditor)
            .then((list) => { if (here) setSubmissions(list); })
            .catch((e) => console.warn('[Testing] submissions', e));
        }
      })
      .catch(() => { if (here) setState('failed'); });
    return () => { here = false; };
  }, [clubId, waiting, uid, isEditor, canSubmit]);

  // Runs one save. Anything on screen changes only once it has worked.
  const attempt = async (job) => {
    try {
      await job();
      setSaveError(false);
      return true;
    } catch (e) {
      console.warn('[Testing] save', e);
      setSaveError(true);
      window.scrollTo({ top: 0 });
      return false;
    }
  };
  const commit = (next) => attempt(async () => {
    await saveTesting(next, { clubId, before: saved, uid });
    setData(next);
  });
  const dropSubmission = (s) => setSubmissions((list) => list.filter((x) => x.id !== s.id));
  const submit = (entry) => attempt(async () => {
    const name = club.activeClub?.myMember?.name || club.user?.displayName || club.user?.email || 'Player';
    const sent = await submitResult(clubId, { ...entry, uid, name });
    setSubmissions((list) => [sent, ...list]);
  });
  const withdraw = (s) => attempt(async () => { await removeSubmission(clubId, s.id); dropSubmission(s); });
  const decline = (s) => attempt(async () => { await declineSubmission(clubId, s.id, uid); dropSubmission(s); });
  const approve = (s, playerId) => attempt(async () => {
    setData(await approveSubmission(clubId, s, playerId, saved, uid));
    dropSubmission(s);
  });
  const bringOver = () => attempt(async () => {
    await saveTesting(inBrowser, { clubId, uid });
    setData(inBrowser);
    setInBrowser(null);
  });
  const open = (next) => {
    setParams(next);
    window.scrollTo({ top: 0 });
  };

  // Not in a club yet and nothing saved: show the made-up results. Analysts can start their own squad.
  const nothingSaved = saved.players.length === 0 && saved.tests.length === 0;
  const isExample = club.hasNoClub && loadState !== 'loading' && nothingSaved;
  const canStart = club.accountType === 'analyst' && loadState === 'ready';
  const starting = canStart && ['players', 'test'].includes(params.get('view'));
  const readOnly = isExample && !starting;
  const data = readOnly ? EXAMPLE_TESTING : saved;
  let state = loadState;
  if (club.loading) state = 'loading';
  else if (readOnly) state = 'ready';

  // Players and coaches in a club can look but not change anything
  const viewOnly = readOnly || club.isViewer;
  const wanted = params.get('view');
  const view = !viewOnly || (canSubmit && wanted === 'submit') ? wanted : null;
  const picked = data.tests.find((t) => t.id === params.get('test'));
  const player = data.players.find((p) => p.id === params.get('player'));
  const ordered = useMemo(() => Object.keys(GROUPS).flatMap((g) => data.tests.filter((t) => t.group === g)), [data.tests]);
  const test = picked || ordered[0];
  const needsPlayers = data.players.length === 0;

  let body;
  if (state === 'loading') body = <p className="sft-intro" role="status">Loading results…</p>;
  else if (state === 'failed') body = <p className="sft-error" role="alert">Your test results could not be loaded. Refresh the page to try again.</p>;
  else if (view === 'players') body = <PlayersView data={data} open={open} commit={commit} />;
  else if (view === 'test') body = <TestForm key={picked ? picked.id : 'new'} data={data} editing={picked} open={open} commit={commit} />;
  else if (view === 'record' && test && !needsPlayers) body = <RecordView data={data} startTest={test} open={open} commit={commit} isPhone={isPhone} />;
  else if (view === 'submit' && canSubmit && test) body = <SubmitView data={data} startTest={test} mine={submissions} open={open} onSubmit={submit} />;
  else if (player) body = <PlayerView data={data} player={player} testId={picked?.id} open={open} commit={viewOnly ? undefined : commit} isPhone={isPhone} />;
  else {
    const ready = test && !needsPlayers;
    body = (
      <>
        <header className="sft-head">
          <div className="sft-title is-main"><h1>Testing</h1>{!isPhone && <p>Strength and fitness results for your squad</p>}</div>
          <div className="sft-buttons">
            {readOnly && canStart && <button type="button" className="sft-btn is-primary" onClick={() => open({ view: 'players' })}>Start your own squad</button>}
            {canSubmit && test && <button type="button" className="sft-btn is-primary" onClick={() => open({ view: 'submit', test: test.id })}>Submit a result</button>}
            {!viewOnly && <button type="button" className="sft-btn" onClick={() => open({ view: 'players' })}>Players</button>}
            {!viewOnly && <button type="button" className="sft-btn" onClick={() => open({ view: 'test' })}>Add a test</button>}
            {ready && !viewOnly && <button type="button" className="sft-btn is-primary" onClick={() => open({ view: 'record', test: test.id })}>Record results</button>}
          </div>
        </header>
        {inBrowser && (
          <div className="jc-banner" role="note">
            <span><strong>You have results saved in this browser.</strong> Add them to {club.activeClub.name} so the whole club can see them.</span>
            <button type="button" className="jc-btn is-primary" onClick={bringOver}>Add them</button>
          </div>
        )}
        {clubId && isEditor && <Approvals data={data} list={submissions} onApprove={approve} onDecline={decline} />}
        {canSubmit && <MySubmissions data={data} list={submissions} onRemove={withdraw} />}
        {viewOnly && !ready && !(canSubmit && test) && <Empty title="No results yet" text="They'll show here once your analyst adds them." />}
        {!viewOnly && needsPlayers && <Empty title="Add your players" text="Paste your squad once, then record results for everyone in one list." button="Add players" onClick={() => open({ view: 'players' })} />}
        {!viewOnly && !needsPlayers && !test && <Empty title="Add your first test" text="For example, bench press as a 3 rep max, or the Bronco as a time." button="Add a test" onClick={() => open({ view: 'test' })} />}
        {ready && (
          <div className="sft-main">
            {isPhone ? <TestSelect tests={data.tests} value={test.id} onChange={(id) => open({ test: id })} /> : <TestList tests={data.tests} current={test.id} open={open} />}
            <SquadView key={test.id} data={data} test={test} open={open} isPhone={isPhone} readOnly={viewOnly} />
          </div>
        )}
      </>
    );
  }

  return (
    <main className={`sft-page ${isPhone ? 'is-phone' : ''}`}>
      <div className="sft-wrap">
        {saveError && <p className="sft-error sft-banner" role="alert">That change was not saved. Check your connection and try again.</p>}
        {readOnly && state === 'ready' && (
          <div className="jc-banner" role="note">
            <span><strong>These are example results, with made-up players.</strong> They'll go once you join a club.</span>
          </div>
        )}
        {body}
      </div>
    </main>
  );
}
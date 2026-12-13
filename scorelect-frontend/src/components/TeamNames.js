// src/components/TeamNames.js
// "Your team" names, merging team names that are the same team, and whether players
// see scouting. Used on the Club page (Teams tab) and from the Opposition page.
import React, { useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import Swal from 'sweetalert2';
import { squashName, canonTeam, isOurTeam, likelySame } from './scouting';

const SWAL = { background: '#1a1a2e', color: '#ffffff', confirmButtonColor: '#8b5cf6' };
const fmt = (d) => (d ? d.toLocaleDateString('en-IE', { day: 'numeric', month: 'short' }) : '—');

export default function TeamNames({ teams, settings, canEdit = false, onSave, showPlayersToggle = false, ourCount = null, scoutCount = null }) {
  const [newName, setNewName] = useState('');
  const [picked, setPicked] = useState([]);
  const [saving, setSaving] = useState(false);

  const rows = useMemo(() => [...teams].sort((a, b) => (isOurTeam(b.name, settings) - isOurTeam(a.name, settings)) || (b.games - a.games) || a.name.localeCompare(b.name)), [teams, settings]);
  const dupes = useMemo(() => likelySame(teams.map((t) => t.name), settings), [teams, settings]);

  const save = async (next, done) => {
    setSaving(true);
    try {
      await onSave(next);
      if (done) Swal.fire({ toast: true, position: 'top', timer: 2200, showConfirmButton: false, icon: 'success', title: done, ...SWAL });
    } catch (e) {
      console.error('[TeamNames]', e);
      Swal.fire({ title: 'Couldn’t save', text: e.message || 'Please try again.', icon: 'error', ...SWAL });
    } finally {
      setSaving(false);
    }
  };

  const addOurName = (name) => {
    const n = String(name || '').trim();
    if (!n || settings.ourNames.some((o) => squashName(o) === squashName(n))) return;
    save({ ourNames: [...settings.ourNames, n] }, `${n} added as your team`);
    setNewName('');
  };
  const removeOurName = (n) => save({ ourNames: settings.ourNames.filter((o) => o !== n) });

  const togglePick = (name) => setPicked((p) => (p.includes(name) ? p.filter((x) => x !== name) : [...p, name]));

  const merge = async (names) => {
    if (names.length < 2) return;
    const options = {};
    names.forEach((n) => { options[n] = n; });
    const longest = [...names].sort((a, b) => b.length - a.length)[0];
    const res = await Swal.fire({
      title: 'Merge into one team',
      text: 'Which name should they show as?',
      input: 'select',
      inputOptions: options,
      inputValue: longest,
      showCancelButton: true,
      confirmButtonText: 'Merge',
      ...SWAL,
    });
    if (!res.isConfirmed || !res.value) return;
    const target = res.value;
    const aliases = { ...settings.aliases };
    // anything already shown as one of these names now shows as the target too
    Object.keys(aliases).forEach((k) => { if (names.includes(aliases[k])) aliases[k] = target; });
    names.forEach((n) => { if (n !== target) aliases[squashName(n)] = target; });
    delete aliases[squashName(target)];
    setPicked([]);
    save({ aliases }, `Merged into ${target}`);
  };

  const unmerge = (name) => {
    const aliases = { ...settings.aliases };
    delete aliases[squashName(name)];
    save({ aliases }, `${name} is its own team again`);
  };

  return (
    <div className="cl-tn">
      <section className="cl-card cl-tn-ours">
        <h2>Your team</h2>
        <p className="cl-muted">The names you tag your own team as. Games with one of these are <b className="cl-ours">Ours</b>; games without them are <b className="cl-scout">Scouting</b>.</p>
        <div className="cl-chips">
          {settings.ourNames.map((n) => (
            <span key={n} className="cl-chip is-ours">
              {n}
              {canEdit && <button type="button" className="cl-chip-x" aria-label={`Remove ${n}`} onClick={() => removeOurName(n)} disabled={saving}>×</button>}
            </span>
          ))}
          {!settings.ourNames.length && <span className="cl-muted">No team set yet, so every game counts as yours.</span>}
        </div>
        {canEdit && (
          <form className="cl-inline" onSubmit={(e) => { e.preventDefault(); addOurName(newName); }}>
            <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Add a name, e.g. Bective" aria-label="Add a name for your team" list="cl-tn-names" />
            <datalist id="cl-tn-names">{teams.map((t) => <option key={t.name} value={t.name} />)}</datalist>
            <button type="submit" className="cl-btn" disabled={!newName.trim() || saving}>Add</button>
          </form>
        )}
        {(ourCount !== null || scoutCount !== null) && (
          <div className="cl-tn-counts">
            <span><b className="cl-ours">{ourCount ?? 0}</b> Ours</span>
            <span><b className="cl-scout">{scoutCount ?? 0}</b> Scouting</span>
          </div>
        )}
        {showPlayersToggle && (
          <label className="cl-switch">
            <input
              type="checkbox"
              checked={settings.playersSee}
              disabled={!canEdit || saving}
              onChange={(e) => save({ playersSee: e.target.checked }, e.target.checked ? 'Players can see scouting' : 'Scouting hidden from players')}
            />
            <span className="cl-switch-ui" aria-hidden="true" />
            Players can see Scouting games and Opposition
          </label>
        )}
      </section>

      <section className="cl-card cl-tn-list">
        <div className="cl-tn-head">
          <div>
            <h2>Team names in your games</h2>
            <p className="cl-muted">Tick names that are the same team, then merge them. Your games aren’t changed: the names are only grouped.</p>
          </div>
          {canEdit && <button type="button" className="cl-btn cl-btn-primary" disabled={picked.length < 2 || saving} onClick={() => merge(picked)}>Merge {picked.length >= 2 ? picked.length : ''} names</button>}
        </div>

        {canEdit && dupes.slice(0, 3).map(([a, b]) => (
          <div key={`${a}|${b}`} className="cl-tn-hint">
            <span>“{a}” and “{b}” look like the same team.</span>
            <button type="button" className="cl-link" onClick={() => merge([a, b])} disabled={saving}>Merge</button>
          </div>
        ))}

        {!rows.length && <p className="cl-muted">No games yet. Team names show up here once games are saved.</p>}
        {rows.length > 0 && (
          <div className="cl-tn-table" role="table" aria-label="Team names">
            <div className="cl-tn-row is-head" role="row">
              <span role="columnheader" /><span role="columnheader">Name as tagged</span><span role="columnheader">Shows as</span><span role="columnheader">Games</span><span role="columnheader">Last game</span>
            </div>
            {rows.map((t) => {
              const shown = canonTeam(t.name, settings);
              const merged = shown !== t.name;
              const ours = isOurTeam(t.name, settings);
              return (
                <div key={t.name} className={`cl-tn-row ${picked.includes(t.name) ? 'is-on' : ''}`} role="row">
                  <span role="cell">
                    {canEdit && <input type="checkbox" checked={picked.includes(t.name)} onChange={() => togglePick(t.name)} aria-label={`Pick ${t.name}`} />}
                  </span>
                  <strong role="cell">{t.name}</strong>
                  <span role="cell" className={ours ? 'cl-ours' : ''}>
                    {ours ? `${shown} (us)` : shown}
                    {merged && canEdit && <button type="button" className="cl-link" onClick={() => unmerge(t.name)} disabled={saving}>Undo</button>}
                  </span>
                  <span role="cell">{t.games}</span>
                  <span role="cell">{fmt(t.last)}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

TeamNames.propTypes = {
  teams: PropTypes.arrayOf(PropTypes.shape({ name: PropTypes.string, games: PropTypes.number, last: PropTypes.instanceOf(Date) })).isRequired,
  settings: PropTypes.object.isRequired,
  canEdit: PropTypes.bool,
  onSave: PropTypes.func.isRequired,
  showPlayersToggle: PropTypes.bool,
  ourCount: PropTypes.number,
  scoutCount: PropTypes.number,
};

/** Team names, games and last date from a list of games that carry their shots */
export function teamsFromGames(games) {
  const map = new Map();
  games.forEach((g) => {
    const list = Array.isArray(g.gameData) ? g.gameData : Object.values(g.gameData || {});
    const names = new Set(list.map((s) => s && s.team).filter(Boolean));
    const d = g.matchDate ? new Date(g.matchDate) : null;
    names.forEach((n) => {
      const t = map.get(n) || { name: n, games: 0, last: null };
      t.games += 1;
      if (d && !Number.isNaN(d.getTime()) && (!t.last || d > t.last)) t.last = d;
      map.set(n, t);
    });
  });
  return [...map.values()];
}
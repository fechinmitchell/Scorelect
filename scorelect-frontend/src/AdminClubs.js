// src/AdminClubs.js
// /admin — Scorelect admin (you and your partner): every club, waive fees, change plan,
// change owner, remove members, delete a club, and each club's history.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import Swal from 'sweetalert2';
import { useClub } from './components/ClubContext';
import {
  CLUB_PRICE_EUR, ROLE_LABEL, adminChangeOwner, adminDeleteClub, adminEndWaiver, adminListClubs,
  adminSetStatus, adminWaive, clubStatus, getHistory, getMembers, initials, removeMember, toDate,
} from './components/clubs';
import useIsPhone from './components/useIsPhone';
import './Club.css';

const SWAL = { background: '#1a1a2e', color: '#ffffff', confirmButtonColor: '#8b5cf6' };
const toast = (title, icon = 'success') => Swal.fire({ toast: true, position: 'top', timer: 2600, showConfirmButton: false, icon, title, ...SWAL });
const FILTERS = [['all', 'All'], ['paying', 'Paying'], ['waived', 'Waived'], ['trial', 'Trial'], ['unpaid', 'Unpaid']];
const STATUS_OPTIONS = [['active', 'Active (paid)'], ['trial', 'Trial'], ['pending_payment', 'Waiting for payment'], ['overdue', 'Overdue']];

function bucket(club) {
  if (club.status === 'active') return 'paying';
  if (club.status === 'waived') return clubStatus(club).active ? 'waived' : 'unpaid';
  if (club.status === 'trial') return clubStatus(club).active ? 'trial' : 'unpaid';
  return 'unpaid';
}
const yearFromNow = () => { const d = new Date(); d.setFullYear(d.getFullYear() + 1); return d.toISOString().slice(0, 10); };

export default function AdminClubs() {
  const isPhone = useIsPhone();
  const { user, isAdmin, loading: ctxLoading, refresh: refreshMine } = useClub();
  const [clubs, setClubs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [members, setMembers] = useState([]);
  const [history, setHistory] = useState([]);
  const [waive, setWaive] = useState({ until: yearFromNow(), percent: '100', reason: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try { setClubs(await adminListClubs()); } catch (e) { console.error(e); setError('Could not load clubs. Your account may not have admin access in the database yet.'); } finally { setLoading(false); }
  }, []);
  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load]);

  const selected = clubs.find((c) => c.id === selectedId) || null;
  useEffect(() => {
    if (!selected) { setMembers([]); setHistory([]); return; }
    getMembers(selected.id).then(setMembers).catch(() => setMembers([]));
    getHistory(selected.id).then(setHistory).catch(() => setHistory([]));
    setWaive({ until: yearFromNow(), percent: '100', reason: selected.waiveReason || '' });
  }, [selected]);

  const stats = useMemo(() => {
    const b = { paying: 0, waived: 0, trial: 0, unpaid: 0 };
    let members = 0;
    clubs.forEach((c) => { b[bucket(c)] += 1; members += c.memberCount || 0; });
    const soon = clubs.filter((c) => c.status === 'waived' && toDate(c.waivedUntil) && toDate(c.waivedUntil) - Date.now() < 31 * 86400000 && toDate(c.waivedUntil) > Date.now()).length;
    return { ...b, members, soon };
  }, [clubs]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clubs
      .filter((c) => filter === 'all' || bucket(c) === filter)
      .filter((c) => !q || `${c.name} ${c.county} ${c.ownerName} ${c.ownerEmail}`.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [clubs, filter, search]);

  if (ctxLoading) return <div className="cl-page"><section className="cl-card cl-empty"><div className="cl-spinner" /></section></div>;
  if (!isAdmin) return <Navigate to="/" replace />;

  const run = async (fn, done) => {
    setBusy(true);
    try { await fn(); await load(); await refreshMine(); if (done) toast(done); } catch (e) { console.error(e); Swal.fire({ title: 'Error', text: e.message || 'That didn\'t work.', icon: 'error', ...SWAL }); } finally { setBusy(false); }
  };

  const doWaive = () => run(() => adminWaive(selected, { until: waive.until ? new Date(`${waive.until}T23:59:59`).toISOString() : null, percent: waive.percent, reason: waive.reason }, user),
    Number(waive.percent) >= 100 ? 'Fee waived' : 'Discount noted');
  const doStatus = (s) => run(() => adminSetStatus(selected, s, user, s === 'active' ? { renewsAt: new Date(yearFromNow()).toISOString() } : {}), 'Plan updated');
  const doEndWaiver = () => run(() => adminEndWaiver(selected, user), 'Waiver ended');
  const doOwner = async () => {
    const options = Object.fromEntries(members.filter((m) => m.role !== 'owner').map((m) => [m.id, `${m.name || m.email} (${ROLE_LABEL[m.role]})`]));
    if (!Object.keys(options).length) { Swal.fire({ title: 'No one else in the club yet', icon: 'info', ...SWAL }); return; }
    const { value } = await Swal.fire({ title: 'New owner', input: 'select', inputOptions: options, showCancelButton: true, confirmButtonText: 'Make owner', ...SWAL });
    if (value) run(() => adminChangeOwner(selected, members.find((m) => m.id === value), user), 'Owner changed');
  };
  const doRemove = async (m) => {
    const res = await Swal.fire({ title: `Remove ${m.name || m.email}?`, icon: 'warning', showCancelButton: true, confirmButtonText: 'Remove', ...SWAL, confirmButtonColor: '#ff5a5a' });
    if (res.isConfirmed) run(async () => { await removeMember(selected, m, user); setMembers(await getMembers(selected.id)); }, 'Removed');
  };
  const doDelete = async () => {
    const res = await Swal.fire({
      title: `Delete ${selected.name}?`,
      html: 'The club, its members list and invite link are deleted. Members\' saved games are not touched.<br/><br/>Type the club name to confirm.',
      input: 'text', showCancelButton: true, confirmButtonText: 'Delete club', ...SWAL, confirmButtonColor: '#ff5a5a',
      preConfirm: (v) => (v === selected.name ? true : Swal.showValidationMessage('The name doesn\'t match')),
    });
    if (res.isConfirmed) run(async () => { await adminDeleteClub(selected, user); setSelectedId(null); }, 'Club deleted');
  };

  const statusPill = (c) => { const s = clubStatus(c); return <span className={`cl-status is-${s.tone}`}>{s.label}</span>; };

  const panel = selected && (
    <section className="cl-card cl-admin-panel">
      <div className="cl-admin-who">
        <span className="cl-crest" style={{ background: selected.colours?.[0] || '#555', color: selected.colours?.[1] || '#fff' }}>{initials(selected.name)}</span>
        <span><strong>{selected.name}</strong><small className="cl-muted">{selected.type === 'county' ? 'County team' : 'Club'} · owner {selected.ownerName || selected.ownerEmail} · {members.length} members</small></span>
        {isPhone && <button type="button" className="cl-link" onClick={() => setSelectedId(null)}>Close</button>}
      </div>
      <div className="cl-row-between">{statusPill(selected)}{selected.ownerEmail && <a className="cl-link" href={`mailto:${selected.ownerEmail}`}>Email owner</a>}</div>

      <div className="cl-waive">
        <strong>Waive the fee</strong>
        <div className="cl-two">
          <label className="cl-field"><span>Free until</span><input type="date" value={waive.until} onChange={(e) => setWaive((w) => ({ ...w, until: e.target.value }))} /></label>
          <label className="cl-field"><span>Or a discount</span>
            <select value={waive.percent} onChange={(e) => setWaive((w) => ({ ...w, percent: e.target.value }))}>
              <option value="100">100% (free)</option><option value="75">75% off</option><option value="50">50% off</option><option value="25">25% off</option>
            </select>
          </label>
        </div>
        <label className="cl-field"><span>Reason (only admins see this)</span><input value={waive.reason} onChange={(e) => setWaive((w) => ({ ...w, reason: e.target.value }))} placeholder="e.g. Pilot club for the 2027 season" /></label>
        <div className="cl-actions">
          <button type="button" className="cl-btn cl-btn-blue" onClick={doWaive} disabled={busy}>{Number(waive.percent) >= 100 ? 'Waive fee' : 'Save discount'}</button>
          {selected.status === 'waived' && <button type="button" className="cl-btn" onClick={doEndWaiver} disabled={busy}>End waiver now</button>}
        </div>
        {Number(waive.percent) < 100 && <small className="cl-muted">A part-discount is applied as a Stripe coupon once billing is connected. This records what was agreed.</small>}
      </div>

      <label className="cl-field"><span>Plan status</span>
        <select value={['active', 'trial', 'pending_payment', 'overdue'].includes(selected.status) ? selected.status : ''} onChange={(e) => e.target.value && doStatus(e.target.value)} disabled={busy}>
          <option value="">{selected.status === 'waived' ? 'Waived' : 'Choose…'}</option>
          {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>

      <div className="cl-two">
        <button type="button" className="cl-btn" onClick={doOwner} disabled={busy}>Change owner</button>
        <button type="button" className="cl-btn cl-btn-danger" onClick={doDelete} disabled={busy}>Delete club</button>
      </div>

      <details className="cl-admin-members">
        <summary>Members ({members.length})</summary>
        {members.map((m) => (
          <div key={m.id} className="cl-recent-row">
            <span><strong>{m.name || m.email}</strong><small className="cl-muted">{ROLE_LABEL[m.role]}{m.email && m.name ? ` · ${m.email}` : ''}</small></span>
            {m.role !== 'owner' && <button type="button" className="cl-link is-danger" onClick={() => doRemove(m)}>Remove</button>}
          </div>
        ))}
      </details>

      <div className="cl-admin-history">
        <span className="cl-label">HISTORY</span>
        {history.length ? history.map((h) => <span key={h.id}><b>{toDate(h.at)?.toLocaleDateString('en-IE') || 'Just now'}</b> · {h.text} <span className="cl-muted">({h.byName})</span></span>) : <span className="cl-muted">Nothing yet.</span>}
      </div>
    </section>
  );

  return (
    <div className={`cl-page cl-admin ${isPhone ? 'is-phone' : ''}`}>
      <header className="cl-header cl-row">
        <h1 className="cl-plain-title">Scorelect admin</h1>
        <span className="cl-admin-badge">Only admins see this</span>
        <span className="cl-spacer" />
        <label className="cl-search"><span className="cl-visually-hidden">Search clubs</span><input type="search" placeholder="Search clubs, counties or emails" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      </header>

      <section className="cl-admin-stats">
        <div className="cl-stat"><span>CLUBS & COUNTIES</span><strong>{clubs.length}</strong><small>{stats.members} members</small></div>
        <div className="cl-stat"><span>PAYING</span><strong className="is-green">{stats.paying}</strong><small>€{(stats.paying * CLUB_PRICE_EUR).toLocaleString()} a year</small></div>
        <div className="cl-stat"><span>FEE WAIVED</span><strong className="is-blue">{stats.waived}</strong><small>{stats.soon} end this month</small></div>
        <div className="cl-stat"><span>ON TRIAL</span><strong>{stats.trial}</strong><small>not paid yet</small></div>
        <div className="cl-stat"><span>UNPAID</span><strong className="is-red">{stats.unpaid}</strong><small>read-only until paid</small></div>
      </section>

      {error && <div className="cl-alert is-error" role="alert">{error}</div>}

      <div className={`cl-admin-body ${selected && !isPhone ? 'has-panel' : ''}`}>
        <section className="cl-card cl-admin-list">
          <div className="cl-chips cl-pad">
            {FILTERS.map(([k, l]) => <button key={k} type="button" className={`cl-chip ${filter === k ? 'is-on' : ''}`} onClick={() => setFilter(k)}>{l}</button>)}
          </div>
          {loading ? <p className="cl-muted cl-pad">Loading clubs…</p> : (
            <div className="cl-table is-admin" role="table" aria-label="Clubs">
              {!isPhone && <div className="cl-tr cl-th" role="row"><span>Club / county</span><span>Type</span><span>Owner</span><span>Plan</span><span>Members</span><span>Created</span></div>}
              {shown.map((c) => (
                <button key={c.id} type="button" className={`cl-tr cl-tr-btn ${selectedId === c.id ? 'is-selected' : ''}`} onClick={() => setSelectedId(c.id)}>
                  <span className="cl-who"><span className="cl-crest is-small" style={{ background: c.colours?.[0] || '#555', color: c.colours?.[1] || '#fff' }}>{initials(c.name)}</span><strong>{c.name}</strong></span>
                  {!isPhone && <span className="cl-muted">{c.type === 'county' ? 'County' : 'Club'}</span>}
                  {!isPhone && <span className="cl-muted">{c.ownerName || c.ownerEmail}</span>}
                  <span>{statusPill(c)}</span>
                  {!isPhone && <span className="cl-muted">{c.memberCount || '—'}</span>}
                  {!isPhone && <span className="cl-muted">{toDate(c.createdAt)?.toLocaleDateString('en-IE') || '—'}</span>}
                </button>
              ))}
              {!shown.length && <p className="cl-muted cl-pad">No clubs here.</p>}
            </div>
          )}
        </section>
        {selected && !isPhone && panel}
      </div>
      {selected && isPhone && <div className="cl-sheet-wrap" onClick={() => setSelectedId(null)}><div className="cl-sheet" onClick={(e) => e.stopPropagation()}>{panel}</div></div>}
    </div>
  );
}
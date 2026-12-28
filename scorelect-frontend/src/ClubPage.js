// src/ClubPage.js
// Club page: invite your panel, members (role, team, remove), teams, plan & billing.
// Owners manage everything, analysts can invite, coaches and players can view and leave.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Swal from 'sweetalert2';
import { useClub } from './components/ClubContext';
import {
  ANALYST_LIMIT, CLUB_PRICE_EUR, ROLE_LABEL, STRIPE_CLUB_LINK, STRIPE_PORTAL_LINK, TEAM_OPTIONS,
  changeRole, getHistory, getMembers, initials, inviteLink, leaveClub, newInviteLink, removeMember,
  setMemberTeam, toDate, updateClubDetails,
} from './components/clubs';
import useIsPhone from './components/useIsPhone';
import TeamNames, { teamsFromGames } from './components/TeamNames';
import { classifyGame } from './components/scouting';
import { JoinClubForm } from './components/ClubCode';
import './Club.css';

const SWAL = { background: '#1a1a2e', color: '#ffffff', confirmButtonColor: '#8b5cf6' };
const toast = (title, icon = 'success') => Swal.fire({ toast: true, position: 'top', timer: 2600, showConfirmButton: false, icon, title, ...SWAL });
const AVATAR = ['#8b5cf6', '#ec4899', '#38bdf8', '#f59e0b', '#3fd06a', '#a78bfa'];

function ago(v) {
  const d = toDate(v);
  if (!d) return '—';
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 30) return `${Math.floor(days / 7)} week${days < 14 ? '' : 's'} ago`;
  return d.toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric' });
}
const fmtShort = (d) => d.toLocaleDateString('en-IE', { day: 'numeric', month: 'short' });
const monthYear = (v) => { const d = toDate(v); return d ? d.toLocaleDateString('en-IE', { month: 'short', year: 'numeric' }) : '—'; };

export default function ClubPage() {
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const location = useLocation();
  const { user, activeClub: club, role, status, loading, refresh, clubDatasets, scouting, saveScouting, saveSharing } = useClub();
  const clubGames = useMemo(() => Object.values(clubDatasets || {}).flatMap((d) => d.games || []), [clubDatasets]);
  const teamNameRows = useMemo(() => teamsFromGames(clubGames), [clubGames]);
  const scoutCount = useMemo(() => clubGames.filter((g) => classifyGame(g, scouting) === 'scouting').length, [clubGames, scouting]);
  const [tab, setTab] = useState(() => (location.state && location.state.tab) || 'members');
  const [sharingBusy, setSharingBusy] = useState(false);
  const [members, setMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [history, setHistory] = useState([]);
  const [menuFor, setMenuFor] = useState(null);
  const [search, setSearch] = useState('');
  const [newTeam, setNewTeam] = useState('');

  const isOwner = role === 'owner';
  const canInvite = role === 'owner' || role === 'analyst';

  // First visit for the owner/analysts: choose what the club sees
  useEffect(() => {
    if (club && canInvite && !club.sharingSetUp && !(location.state && location.state.tab)) setTab('data');
    // only when the club first loads
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [club?.id, canInvite]);

  /* ----- datasets shared with the club ----- */
  const sharedList = useMemo(() => (club && Array.isArray(club.sharedDatasets) ? club.sharedDatasets : []), [club]);
  const seenList = useMemo(() => (club && Array.isArray(club.sharingSeen) ? club.sharingSeen : []), [club]);
  const datasetRows = useMemo(() => Object.entries(clubDatasets || {}).map(([name, info]) => {
    const games = info.games || [];
    const last = games.reduce((m, g) => {
      const d = toDate(g.matchDate);
      return d && (!m || d > m) ? d : m;
    }, null);
    return {
      name,
      games: games.length,
      scouting: games.filter((g) => classifyGame(g, scouting) === 'scouting').length,
      savedBy: info.savedBy || (info.ownerId ? [info.ownerId] : []),
      last,
      shared: sharedList.includes(name),
      isNew: !sharedList.includes(name) && !seenList.includes(name),
    };
  }).sort((a, b) => (b.shared - a.shared) || ((b.last || 0) - (a.last || 0)) || a.name.localeCompare(b.name)), [clubDatasets, sharedList, seenList, scouting]);
  const newDatasets = datasetRows.filter((d) => d.isNew);
  const sharedRows = datasetRows.filter((d) => d.shared);

  const setShared = async (name, on) => {
    const shared = on ? [...sharedList, name] : sharedList.filter((n) => n !== name);
    const seen = [...seenList, name];
    setSharingBusy(true);
    try {
      await saveSharing(shared, seen);
    } catch (e) {
      console.error(e);
      Swal.fire({ title: 'Couldn’t save', text: e.message || 'Please try again.', icon: 'error', ...SWAL });
    } finally {
      setSharingBusy(false);
    }
  };
  const keepPrivate = async (names) => {
    setSharingBusy(true);
    try { await saveSharing(sharedList, [...seenList, ...names]); } catch (e) { console.error(e); } finally { setSharingBusy(false); }
  };

  const loadMembers = useCallback(async () => {
    if (!club) return;
    setMembersLoading(true);
    try { setMembers(await getMembers(club.id)); } catch (e) { console.warn(e); } finally { setMembersLoading(false); }
  }, [club]);

  useEffect(() => { loadMembers(); }, [loadMembers]);
  useEffect(() => {
    if (club && isOwner && tab === 'plan') getHistory(club.id).then(setHistory).catch(() => setHistory([]));
  }, [club, isOwner, tab]);
  useEffect(() => {
    const close = () => setMenuFor(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const counts = useMemo(() => {
    const c = { owner: 0, analyst: 0, coach: 0, player: 0 };
    members.forEach((m) => { c[m.role] = (c[m.role] || 0) + 1; });
    return c;
  }, [members]);
  const analystsUsed = counts.owner + counts.analyst;
  const recent = useMemo(() => members
    .filter((m) => m.role !== 'owner' && toDate(m.joinedAt) && Date.now() - toDate(m.joinedAt).getTime() < 7 * 86400000)
    .sort((a, b) => toDate(b.joinedAt) - toDate(a.joinedAt)), [members]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const order = { owner: 0, analyst: 1, coach: 2, player: 3 };
    return members
      .filter((m) => !q || `${m.name} ${m.email}`.toLowerCase().includes(q))
      .sort((a, b) => (order[a.role] - order[b.role]) || String(a.name || a.email).localeCompare(String(b.name || b.email)));
  }, [members, search]);

  if (loading) {
    return <div className={`cl-page ${isPhone ? 'is-phone' : ''}`}><section className="cl-card cl-empty"><div className="cl-spinner" /><p>Loading your club…</p></section></div>;
  }

  if (!club) {
    return (
      <div className={`cl-page ${isPhone ? 'is-phone' : ''}`}>
        <header className="cl-header"><h1 className="cl-title">Club</h1></header>
        <section className="cl-card"><JoinClubForm /></section>
        <section className="cl-card cl-empty">
          <h2>Are you the analyst?</h2>
          <p>Set up your club or county team so your panel can see your analysis.</p>
          <button type="button" className="cl-btn cl-btn-primary" onClick={() => navigate('/club/new')}>Set up a club</button>
        </section>
      </div>
    );
  }

  /* ----- actions ----- */
  const link = club.inviteCode ? inviteLink(club.inviteCode) : '';
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(link); toast('Invite link copied'); } catch { toast('Copy the link from the box', 'info'); }
  };
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`Join ${club.name} on Scorelect to see our match stats: ${link}`)}`;

  const doNewLink = async () => {
    const res = await Swal.fire({ title: 'Make a new link?', text: 'The old link and code will stop working. People already in the club stay in.', icon: 'question', showCancelButton: true, confirmButtonText: 'Make new link', ...SWAL });
    if (!res.isConfirmed) return;
    try { await newInviteLink(club, user); await refresh(); toast('New invite link ready'); } catch (e) { Swal.fire({ title: 'Error', text: e.message, icon: 'error', ...SWAL }); }
  };

  const doRole = async (m, r) => {
    if (r === m.role) return;
    if (r === 'analyst' && analystsUsed >= ANALYST_LIMIT) {
      Swal.fire({ title: 'No analyst places left', text: `Your plan includes ${ANALYST_LIMIT} analysts (you and ${ANALYST_LIMIT - 1} more). Change someone else to Coach or Player first.`, icon: 'info', ...SWAL });
      return;
    }
    try { await changeRole(club, m, r, user); await loadMembers(); await refresh(); toast(`${m.name || m.email} is now ${ROLE_LABEL[r]}`); } catch (e) { Swal.fire({ title: 'Error', text: e.message, icon: 'error', ...SWAL }); }
  };

  const doTeam = async (m, t) => {
    try { await setMemberTeam(club, m, t, user); await loadMembers(); } catch (e) { Swal.fire({ title: 'Error', text: e.message, icon: 'error', ...SWAL }); }
  };

  const doRemove = async (m) => {
    const res = await Swal.fire({
      title: `Remove ${m.name || m.email}?`,
      text: 'They lose access straight away. Shots already tagged for them stay in your data.',
      icon: 'warning', showCancelButton: true, confirmButtonText: 'Remove', ...SWAL, confirmButtonColor: '#ff5a5a',
    });
    if (!res.isConfirmed) return;
    try { await removeMember(club, m, user); await loadMembers(); await refresh(); toast('Removed from the club'); } catch (e) { Swal.fire({ title: 'Error', text: e.message, icon: 'error', ...SWAL }); }
  };

  const doLeave = async () => {
    const res = await Swal.fire({ title: `Leave ${club.name}?`, text: 'You\'ll need a new invite link to join again.', icon: 'warning', showCancelButton: true, confirmButtonText: 'Leave club', ...SWAL, confirmButtonColor: '#ff5a5a' });
    if (!res.isConfirmed) return;
    try { await leaveClub(club, user); await refresh(); toast(`You left ${club.name}`); navigate('/'); } catch (e) { Swal.fire({ title: 'Error', text: e.message, icon: 'error', ...SWAL }); }
  };

  const saveTeams = async (teams) => {
    try { await updateClubDetails(club, { teams }, user); await refresh(); } catch (e) { Swal.fire({ title: 'Error', text: e.message, icon: 'error', ...SWAL }); }
  };

  const renameClub = async () => {
    const { value } = await Swal.fire({ title: 'Club name', input: 'text', inputValue: club.name, showCancelButton: true, confirmButtonText: 'Save', ...SWAL });
    if (value && value.trim() && value.trim() !== club.name) {
      try { await updateClubDetails(club, { name: value.trim() }, user); await refresh(); toast('Name updated'); } catch (e) { Swal.fire({ title: 'Error', text: e.message, icon: 'error', ...SWAL }); }
    }
  };

  const manageBilling = () => {
    if (STRIPE_PORTAL_LINK) window.open(STRIPE_PORTAL_LINK, '_blank', 'noopener');
    else Swal.fire({ title: 'Billing is coming soon', text: 'Online payments aren\'t switched on yet. Get in touch with Scorelect about your plan.', icon: 'info', ...SWAL });
  };
  const payNow = () => {
    if (STRIPE_CLUB_LINK) window.location.href = `${STRIPE_CLUB_LINK}?client_reference_id=${encodeURIComponent(club.id)}${user?.email ? `&prefilled_email=${encodeURIComponent(user.email)}` : ''}`;
    else manageBilling();
  };

  /* ----- pieces ----- */
  const crest = <span className="cl-crest is-big" style={{ background: club.colours?.[0] || '#2f8f4e', color: club.colours?.[1] || '#fff' }}>{initials(club.name)}</span>;
  const teamsText = (club.teams || []).join(', ');
  const tabs = [['members', 'Members'], ['teams', 'Teams'], ...(canInvite ? [['data', 'Data']] : []), ...(isOwner ? [['plan', isPhone ? 'Plan' : 'Plan & billing']] : [])];

  const inviteCard = canInvite && club.inviteCode && (
    <section className="cl-card cl-invite">
      <h2>Invite your panel</h2>
      <p>Anyone with the link or code joins straight away as a <b>Player</b>. {isOwner ? 'You can change their role or remove them.' : 'The owner can change their role.'}</p>
      <div className="cl-linkbox">
        <span>{link.replace(/^https?:\/\//, '')}</span>
        <button type="button" className="cl-btn cl-btn-primary cl-btn-sm" onClick={copyLink}>Copy</button>
      </div>
      <div className="cl-two">
        <a className="cl-btn cl-btn-whatsapp" href={whatsapp} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
        <span className="cl-btn cl-code">Code: {club.inviteCode}</span>
      </div>
      {isOwner && <small className="cl-muted">If the link gets passed around, <button type="button" className="cl-link" onClick={doNewLink}>make a new link</button> and the old one stops working.</small>}
    </section>
  );

  const recentCard = isOwner && recent.length > 0 && (
    <section className="cl-card cl-recent">
      <h2>Joined this week</h2>
      {recent.map((m) => (
        <div key={m.id} className="cl-recent-row">
          <span><strong>{m.name || m.email}</strong><small className="cl-muted">Joined with the {m.joinedWith === 'code' ? 'code' : 'link'} · {ROLE_LABEL[m.role]} · {ago(m.joinedAt)}</small></span>
          <button type="button" className="cl-link is-danger" onClick={() => doRemove(m)}>Remove</button>
        </div>
      ))}
    </section>
  );

  const planCard = isOwner && (
    <section className="cl-card cl-plan-card">
      <div className="cl-row-between"><h2>Club plan</h2><span className={`cl-status is-${status.tone}`}>{status.label}</span></div>
      <small className="cl-muted">
        €{CLUB_PRICE_EUR} a year
        {club.renewsAt ? ` · renews ${toDate(club.renewsAt)?.toLocaleDateString('en-IE')}` : ''}
      </small>
      <div className="cl-meter">
        <span className="cl-row-between"><span className="cl-muted">Analyst places</span><b>{analystsUsed} of {ANALYST_LIMIT} used</b></span>
        <span className="cl-bar"><i style={{ width: `${Math.min(100, (analystsUsed / ANALYST_LIMIT) * 100)}%` }} /></span>
      </div>
      {!status.active || club.status === 'trial'
        ? <button type="button" className="cl-btn cl-btn-primary" onClick={payNow}>{club.status === 'trial' ? 'Pay now' : 'Pay to unlock tagging'}</button>
        : <button type="button" className="cl-btn" onClick={manageBilling}>Manage billing</button>}
      {!status.active && <small className="cl-muted">Everyone can still view the club's data. Tagging and uploads are paused until the plan is paid.</small>}
    </section>
  );

  /* ----- members ----- */
  const memberMenu = (m) => (isOwner && m.role !== 'owner') && (
    <span className="cl-menu-wrap">
      <button type="button" className={`cl-dots ${menuFor === m.id ? 'is-on' : ''}`} aria-label={`Options for ${m.name || m.email}`} onClick={(e) => { e.stopPropagation(); setMenuFor(menuFor === m.id ? null : m.id); }}>⋯</button>
      {menuFor === m.id && (
        <span className="cl-menu" onClick={(e) => e.stopPropagation()} role="menu">
          {['analyst', 'coach', 'player'].filter((r) => r !== m.role).map((r) => (
            <button key={r} type="button" role="menuitem" onClick={() => { setMenuFor(null); doRole(m, r); }}>Make {ROLE_LABEL[r]}</button>
          ))}
          <i />
          <button type="button" role="menuitem" className="is-danger" onClick={() => { setMenuFor(null); doRemove(m); }}>Remove from club</button>
          <small>They lose access straight away. Shots already tagged for them stay in your data.</small>
        </span>
      )}
    </span>
  );

  const roleBadge = (m) => <span className={`cl-role is-${m.role}`}>{ROLE_LABEL[m.role]}</span>;
  const teamSelect = (m) => (isOwner ? (
    <select className="cl-select-sm" value={m.team || ''} onChange={(e) => doTeam(m, e.target.value)} aria-label={`Team for ${m.name || m.email}`}>
      <option value="">{m.role === 'owner' ? 'All teams' : 'No team'}</option>
      {(club.teams || []).map((t) => <option key={t} value={t}>{t}</option>)}
    </select>
  ) : <span className="cl-muted">{m.team || '—'}</span>);

  const membersCard = (
    <section className="cl-card cl-members">
      <div className="cl-members-head">
        <h2>Members</h2>
        <span className="cl-count is-owner">{counts.owner} owner</span>
        <span className="cl-count is-analyst">{counts.analyst} analyst{counts.analyst === 1 ? '' : 's'}</span>
        <span className="cl-count is-coach">{counts.coach} coach{counts.coach === 1 ? '' : 'es'}</span>
        <span className="cl-count is-player">{counts.player} player{counts.player === 1 ? '' : 's'}</span>
        <span className="cl-spacer" />
        <label className="cl-search"><span className="cl-visually-hidden">Search members</span><input type="search" placeholder="Search members" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      </div>
      {membersLoading && !members.length ? <p className="cl-muted cl-pad">Loading members…</p> : isPhone ? (
        <div className="cl-member-cards">
          {shown.map((m, i) => (
            <div key={m.id} className="cl-member-card">
              <span className="cl-avatar" style={{ background: AVATAR[i % AVATAR.length] }}>{initials(m.name || m.email)}</span>
              <span className="cl-member-text"><strong>{m.name || m.email}{m.id === user?.uid ? ' (you)' : ''}</strong><small className="cl-muted">{m.team || (m.role === 'owner' ? 'All teams' : 'No team')} · {ago(m.lastSeen)}</small></span>
              {roleBadge(m)}
              {memberMenu(m)}
            </div>
          ))}
        </div>
      ) : (
        <div className="cl-table" role="table" aria-label="Members">
          <div className="cl-tr cl-th" role="row"><span>Name</span><span>Role</span><span>Team</span><span>Joined</span><span>Last seen</span><span /></div>
          {shown.map((m, i) => (
            <div key={m.id} className="cl-tr" role="row">
              <span className="cl-who"><span className="cl-avatar" style={{ background: AVATAR[i % AVATAR.length] }}>{initials(m.name || m.email)}</span><span><strong>{m.name || m.email}{m.id === user?.uid ? ' (you)' : ''}</strong>{m.name && isOwner && <small className="cl-muted">{m.email}</small>}</span></span>
              <span>{roleBadge(m)}</span>
              <span>{teamSelect(m)}</span>
              <span className="cl-muted">{monthYear(m.joinedAt)}</span>
              <span className="cl-muted">{ago(m.lastSeen)}</span>
              <span>{memberMenu(m)}</span>
            </div>
          ))}
          {!shown.length && <p className="cl-muted cl-pad">No members match “{search}”.</p>}
        </div>
      )}
    </section>
  );

  /* ----- teams ----- */
  const savedByText = (uids) => uids.map((u) => {
    if (u === user?.uid) return 'you';
    const m = members.find((x) => x.uid === u || x.id === u);
    return m ? (m.name || m.email || 'analyst').split(' ')[0] : 'analyst';
  }).join(', ');

  const dataBanner = canInvite && newDatasets.length > 0 && (
    <div className="cl-share-banner" role="status">
      <span>
        {club.sharingSetUp
          ? <><b>{newDatasets[0].name}</b>{newDatasets.length > 1 ? ` and ${newDatasets.length - 1} more` : ''} {newDatasets.length > 1 ? 'aren’t' : 'isn’t'} shared with the club yet.</>
          : <>Choose which datasets players and coaches see. <b>Until you do, they won’t see any games.</b></>}
      </span>
      {club.sharingSetUp && newDatasets.length === 1 && (
        <button type="button" className="cl-btn cl-btn-primary" disabled={sharingBusy} onClick={() => setShared(newDatasets[0].name, true)}>Share it</button>
      )}
      {club.sharingSetUp
        ? <button type="button" className="cl-link" disabled={sharingBusy} onClick={() => keepPrivate(newDatasets.map((d) => d.name))}>Keep private</button>
        : tab !== 'data' && <button type="button" className="cl-btn cl-btn-primary" onClick={() => setTab('data')}>Choose datasets</button>}
    </div>
  );

  const dataCard = (
    <section className="cl-card cl-share">
      <div className="cl-share-head">
        <h2>Shared with the club</h2>
        <p className="cl-muted">Players and coaches only see datasets that are switched on. Your other datasets stay private to you.</p>
      </div>
      {!datasetRows.length && <p className="cl-muted">No saved games yet. Datasets appear here once you or an analyst save a match.</p>}
      {datasetRows.length > 0 && (
        <div className="cl-share-list" role="list">
          {!isPhone && (
            <div className="cl-share-row is-head" aria-hidden="true">
              <span>Shared</span><span>Dataset</span><span>Saved by</span><span>Games</span><span>Last game</span>
            </div>
          )}
          {datasetRows.map((d) => (
            <div key={d.name} role="listitem" className={`cl-share-row ${d.shared ? 'is-on' : ''}`}>
              <label className="cl-switch cl-share-switch">
                <input type="checkbox" checked={d.shared} disabled={sharingBusy} onChange={(e) => setShared(d.name, e.target.checked)} aria-label={`Share ${d.name} with the club`} />
                <span className="cl-switch-ui" aria-hidden="true" />
              </label>
              <span className="cl-share-name">
                <strong>{d.name}</strong>
                <span>
                  <em className={d.shared ? 'is-shared' : ''}>{d.shared ? 'Shared' : 'Private'}</em>
                  {d.isNew && <em className="is-new">New</em>}
                  {isPhone
                    ? <small>{d.games} game{d.games === 1 ? '' : 's'} · {savedByText(d.savedBy)} · {d.last ? fmtShort(d.last) : '—'}</small>
                    : d.scouting > 0 && <small>{d.games - d.scouting} ours · {d.scouting} scouting</small>}
                </span>
              </span>
              {!isPhone && <span className="cl-muted">{savedByText(d.savedBy)}</span>}
              {!isPhone && <span>{d.games}</span>}
              {!isPhone && <span className="cl-muted">{d.last ? fmtShort(d.last) : '—'}</span>}
            </div>
          ))}
        </div>
      )}
      <p className="cl-muted cl-share-foot">New datasets start private. Switching one off hides its games from players straight away; nothing is deleted.</p>
    </section>
  );

  const playersSeeCard = canInvite && tab === 'data' && (
    <section className="cl-card cl-share-sees">
      <h2>What players see</h2>
      <div className="cl-share-stats">
        <span><strong>{sharedRows.reduce((n, d) => n + d.games, 0)}</strong><small>games</small></span>
        <span><strong>{sharedRows.length}</strong><small>dataset{sharedRows.length === 1 ? '' : 's'}</small></span>
        <span><strong>{sharedRows.reduce((n, d) => n + d.scouting, 0)}</strong><small>scouting games</small></span>
      </div>
      <p className="cl-muted">Home, Saved Games, Player Data, the GAA Dashboard and Opposition all use only these games.</p>
    </section>
  );

  const teamsCard = (
    <section className="cl-card cl-teams">
      <h2>Teams</h2>
      <div className="cl-chips">
        {(club.teams || []).map((t) => (
          <span key={t} className="cl-chip is-on">
            {t} · {members.filter((m) => m.team === t).length}
            {isOwner && <button type="button" className="cl-chip-x" aria-label={`Remove ${t}`} onClick={() => saveTeams(club.teams.filter((x) => x !== t))}>×</button>}
          </span>
        ))}
        {!(club.teams || []).length && <span className="cl-muted">No teams yet.</span>}
      </div>
      {isOwner && (
        <>
          <div className="cl-chips">
            {TEAM_OPTIONS.filter((t) => !(club.teams || []).includes(t)).map((t) => (
              <button key={t} type="button" className="cl-chip" onClick={() => saveTeams([...(club.teams || []), t])}>+ {t}</button>
            ))}
          </div>
          <div className="cl-other">
            <input value={newTeam} onChange={(e) => setNewTeam(e.target.value)} placeholder="Other team, e.g. Hurling" maxLength={40} aria-label="New team" />
            <button type="button" className="cl-btn" disabled={!newTeam.trim()} onClick={() => { saveTeams([...(club.teams || []), newTeam.trim()]); setNewTeam(''); }}>Add team</button>
          </div>
          <button type="button" className="cl-link" onClick={renameClub}>Change club name</button>
        </>
      )}
    </section>
  );

  const historyCard = isOwner && tab === 'plan' && (
    <section className="cl-card cl-history">
      <h2>History</h2>
      {history.length ? history.map((h) => (
        <span key={h.id} className="cl-history-row"><b>{toDate(h.at)?.toLocaleDateString('en-IE') || 'Just now'}</b> · {h.text} <span className="cl-muted">({h.byName})</span></span>
      )) : <span className="cl-muted">Nothing yet.</span>}
    </section>
  );

  const viewerCard = !canInvite && (
    <section className="cl-card cl-viewer">
      <h2>You're a {ROLE_LABEL[role] || 'member'}</h2>
      <p>You can see all of {club.name}'s matches, shot maps and player data. Star players in Player Data to follow them on Home.</p>
      <div className="cl-two">
        <button type="button" className="cl-btn cl-btn-primary" onClick={() => navigate('/player-data-gaa')}>Player Data</button>
        <button type="button" className="cl-btn" onClick={() => navigate('/analysis/gaa-dashboard')}>GAA Analysis</button>
      </div>
      <button type="button" className="cl-link is-danger" onClick={doLeave}>Leave {club.name}</button>
    </section>
  );

  return (
    <div className={`cl-page ${isPhone ? 'is-phone' : ''}`}>
      <header className="cl-header cl-club-head">
        {crest}
        <div>
          <h1>{club.name}</h1>
          <span className="cl-muted">{[club.type === 'county' ? 'County team' : null, club.county, teamsText, `${members.length || club.memberCount || 1} member${(members.length || 1) === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</span>
        </div>
        <span className="cl-spacer" />
        {tabs.length > 1 && (
          <div className="cl-tabs" role="tablist">
            {tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>{l}</button>)}
          </div>
        )}
      </header>

      {!status.active && (
        <div className="cl-alert is-warn" role="status">
          {club.name}'s plan isn't active ({status.label.toLowerCase()}). Everyone can still view the data, but tagging and uploads are paused.
          {isOwner && <button type="button" className="cl-link" onClick={payNow}>Sort it out</button>}
        </div>
      )}

      <div className={`cl-layout ${canInvite && !(isPhone && tab === 'data') ? '' : 'is-single'}`}>
        <div className="cl-col-main">
          {dataBanner}
          {tab === 'data' && dataCard}
          {tab === 'data' && isPhone && playersSeeCard}
          {tab === 'members' && (canInvite ? membersCard : viewerCard)}
          {tab === 'teams' && teamsCard}
          {tab === 'teams' && (
            <TeamNames
              teams={teamNameRows}
              settings={scouting}
              canEdit={role === 'owner' || role === 'analyst'}
              onSave={saveScouting}
              showPlayersToggle
              ourCount={clubGames.length - scoutCount}
              scoutCount={scoutCount}
            />
          )}
          {tab === 'plan' && planCard}
          {tab === 'plan' && historyCard}
        </div>
        {canInvite && !(isPhone && tab === 'data') && (
          <div className="cl-col-side">
            {playersSeeCard}
            {inviteCard}
            {recentCard}
            {tab !== 'plan' && planCard}
            {role === 'analyst' && <button type="button" className="cl-link is-danger" onClick={doLeave}>Leave {club.name}</button>}
          </div>
        )}
      </div>
    </div>
  );
}
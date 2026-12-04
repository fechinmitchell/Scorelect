// src/Profile.js
// Profile: account details, your data at a glance, a few settings, and sign out.
// Laptop: two columns. Phone: one column with large buttons.
import React, { useContext, useEffect, useMemo, useState } from 'react';
import { getAuth, signOut, updateProfile, sendPasswordResetEmail } from 'firebase/auth';
import { useNavigate } from 'react-router-dom';
import Swal from 'sweetalert2';
import { FaCrown } from 'react-icons/fa';
import { useAuth } from './AuthContext';
import { SavedGamesContext } from './components/SavedGamesContext';
import useIsPhone from './components/useIsPhone';
import './Profile.css';

const LAST_DATASET_KEY = 'gaaDashboard.lastDataset';
const COLORS_KEY = 'gaaDashboard.markerColors';
const SWAL = { background: '#1a1a2e', color: '#ffffff', confirmButtonColor: '#8b5cf6' };

const toast = (title, icon = 'success') =>
  Swal.fire({ toast: true, position: 'top', timer: 2600, showConfirmButton: false, icon, title, ...SWAL });

function fmtDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function initialsOf(name, email) {
  const src = (name || email || '?').trim();
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || '?') + (name && parts[1] ? parts[1][0] : '')).toUpperCase();
}

const Profile = ({ onLogout }) => {
  const { currentUser, userData } = useAuth();
  const { datasets = {}, loading: gamesLoading } = useContext(SavedGamesContext) || {};
  const navigate = useNavigate();
  const isPhone = useIsPhone();

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [displayName, setDisplayName] = useState(currentUser?.displayName || '');
  const [defaultDataset, setDefaultDataset] = useState(() => {
    try { return localStorage.getItem(LAST_DATASET_KEY) || ''; } catch { return ''; }
  });

  useEffect(() => {
    if (!currentUser) navigate('/signin');
  }, [currentUser, navigate]);

  useEffect(() => { setDisplayName(currentUser?.displayName || ''); }, [currentUser]);

  /* ----- your data ----- */
  const data = useMemo(() => {
    const list = Object.entries(datasets || {}).map(([name, info]) => ({
      name,
      games: (info?.games || []).filter((g) => g.sport === 'GAA'),
    })).filter((d) => d.games.length);
    const games = list.flatMap((d) => d.games);
    const dates = games.map((g) => new Date(g.matchDate)).filter((d) => !Number.isNaN(d.getTime())).sort((a, b) => b - a);
    return {
      datasetNames: list.map((d) => d.name).sort((a, b) => a.localeCompare(b)),
      datasets: list.length,
      games: games.length,
      shots: games.reduce((n, g) => n + (Number(g.gameDataCount) || 0), 0),
      latest: dates[0] || null,
    };
  }, [datasets]);

  /* ----- actions ----- */
  const startEditName = () => { setNameDraft(displayName); setEditingName(true); };

  const saveName = async () => {
    const name = nameDraft.trim();
    if (!name || !currentUser) { setEditingName(false); return; }
    setSavingName(true);
    try {
      await updateProfile(currentUser, { displayName: name });
      setDisplayName(name);
      setEditingName(false);
      toast('Name updated');
    } catch (e) {
      console.error(e);
      Swal.fire({ title: 'Error', text: 'Could not update your name. Please try again.', icon: 'error', ...SWAL });
    } finally {
      setSavingName(false);
    }
  };

  const resetPassword = async () => {
    if (!currentUser?.email) return;
    const res = await Swal.fire({
      title: 'Change password?',
      text: `We'll email a reset link to ${currentUser.email}.`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Send link',
      ...SWAL,
    });
    if (!res.isConfirmed) return;
    try {
      await sendPasswordResetEmail(getAuth(), currentUser.email);
      toast('Reset link sent. Check your email.');
    } catch (e) {
      console.error(e);
      Swal.fire({ title: 'Error', text: e.message || 'Could not send the email.', icon: 'error', ...SWAL });
    }
  };

  const chooseDefault = (name) => {
    setDefaultDataset(name);
    try {
      if (name) localStorage.setItem(LAST_DATASET_KEY, name);
      else localStorage.removeItem(LAST_DATASET_KEY);
    } catch { /* ignore */ }
    toast(name ? `${name} opens first` : 'Default cleared');
  };

  const resetColours = () => {
    try { localStorage.removeItem(COLORS_KEY); } catch { /* ignore */ }
    toast('Shot map colours reset');
  };

  const refreshSeason = () => {
    try {
      Object.keys(sessionStorage).filter((k) => k.startsWith('home.season.')).forEach((k) => sessionStorage.removeItem(k));
    } catch { /* ignore */ }
    toast('Home will recalculate the season next time');
  };

  const logout = async () => {
    const res = await Swal.fire({
      title: 'Sign out?',
      text: 'You can sign back in at any time.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Sign out',
      ...SWAL,
      confirmButtonColor: '#ff5a5a',
    });
    if (!res.isConfirmed) return;
    try {
      await signOut(getAuth());
      if (onLogout) onLogout();
      navigate('/signin');
    } catch (error) {
      console.error('Error signing out:', error);
      Swal.fire({ title: 'Error', text: `Error signing out: ${error.message}`, icon: 'error', ...SWAL });
    }
  };

  const pageClass = `pf-page ${isPhone ? 'is-phone' : ''}`;

  if (!currentUser || !userData) {
    return (
      <div className={pageClass}>
        <header className="pf-header"><h1 className="pf-title">Profile</h1></header>
        <section className="pf-card pf-loading" aria-busy="true"><div className="pf-spinner" /><p>Loading your profile…</p></section>
      </div>
    );
  }

  const shownName = displayName || currentUser.email?.split('@')[0] || 'Your account';
  const meta = currentUser.metadata || {};

  /* ============================== cards ============================== */
  const accountCard = (
    <section className="pf-card pf-account" aria-label="Account">
      <div className="pf-avatar" aria-hidden="true">{initialsOf(displayName, currentUser.email)}</div>
      <div className="pf-who">
        {editingName ? (
          <form className="pf-name-edit" onSubmit={(e) => { e.preventDefault(); saveName(); }}>
            <label className="pf-visually-hidden" htmlFor="pf-name">Your name</label>
            <input id="pf-name" value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} placeholder="Your name" maxLength={60} autoFocus />
            <button type="submit" className="pf-btn pf-btn-primary pf-btn-sm" disabled={savingName}>{savingName ? 'Saving…' : 'Save'}</button>
            <button type="button" className="pf-link" onClick={() => setEditingName(false)}>Cancel</button>
          </form>
        ) : (
          <div className="pf-name-row">
            <h2>{shownName}</h2>
            <button type="button" className="pf-link" onClick={startEditName}>{displayName ? 'Edit name' : 'Add your name'}</button>
          </div>
        )}
        <span className="pf-email">{currentUser.email}</span>
        <span className="pf-badge"><FaCrown aria-hidden="true" /> Full access</span>
      </div>
      <dl className="pf-facts">
        <div><dt>Member since</dt><dd>{fmtDate(meta.creationTime)}</dd></div>
        <div><dt>Last signed in</dt><dd>{fmtDate(meta.lastSignInTime)}</dd></div>
      </dl>
    </section>
  );

  const dataCard = (
    <section className="pf-card pf-data" aria-label="Your data">
      <h3>Your data</h3>
      <div className="pf-tiles">
        <div className="pf-tile"><span>Datasets</span><strong>{gamesLoading ? '…' : data.datasets}</strong></div>
        <div className="pf-tile"><span>Games</span><strong>{gamesLoading ? '…' : data.games}</strong></div>
        <div className="pf-tile"><span>Shots tagged</span><strong>{gamesLoading ? '…' : data.shots.toLocaleString()}</strong></div>
        <div className="pf-tile"><span>Latest game</span><strong className="pf-tile-small">{data.latest ? fmtDate(data.latest) : '—'}</strong></div>
      </div>
      <div className="pf-actions">
        <button type="button" className="pf-btn" onClick={() => navigate('/saved-games')}>Saved games</button>
        <button type="button" className="pf-btn" onClick={() => navigate('/analysis/gaa-dashboard')}>Open GAA Analysis</button>
      </div>
    </section>
  );

  const settingsCard = (
    <section className="pf-card pf-settings" aria-label="Settings">
      <h3>Settings</h3>
      <div className="pf-setting">
        <div>
          <strong>Dataset to open first</strong>
          <small>Used by Home and GAA Analysis. It also changes when you pick a dataset there.</small>
        </div>
        <select value={defaultDataset} onChange={(e) => chooseDefault(e.target.value)} aria-label="Dataset to open first" disabled={!data.datasetNames.length}>
          <option value="">{data.datasetNames.length ? 'Automatic' : 'No datasets yet'}</option>
          {data.datasetNames.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </div>
      <div className="pf-setting">
        <div>
          <strong>Shot map colours</strong>
          <small>Go back to the standard green, yellow and red.</small>
        </div>
        <button type="button" className="pf-btn pf-btn-sm" onClick={resetColours}>Reset</button>
      </div>
      <div className="pf-setting">
        <div>
          <strong>Season figures on Home</strong>
          <small>Recalculate them after you edit a game.</small>
        </div>
        <button type="button" className="pf-btn pf-btn-sm" onClick={refreshSeason}>Refresh</button>
      </div>
    </section>
  );

  const securityCard = (
    <section className="pf-card pf-security" aria-label="Account and help">
      <h3>Account and help</h3>
      <button type="button" className="pf-row" onClick={resetPassword}>
        <span><strong>Change password</strong><small>We'll email you a reset link</small></span><b aria-hidden="true">›</b>
      </button>
      <button type="button" className="pf-row" onClick={() => navigate('/howto')}>
        <span><strong>How To guides</strong><small>Tagging, analysis and the numbers</small></span><b aria-hidden="true">›</b>
      </button>
      <button type="button" className="pf-btn pf-btn-danger pf-btn-block" onClick={logout}>Sign out</button>
    </section>
  );

  return (
    <div className={pageClass}>
      <header className="pf-header"><h1 className="pf-title">Profile</h1></header>
      {isPhone ? (
        <>
          {accountCard}
          {dataCard}
          {settingsCard}
          {securityCard}
        </>
      ) : (
        <div className="pf-grid">
          <div className="pf-col">{accountCard}{securityCard}</div>
          <div className="pf-col">{dataCard}{settingsCard}</div>
        </div>
      )}
    </div>
  );
};

export default Profile;
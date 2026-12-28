// src/components/ClubCode.js
// First steps for someone who isn't in a club: who they are, then their club code (or skip).
// (The invite link page, /join/:code, is src/JoinClub.js.)
// Home shows <Welcome>; the Club page shows just <JoinClubForm>.
import React, { useState } from 'react';
import PropTypes from 'prop-types';
import Swal from 'sweetalert2';
import { useClub } from './ClubContext';
import './ClubCode.css';

const SWAL = { background: '#1a1a2e', color: '#ffffff', confirmButtonColor: '#8b5cf6' };

export const ACCOUNT_TYPES = [
  { id: 'player', label: "I'm a player", text: 'See your scores, shots and expected score' },
  { id: 'coach', label: "I'm a coach", text: "See your team's matches and players" },
  { id: 'analyst', label: "I'm an analyst", text: 'Tag matches and share them with a club' },
];

const askMessage = () => `Hi, I've signed up to Scorelect (${window.location.origin}). Could you send me our club's invite link or code? It's on the Club page.`;

export function JoinClubForm({ onSkip, onBack }) {
  const { joinClub } = useClub();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [askOpen, setAskOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await joinClub(code);
      Swal.fire({ toast: true, position: 'top', timer: 3500, showConfirmButton: false, icon: 'success', title: res.already ? `You're already in ${res.clubName}` : `You've joined ${res.clubName}`, ...SWAL });
    } catch (err) {
      setError(err.message || 'Could not join the club. Please try again.');
      setBusy(false);
    }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(askMessage()); setCopied(true); } catch { setCopied(false); }
  };

  return (
    <form className="jc-form" onSubmit={submit}>
      <h2>Join your club</h2>
      <p>Enter the code from your coach or analyst, or paste the invite link.</p>
      <div className="jc-row">
        <input
          aria-label="Club code or invite link"
          value={code}
          onChange={(e) => { setCode(e.target.value); setError(''); }}
          placeholder="e.g. K7M2QX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
        />
        <button type="submit" className="jc-btn is-primary" disabled={busy || !code.trim()}>{busy ? 'Joining…' : 'Join'}</button>
      </div>
      {error && <p className="jc-error" role="alert">{error}</p>}
      <p className="jc-small">Everyone joins as a player. If you're a coach, ask the club owner to change your role.</p>

      <div className="jc-links">
        <button type="button" className="jc-link" aria-expanded={askOpen} onClick={() => setAskOpen((v) => !v)}>I don't have a code</button>
        {onSkip && <button type="button" className="jc-link" onClick={onSkip}>Look around first</button>}
        {onBack && <button type="button" className="jc-link" onClick={onBack}>Back</button>}
      </div>

      {askOpen && (
        <div className="jc-ask">
          <strong>Send this to your coach or analyst</strong>
          <p>{askMessage()}</p>
          <div className="jc-row">
            <a className="jc-btn" href={`https://wa.me/?text=${encodeURIComponent(askMessage())}`} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>
            <button type="button" className="jc-btn" onClick={copy}>{copied ? 'Copied' : 'Copy message'}</button>
          </div>
        </div>
      )}
    </form>
  );
}
JoinClubForm.propTypes = { onSkip: PropTypes.func, onBack: PropTypes.func };
JoinClubForm.defaultProps = { onSkip: undefined, onBack: undefined };

export default function Welcome({ onDone }) {
  const { accountType, saveProfile } = useClub();
  const [asking, setAsking] = useState(!accountType);

  const pick = (id) => {
    saveProfile({ accountType: id });
    if (id === 'analyst') onDone(); else setAsking(false);
  };
  const skip = () => { saveProfile({ joinSkipped: true }); onDone(); };

  return (
    <section className="jc-card">
      {asking ? (
        <>
          <h2>What brings you to Scorelect?</h2>
          <div className="jc-types">
            {ACCOUNT_TYPES.map((t) => (
              <button key={t.id} type="button" className="jc-type" onClick={() => pick(t.id)}>
                <strong>{t.label}</strong><span>{t.text}</span>
              </button>
            ))}
          </div>
        </>
      ) : <JoinClubForm onSkip={skip} onBack={() => setAsking(true)} />}
    </section>
  );
}
Welcome.propTypes = { onDone: PropTypes.func.isRequired };
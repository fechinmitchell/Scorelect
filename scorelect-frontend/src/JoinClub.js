// src/JoinClub.js
// /join/:code — opened from the club's invite link.
// Signed in: you join straight away. Not signed in: create a free account or sign in,
// and you're added to the club as soon as you're in.
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useClub, PENDING_INVITE_KEY } from './components/ClubContext';
import { getInvite, initials, joinWithCode, normaliseCode } from './components/clubs';
import useIsPhone from './components/useIsPhone';
import './Club.css';

const SEE = [
  'Every match the club tags, with shot maps',
  'Star players to follow their scores',
  'How the team is trending this season',
  'You can\'t change or delete anything',
];

export default function JoinClub() {
  const { code: raw } = useParams();
  const code = normaliseCode(raw);
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const { user, loading: clubLoading, refresh, switchClub } = useClub();
  const [invite, setInvite] = useState(null);
  const [state, setState] = useState('loading'); // loading | invalid | ready | joining | joined | error
  const [message, setMessage] = useState('');
  const tried = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getInvite(code)
      .then((inv) => {
        if (cancelled) return;
        if (!inv || !inv.active) { setState('invalid'); return; }
        setInvite(inv);
        setState('ready');
      })
      .catch(() => { if (!cancelled) setState('invalid'); });
    return () => { cancelled = true; };
  }, [code]);

  // Already signed in: join straight away
  useEffect(() => {
    if (state !== 'ready' || !user || clubLoading || tried.current) return;
    tried.current = true;
    setState('joining');
    joinWithCode(user, code)
      .then(async (res) => {
        try { localStorage.removeItem(PENDING_INVITE_KEY); } catch { /* ignore */ }
        await refresh();
        await switchClub(res.clubId);
        setMessage(res.already ? `You're already in ${res.clubName}.` : `You've joined ${res.clubName}.`);
        setState('joined');
      })
      .catch((e) => { setMessage(e.message); setState('error'); });
  }, [state, user, clubLoading, code, refresh, switchClub]);

  const goSign = (path) => {
    try { localStorage.setItem(PENDING_INVITE_KEY, code); } catch { /* ignore */ }
    navigate(path);
  };

  const colours = invite?.colours?.length ? invite.colours : ['#2f8f4e', '#f4f4f4'];
  const pageClass = `cl-page cl-join-page ${isPhone ? 'is-phone' : ''}`;

  if (state === 'loading') {
    return <div className={pageClass}><section className="cl-card cl-empty"><div className="cl-spinner" /><p>Opening your invite…</p></section></div>;
  }
  if (state === 'invalid') {
    return (
      <div className={pageClass}>
        <section className="cl-card cl-empty">
          <h2>This invite link doesn't work</h2>
          <p>It may have been replaced with a new one. Ask your club's analyst to send the latest link.</p>
          <button type="button" className="cl-btn" onClick={() => navigate('/')}>Go to Scorelect</button>
        </section>
      </div>
    );
  }

  return (
    <div className={pageClass}>
      <section className="cl-join">
        <div className="cl-join-banner" style={{ background: `linear-gradient(160deg, ${colours[0]} 0%, ${colours[0]}cc 45%, #0f0f1a 100%)` }}>
          <span className="cl-crest is-huge" style={{ background: colours[0], color: colours[1], borderColor: colours[1] }}>{initials(invite.clubName)}</span>
        </div>
        <div className="cl-join-body">
          <span className="cl-muted">{invite.ownerName ? `${invite.ownerName} invited you to` : 'You\'ve been invited to'}</span>
          <h1>{invite.clubName}</h1>
          <span className="cl-muted">{[invite.type === 'county' ? 'County team' : null, invite.county, (invite.teams || []).join(', ')].filter(Boolean).join(' · ')}</span>

          {state === 'joined' ? (
            <>
              <div className="cl-alert is-ok" role="status">{message}</div>
              <button type="button" className="cl-btn cl-btn-primary cl-btn-block" onClick={() => navigate('/')}>Go to Home</button>
              <button type="button" className="cl-btn cl-btn-block" onClick={() => navigate('/player-data-gaa')}>See Player Data</button>
            </>
          ) : state === 'joining' ? (
            <div className="cl-alert" role="status"><span className="cl-spinner is-small" /> Adding you to {invite.clubName}…</div>
          ) : state === 'error' ? (
            <>
              <div className="cl-alert is-error" role="alert">{message}</div>
              <button type="button" className="cl-btn cl-btn-block" onClick={() => navigate('/')}>Go to Home</button>
            </>
          ) : (
            <>
              <div className="cl-card cl-see">
                <strong>As a player you can see</strong>
                <ul>{SEE.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
              <button type="button" className="cl-btn cl-btn-primary cl-btn-block" onClick={() => goSign('/signup')}>Join free with email</button>
              <button type="button" className="cl-btn cl-btn-block" onClick={() => goSign('/signin')}>I already have an account</button>
              <small className="cl-muted cl-center">Joining is free for players and coaches.<br />Only the club's analyst pays.</small>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
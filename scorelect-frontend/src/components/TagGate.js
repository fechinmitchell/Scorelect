// src/components/TagGate.js
// Wraps every tagging page. Only the owner and analysts of a club with a live plan or trial get
// through (and Scorelect admins). Everyone else sees why, and what to do next.
// This only controls the screen: the server must make the same check before it saves a game.
import React, { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useClub } from './ClubContext';
import { TRIAL_DAYS } from './clubs';
import './ClubCode.css';

const Message = ({ title, text, children }) => (
  <div style={{ maxWidth: 720, margin: '0 auto', padding: '72px 16px 32px' }}>
    <section className="jc-card jc-form">
      <h2>{title}</h2>
      <p>{text}</p>
      <div className="jc-row">{children}</div>
    </section>
  </div>
);

export default function TagGate({ children }) {
  const club = useClub();
  const navigate = useNavigate();
  // Once the pitch is open it stays open, so a plan that ends mid-match can't wipe unsaved shots
  const openedFor = useRef(null);
  const uid = club.user?.uid || null;
  if (uid && club.canTag) openedFor.current = uid;
  if (uid && openedFor.current === uid) return children;

  const button = (label, onClick, primary) => (
    <button type="button" className={`jc-btn ${primary ? 'is-primary' : ''}`} onClick={onClick}>{label}</button>
  );
  const analyse = (primary) => button('Open GAA Analysis', () => navigate('/analysis/gaa-dashboard'), primary);

  if (club.clubsError && !club.activeClub) {
    return (
      <Message title="We couldn't check your club" text="Check your internet connection, then try again.">
        {button('Try again', club.refresh, true)}
      </Message>
    );
  }
  if (!club.clubsReady || (!club.activeClub && !club.hasNoClub) || (club.hasNoClub && !club.profileReady)) {
    return <p role="status" style={{ padding: 72, textAlign: 'center', color: '#b6b3c4' }}>Loading…</p>;
  }

  if (club.hasNoClub) {
    if (['player', 'coach'].includes(club.accountType)) {
      return (
        <Message title="Only club analysts can tag matches" text="Join your club to see the matches your analyst has tagged.">
          {button('Enter club code', () => navigate('/club'), true)}
          {analyse()}
        </Message>
      );
    }
    return (
      <Message
        title="You need a club to tag matches"
        text={`Set up your club to start a free ${TRIAL_DAYS}-day trial. If it's already on Scorelect, join with its code and ask the owner to make you an analyst.`}
      >
        {button('Set up a club', () => navigate('/club/new'), true)}
        {button('Enter club code', () => navigate('/club'))}
      </Message>
    );
  }

  const name = club.activeClub?.name || 'Your club';
  if (club.isViewer) {
    return (
      <Message title="Only club analysts can tag matches" text={`You can see everything ${name} has shared. If you should be tagging, ask the club owner to make you an analyst.`}>
        {analyse(true)}
      </Message>
    );
  }
  const owner = club.role === 'owner';
  const reason = { 'Trial ended': `${name}'s free trial has ended`, 'Waiting for payment': `${name}'s plan hasn't been paid yet`, 'Waiver ended': `${name}'s free period has ended` }[club.status.label] || `${name}'s plan has run out`;
  return (
    <Message
      title={reason}
      text={`Tagging is paused until the plan is paid. ${owner ? '' : `Ask ${club.activeClub?.ownerName || 'the club owner'} to sort it out. `}Your saved matches and analysis are still here.`}
    >
      {owner && button('Go to plan and billing', () => navigate('/club', { state: { tab: 'plan' } }), true)}
      {analyse(!owner)}
    </Message>
  );
}

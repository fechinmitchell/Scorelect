// src/SignUp.js
// Say whether you're a player, coach or analyst. Analysts pick Free (just you) or Club (set up
// your club next). Players and coaches enter their club code on Home after signing up.
// Opened from a club invite link: no plan choice, you join that club for free.
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAuth, createUserWithEmailAndPassword, updateProfile } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { firestore } from './firebase';
import AuthShell, { PasswordField, authErrorText } from './AuthShell';
import { PENDING_INVITE_KEY, useClub } from './components/ClubContext';
import { ACCOUNT_TYPES } from './components/ClubCode';
import { CLUB_PRICE_EUR, FREE_LIMITS, getInvite } from './components/clubs';

const PLANS = [
  {
    id: 'free',
    name: 'Free',
    price: '€0',
    per: '',
    points: ['Tag and analyse your matches', `Save ${FREE_LIMITS.games} games`, `${FREE_LIMITS.downloads} download`],
  },
  {
    id: 'club',
    name: 'Club',
    price: `€${CLUB_PRICE_EUR}`,
    per: '/ year',
    points: ['For a club or county team', 'Players and coaches join free', 'Unlimited games and downloads'],
  },
];

const SignUp = () => {
  const [accountType, setAccountType] = useState('');
  const [plan, setPlan] = useState('free');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [invite, setInvite] = useState(null);
  const navigate = useNavigate();
  const { reloadProfile } = useClub();
  const isAnalyst = accountType === 'analyst';
  const auth = getAuth();

  // Came from a club invite link?
  useEffect(() => {
    let code = null;
    try { code = localStorage.getItem(PENDING_INVITE_KEY); } catch { /* ignore */ }
    if (!code) return;
    getInvite(code).then((inv) => { if (inv && inv.active) setInvite(inv); }).catch(() => {});
  }, []);

  const tooShort = password.length > 0 && password.length < 6;
  const mismatch = confirmPassword.length > 0 && password !== confirmPassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!invite && !accountType) { setError('Choose player, coach or analyst.'); return; }
    if (password.length < 6) { setError('Choose a password with at least 6 characters.'); return; }
    if (password !== confirmPassword) { setError('The two passwords don\'t match.'); return; }

    setLoading(true);
    try {
      const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const name = fullName.trim();
      if (name) {
        try { await updateProfile(user, { displayName: name }); } catch (nameErr) { console.warn(nameErr); }
      }
      // Same record as before: role stays 'paid' for the database rules.
      // Paying is now per club (on the club's record), so every person starts as 'free'.
      await setDoc(doc(firestore, 'users', user.uid), {
        email: user.email,
        fullName: name,
        role: 'paid',
        subscriptionType: 'free',
        createdAt: new Date().toISOString(),
        ...(invite ? {} : { accountType }),
      }, { merge: true });
      // The app read this record before it was saved, so read it again
      try { await reloadProfile(); } catch (profileErr) { console.warn(profileErr); }

      if (invite) {
        setNotice(`Account created. Adding you to ${invite.clubName}…`);
        navigate('/');                // the club app joins you to the club from the saved invite
      } else if (isAnalyst && plan === 'club') {
        navigate('/club/new');
      } else {
        navigate('/');
      }
    } catch (err) {
      console.error('Error signing up:', err);
      setError(authErrorText(err));
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <form onSubmit={handleSubmit} className="au-form">
        <div className="au-head">
          <h2>{invite ? `Join ${invite.clubName}` : 'Create your account'}</h2>
          <p>{invite ? 'Make a free account and you\'re straight in. Only the club\'s analyst pays.' : 'Free for players and coaches.'}</p>
        </div>

        {!invite && (
        <fieldset className="au-plans">
          <legend>What brings you to Scorelect?</legend>
          {ACCOUNT_TYPES.map((t) => (
            <label key={t.id} className={`au-plan ${accountType === t.id ? 'is-on' : ''}`}>
              <input type="radio" name="accountType" value={t.id} checked={accountType === t.id} onChange={() => setAccountType(t.id)} />
              <span className="au-plan-top"><strong>{t.label}</strong></span>
              <ul><li>{t.text}</li></ul>
            </label>
          ))}
        </fieldset>
        )}

        {!invite && isAnalyst && (
        <fieldset className="au-plans">
          <legend>Choose a plan</legend>
          {PLANS.map((p) => (
            <label key={p.id} className={`au-plan ${plan === p.id ? 'is-on' : ''}`}>
              <input type="radio" name="plan" value={p.id} checked={plan === p.id} onChange={() => setPlan(p.id)} />
              <span className="au-plan-top">
                <strong>{p.name}</strong>
                <span className="au-price">{p.price}<small>{p.per}</small></span>
              </span>
              <ul>{p.points.map((pt) => <li key={pt}>{pt}</li>)}</ul>
            </label>
          ))}
        </fieldset>
        )}

        {error && <div className="au-alert is-error" role="alert">{error}</div>}
        {notice && <div className="au-alert is-ok" role="status">{notice}</div>}

        <div className="au-field">
          <label htmlFor="au-name">Full name</label>
          <input id="au-name" type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" required />
        </div>
        <div className="au-field">
          <label htmlFor="au-email">Email</label>
          <input id="au-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </div>
        <PasswordField
          id="au-password"
          label="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          hint="At least 6 characters"
          invalid={tooShort}
        />
        <PasswordField
          id="au-confirm"
          label="Confirm password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          autoComplete="new-password"
          hint={mismatch ? 'The passwords don\'t match' : undefined}
          invalid={mismatch}
        />

        <button type="submit" className="au-btn au-btn-primary" disabled={loading}>
          {loading ? 'Creating account…' : invite ? `Create account and join ${invite.clubName}` : isAnalyst && plan === 'club' ? 'Create account, then set up my club' : 'Create free account'}
        </button>
        {!invite && isAnalyst && plan === 'club' && <p className="au-fine">You'll set up your club next. Payment comes after that.</p>}

        <div className="au-switch">
          <span>Already have an account?</span>
          <button type="button" className="au-link" onClick={() => navigate('/signin')}>Sign in</button>
        </div>
      </form>
    </AuthShell>
  );
};

export default SignUp;
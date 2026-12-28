// src/SignIn.js
import React, { useEffect, useState } from 'react';
import { getAuth, signInWithEmailAndPassword, sendPasswordResetEmail } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import { firestore } from './firebase';
import AuthShell, { PasswordField, authErrorText } from './AuthShell';
import { PENDING_INVITE_KEY, useClub } from './components/ClubContext';
import { getInvite } from './components/clubs';

const SignIn = () => {
  const [mode, setMode] = useState('signin'); // 'signin' | 'reset'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [invite, setInvite] = useState(null);
  const navigate = useNavigate();
  const { startGuest } = useClub();
  const auth = getAuth();

  // Came from a club invite link? You're added to the club once you're signed in.
  useEffect(() => {
    let code = null;
    try { code = localStorage.getItem(PENDING_INVITE_KEY); } catch { /* ignore */ }
    if (!code) return;
    getInvite(code).then((inv) => { if (inv && inv.active) setInvite(inv); }).catch(() => {});
  }, []);

  const switchMode = (m) => { setMode(m); setError(''); setNotice(''); };

  const handleSignIn = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const { user } = await signInWithEmailAndPassword(auth, email.trim(), password);
      // Make sure the user document has the email on it
      try {
        const ref = doc(firestore, 'users', user.uid);
        const snap = await getDoc(ref);
        if (!snap.exists() || !snap.data().email) await setDoc(ref, { email: user.email }, { merge: true });
      } catch (docErr) {
        console.warn('Could not update the user record', docErr); // not a reason to stop sign-in
      }
      navigate('/');
    } catch (err) {
      console.error('Error signing in:', err);
      setError(authErrorText(err));
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setNotice(`If there's an account for ${email.trim()}, a reset link is on its way. Check your inbox and spam folder.`);
    } catch (err) {
      console.error('Error sending password reset email:', err);
      if (err.code === 'auth/user-not-found') {
        // Don't reveal whether an account exists
        setNotice(`If there's an account for ${email.trim()}, a reset link is on its way. Check your inbox and spam folder.`);
      } else {
        setError(authErrorText(err));
      }
    } finally {
      setLoading(false);
    }
  };

  if (mode === 'reset') {
    return (
      <AuthShell>
        <form onSubmit={handleReset} className="au-form">
          <div className="au-head">
            <h2>Reset your password</h2>
            <p>Enter your email and we'll send you a link to choose a new password.</p>
          </div>
          {error && <div className="au-alert is-error" role="alert">{error}</div>}
          {notice && <div className="au-alert is-ok" role="status">{notice}</div>}
          <div className="au-field">
            <label htmlFor="au-reset-email">Email</label>
            <input id="au-reset-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required autoFocus />
          </div>
          <button type="submit" className="au-btn au-btn-primary" disabled={loading}>{loading ? 'Sending…' : 'Send reset link'}</button>
          <button type="button" className="au-link au-center" onClick={() => switchMode('signin')}>← Back to sign in</button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <form onSubmit={handleSignIn} className="au-form">
        <div className="au-head">
          <h2>{invite ? `Sign in to join ${invite.clubName}` : 'Sign in'}</h2>
          <p>{invite ? 'You\'ll be added to the club as soon as you\'re signed in.' : 'Welcome back. Your matches are waiting.'}</p>
        </div>
        {error && <div className="au-alert is-error" role="alert">{error}</div>}
        <div className="au-field">
          <label htmlFor="au-email">Email</label>
          <input id="au-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </div>
        <PasswordField id="au-password" label="Password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        <button type="button" className="au-link au-right" onClick={() => switchMode('reset')}>Forgot password?</button>
        <button type="submit" className="au-btn au-btn-primary" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'}</button>
        <div className="au-switch">
          <span>New to Scorelect?</span>
          <button type="button" className="au-link" onClick={() => navigate('/signup')}>Create an account</button>
        </div>
        {!invite && (
          <>
            <div className="au-note">
              <strong>Got a club code?</strong>
              <span>Create a free account first. You'll enter the code right after.</span>
            </div>
            <button type="button" className="au-link au-center" onClick={() => { startGuest(); navigate('/dashboard'); }}>Look around without an account</button>
          </>
        )}
      </form>
    </AuthShell>
  );
};

export default SignIn;
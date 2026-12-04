// src/SignUp.js
// Pick a plan (Free or Pro), then one form. Pro goes on to Stripe after the account is made.
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAuth, createUserWithEmailAndPassword, updateProfile } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { firestore } from './firebase';
import AuthShell, { PasswordField, authErrorText } from './AuthShell';

const STRIPE_PRO_URL = 'https://buy.stripe.com/9AQcQEbrCdMJ5567ss';

const PLANS = [
  {
    id: 'free',
    name: 'Free',
    price: '€0',
    per: '',
    points: ['Tag matches on the pitch', 'GAA Analysis and Player Data', 'Save your games'],
  },
  {
    id: 'pro',
    name: 'Pro',
    price: '€5',
    per: '/ month ($5.50)',
    points: ['Unlimited data downloads', 'Unlimited saved games', 'Priority support', 'No ads'],
  },
];

const SignUp = () => {
  const [plan, setPlan] = useState('free');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const navigate = useNavigate();
  const auth = getAuth();

  const tooShort = password.length > 0 && password.length < 6;
  const mismatch = confirmPassword.length > 0 && password !== confirmPassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (password.length < 6) { setError('Choose a password with at least 6 characters.'); return; }
    if (password !== confirmPassword) { setError('The two passwords don\'t match.'); return; }

    setLoading(true);
    try {
      const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const name = fullName.trim();
      if (name) {
        try { await updateProfile(user, { displayName: name }); } catch (nameErr) { console.warn(nameErr); }
      }
      // Same record as before: role stays 'paid' for the database rules,
      // subscriptionType says what the user actually has
      await setDoc(doc(firestore, 'users', user.uid), {
        email: user.email,
        fullName: name,
        role: 'paid',
        subscriptionType: plan === 'pro' ? 'pending_pro' : 'free',
        createdAt: new Date().toISOString(),
      });

      if (plan === 'pro') {
        setNotice('Account created. Taking you to payment…');
        setTimeout(() => { window.location.href = STRIPE_PRO_URL; }, 1200);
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
          <h2>Create your account</h2>
          <p>Start with Free and upgrade any time.</p>
        </div>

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
          {loading ? 'Creating account…' : plan === 'pro' ? 'Create account and pay €5/month' : 'Create free account'}
        </button>
        {plan === 'pro' && <p className="au-fine">You'll go to Stripe to pay securely.</p>}

        <div className="au-switch">
          <span>Already have an account?</span>
          <button type="button" className="au-link" onClick={() => navigate('/signin')}>Sign in</button>
        </div>
      </form>
    </AuthShell>
  );
};

export default SignUp;
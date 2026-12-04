// src/AuthShell.js
// Shared layout for Sign In and Sign Up.
// Laptop: photo panel on the left, form on the right. Phone: short photo banner, form below.
import React, { useState } from 'react';
import useIsPhone from './components/useIsPhone';
import backgroundImage from './assests/background/galwaybg.jpeg';
import logo from './assests/logo/scorelectlogo.jpeg';
import './Auth.css';

const POINTS = [
  'Tag every shot on a pitch in two taps',
  'See scores, accuracy and 2-pointers for every player',
  'Shot maps and one-page reports for any match',
];

export default function AuthShell({ children }) {
  const isPhone = useIsPhone();
  return (
    <div className={`au-page ${isPhone ? 'is-phone' : ''}`}>
      <aside className="au-hero" style={{ backgroundImage: `url(${backgroundImage})` }}>
        <div className="au-hero-shade" />
        <div className="au-hero-content">
          <div className="au-brand">
            <img src={logo} alt="" className="au-logo" />
            <span>Scorelect</span>
          </div>
          {!isPhone && (
            <div className="au-pitch">
              <h1>GAA shot analysis for your club</h1>
              <ul>
                {POINTS.map((p) => <li key={p}>{p}</li>)}
              </ul>
            </div>
          )}
        </div>
      </aside>
      <main className="au-main">
        <div className="au-card">{children}</div>
      </main>
    </div>
  );
}

// Password box with a Show / Hide button
export function PasswordField({ id, label, value, onChange, autoComplete, hint, invalid }) {
  const [show, setShow] = useState(false);
  return (
    <div className="au-field">
      <label htmlFor={id}>{label}</label>
      <div className={`au-input-wrap ${invalid ? 'is-invalid' : ''}`}>
        <input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          autoComplete={autoComplete}
          required
          aria-invalid={invalid || undefined}
          aria-describedby={hint ? `${id}-hint` : undefined}
        />
        <button type="button" className="au-show" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'}>
          {show ? 'Hide' : 'Show'}
        </button>
      </div>
      {hint && <small id={`${id}-hint`} className={invalid ? 'is-error' : ''}>{hint}</small>}
    </div>
  );
}

// Friendly wording for the usual Firebase sign-in errors
export function authErrorText(error) {
  const code = error && error.code ? error.code : '';
  const map = {
    'auth/invalid-credential': 'That email and password don\'t match. Check them and try again.',
    'auth/wrong-password': 'That email and password don\'t match. Check them and try again.',
    'auth/user-not-found': 'There\'s no account with that email. Check it, or sign up.',
    'auth/invalid-email': 'That doesn\'t look like an email address.',
    'auth/too-many-requests': 'Too many attempts. Wait a few minutes, or reset your password.',
    'auth/email-already-in-use': 'There\'s already an account with that email. Sign in instead.',
    'auth/weak-password': 'Choose a password with at least 6 characters.',
    'auth/network-request-failed': 'No connection. Check your internet and try again.',
    'auth/user-disabled': 'This account has been turned off. Contact us for help.',
  };
  return map[code] || (error && error.message) || 'Something went wrong. Please try again.';
}
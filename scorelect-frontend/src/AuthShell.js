// src/AuthShell.js
// Shared layout for Sign In and Sign Up.
// Laptop: shot map panel on the left, form on the right. Phone: name (and pitch), form below.
import React, { useState } from 'react';
import useIsPhone from './components/useIsPhone';
import './Auth.css';

const POINTS = [
  'Tag every shot on a pitch in two taps',
  'Expected score, adjusted for distance, angle, pressure and wind',
  'Players and coaches join their club free',
];

// Example shots, goal at the top. The marked shot's chances are the model's real values for a
// club player 38m out, no pressure, wind strength 2.
function ExampleMap({ depth }) {
  return (
    <svg viewBox={`0 0 88 ${depth}`} width="100%" role="img" aria-label="Example shot map on a Gaelic football pitch" className="au-map">
      <rect width="88" height="50" fill="#16572a"/>
      <g fill="#1a6531"><rect y="7.25" width="88" height="7.25"/>
      <rect y="21.75" width="88" height="7.25"/>
      <rect y="36.25" width="88" height="7.25"/>
      </g>
      <g fill="none" stroke="#ffffff" strokeOpacity="0.8" strokeWidth="0.3">
      <path d="M0 13H88M0 20H88M0 45H88"/>
      <rect x="37" y="0" width="14" height="4.5"/>
      <rect x="34.5" y="0" width="19" height="13"/>
      <path d="M31 20A13 13 0 0 0 57 20"/>
      <path d="M9.36 20A40 40 0 0 0 78.64 20"/>
      </g>
      <path d="M40.75 0.5H47.25" stroke="#ffffff" strokeWidth="1"/>
      <g stroke="#0c3318" strokeWidth="0.2">
      <g fill="#ff6b6b"><circle cx="17" cy="27" r="1.15"/>
      <circle cx="70" cy="17" r="1.15"/>
      <circle cx="24" cy="43" r="1.15"/>
      <circle cx="56" cy="26" r="1.15"/>
      <circle cx="81" cy="28" r="1.15"/>
      </g>
      <g fill="#4ade80"><circle cx="30" cy="24" r="1.15"/>
      <circle cx="38" cy="29" r="1.15"/>
      <circle cx="49" cy="22" r="1.15"/>
      <circle cx="62" cy="22" r="1.15"/>
      <circle cx="25" cy="16" r="1.15"/>
      <circle cx="35" cy="17" r="1.15"/>
      <circle cx="54" cy="16" r="1.15"/>
      <circle cx="66" cy="28" r="1.15"/>
      <circle cx="21" cy="34" r="1.15"/>
      <circle cx="33" cy="41" r="1.15"/>
      </g>
      <g fill="#ffe14d"><circle cx="42" cy="8" r="1.15"/>
      <circle cx="48" cy="10" r="1.15"/>
      </g>
      </g>
      <path d="M44 38L44 1" stroke="#ffffff" strokeWidth="0.35" strokeDasharray="1 1"/>
      <circle cx="44" cy="38" r="2.4" fill="none" stroke="#ffffff" strokeWidth="0.4"/>
      <circle cx="44" cy="38" r="1.35" fill="#4ade80"/>
      </svg>
  );
}

export default function AuthShell({ children, phonePitch = true }) {
  const isPhone = useIsPhone();
  return (
    <div className={`au-page ${isPhone ? 'is-phone' : ''}`}>
      <aside className="au-hero">
        <span className="au-brand">Scorelect</span>
        {isPhone ? phonePitch && <ExampleMap depth={44.8} /> : (
          <>
            <div className="au-pitch">
              <h1>Know what every shot was worth</h1>
              <div className="au-map-wrap">
                <ExampleMap depth={50} />
                <div className="au-callout"><strong>38m from play</strong>39% into the wind<br />65% with it</div>
              </div>
            </div>
            <ul>{POINTS.map((p) => <li key={p}>{p}</li>)}</ul>
          </>
        )}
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

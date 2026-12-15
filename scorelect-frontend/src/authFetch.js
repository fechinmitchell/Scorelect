// src/authFetch.js
//
// Adds the signed-in user's Firebase ID token to every request sent to the
// Scorelect backend, as "Authorization: Bearer <token>". The backend checks
// this token on its routes. Requests to any other host are left unchanged,
// and so is a request that already sets its own Authorization header.
//
// Installed once from index.js, so fetch() and axios calls across the app
// pick it up without each call adding the header itself.

import axios from 'axios';
import { auth } from './firebase';

const API_BASES = [
  process.env.REACT_APP_API_URL,
  process.env.REACT_APP_API_LOCAL,
  'https://scorelect.onrender.com',
  'http://localhost:5001',
]
  .filter(Boolean)
  .map((base) => base.replace(/\/+$/, ''));

export function isApiUrl(url) {
  if (typeof url !== 'string') return false;
  return API_BASES.some(
    (base) => url === base || url.startsWith(`${base}/`) || url.startsWith(`${base}?`)
  );
}

// The token of the signed-in user, or null when signed out. Waits for Firebase
// to restore a saved session first, so calls made on page load still carry it.
// getIdToken() refreshes the token when it is close to expiring.
async function currentIdToken() {
  try {
    await auth.authStateReady();
    const user = auth.currentUser;
    return user ? await user.getIdToken() : null;
  } catch (err) {
    console.warn('[authFetch] Could not get ID token:', err);
    return null;
  }
}

function requestUrl(input) {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input && input.url;
}

let installed = false;

export function installAuthFetch() {
  if (installed) return;
  installed = true;

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    if (!isApiUrl(requestUrl(input))) return originalFetch(input, init);

    const headers = new Headers(
      init.headers || (input instanceof Request ? input.headers : undefined)
    );
    if (!headers.has('Authorization')) {
      const token = await currentIdToken();
      if (token) headers.set('Authorization', `Bearer ${token}`);
    }
    return originalFetch(input, { ...init, headers });
  };

  axios.interceptors.request.use(async (config) => {
    const url = axios.getUri(config);
    if (!isApiUrl(url)) return config;

    const current = config.headers && (config.headers.Authorization || config.headers.authorization);
    if (!current) {
      const token = await currentIdToken();
      if (token) {
        config.headers = config.headers || {};
        if (typeof config.headers.set === 'function') {
          config.headers.set('Authorization', `Bearer ${token}`);
        } else {
          config.headers.Authorization = `Bearer ${token}`;
        }
      }
    }
    return config;
  });
}

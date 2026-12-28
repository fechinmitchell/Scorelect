// src/components/ClubContext.js
// Which club you're in, your role there, whether you're a Scorelect admin,
// and the club's games (shared by Home, GAA Analysis, Saved Games and Player Data).
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getAuth, onAuthStateChanged } from 'firebase/auth';
import Swal from 'sweetalert2';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { firestore } from '../firebase';
import { SavedGamesContext } from './SavedGamesContext';
import { settingsFor, saveScoutingSettings, classifyGame } from './scouting';
import {
  ADMIN_EMAILS, EDIT_ROLES, clubStatus, getInvite, getMyClubs, joinWithCode, normaliseCode, loadClubDatasets, saveSharedDatasets,
  setActiveClub, setStars as saveStars, touchMember,
} from './clubs';

export const PENDING_INVITE_KEY = 'scorelect.pendingInvite';
const GUEST_KEY = 'scorelect.guest'; // looking around without an account, until the tab is closed
const SWAL = { background: '#1a1a2e', color: '#ffffff', confirmButtonColor: '#8b5cf6' };

// An example team's season (Kerry 2025), shown to anyone who isn't in a club and has no games of their own, and to people
// looking around without an account. They ship with the app (public/county_games.json), so
// visitors don't need any access to the database.
export const COUNTY_DATASET = 'Kerry 2025 (example)';

async function loadCountyDataset() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(`${process.env.PUBLIC_URL || ''}/county_games.json`, { signal: controller.signal });
    if (!response.ok) throw new Error(`county_games.json: ${response.status}`);
    const { games } = await response.json();
    return { [COUNTY_DATASET]: { games: games.map((g) => ({ ...g, gameDataCount: g.gameData.length })), isShared: true, isPublished: false } };
  } finally {
    clearTimeout(timer);
  }
}

const ClubContext = createContext(null);

export function ClubProvider({ children }) {
  const [user, setUser] = useState(() => getAuth().currentUser);
  const [isAdmin, setIsAdmin] = useState(false);
  const [clubs, setClubs] = useState([]);
  const [activeClubId, setActiveClubId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [clubDatasets, setClubDatasets] = useState({});
  const [clubDataLoading, setClubDataLoading] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const touched = useRef({});
  const [ownScouting, setOwnScouting] = useState(null); // users/{uid}.scouting when not in a club
  const [ownStars, setOwnStars] = useState([]);         // users/{uid}.stars when not in a club
  // users/{uid}: accountType ('player' | 'coach' | 'analyst') and joinSkipped, for the welcome steps
  const [profile, setProfile] = useState({ uid: null, accountType: null, joinSkipped: false });
  const [clubsCheckedFor, setClubsCheckedFor] = useState(null); // uid whose clubs loaded without an error
  const [county, setCounty] = useState({ status: 'idle', datasets: {} });
  const countyAsked = useRef(false);

  const [authReady, setAuthReady] = useState(false); // true once we know whether anyone is signed in

  const [guestChosen, setGuestChosen] = useState(() => {
    try { return sessionStorage.getItem(GUEST_KEY) === '1'; } catch { return false; }
  });
  const setGuest = useCallback((on) => {
    try { if (on) sessionStorage.setItem(GUEST_KEY, '1'); else sessionStorage.removeItem(GUEST_KEY); } catch { /* ignore */ }
    setGuestChosen(on);
  }, []);

  useEffect(() => onAuthStateChanged(getAuth(), (u) => {
    setUser(u);
    setAuthReady(true);
    if (u) setGuest(false);
  }), [setGuest]);
  const isGuest = authReady && !user && guestChosen;

  const refresh = useCallback(async () => {
    if (!user) { setClubs([]); setActiveClubId(null); setLoading(false); return; }
    setLoading(true);
    try {
      const res = await getMyClubs(user);
      setClubs(res.clubs);
      setActiveClubId(res.activeClubId);
      setClubsCheckedFor(user.uid);
    } catch (e) {
      console.warn('[ClubContext] could not load clubs', e);
    } finally {
      setLoading(false);
    }
  }, [user]);

  // Admin: custom claim from the server, or (until that exists) the admin email list
  useEffect(() => {
    let cancelled = false;
    if (!user) { setIsAdmin(false); return undefined; }
    user.getIdTokenResult()
      .then((t) => { if (!cancelled) setIsAdmin(!!t.claims.admin || ADMIN_EMAILS.includes(user.email)); })
      .catch(() => { if (!cancelled) setIsAdmin(ADMIN_EMAILS.includes(user.email)); });
    return () => { cancelled = true; };
  }, [user]);

  // Join a club from an invite link opened before signing in / signing up
  useEffect(() => {
    if (!user) { if (authReady) setLoading(false); return; } // signed out: no clubs to wait for
    let code = null;
    try { code = localStorage.getItem(PENDING_INVITE_KEY); } catch { /* ignore */ }
    if (!code) { refresh(); return; }
    (async () => {
      try {
        const res = await joinWithCode(user, code);
        Swal.fire({ toast: true, position: 'top', timer: 3500, showConfirmButton: false, icon: 'success', title: res.already ? `You're already in ${res.clubName}` : `You've joined ${res.clubName}`, ...SWAL });
      } catch (e) {
        Swal.fire({ title: 'Couldn\'t join the club', text: e.message, icon: 'error', ...SWAL });
      } finally {
        try { localStorage.removeItem(PENDING_INVITE_KEY); } catch { /* ignore */ }
        refresh();
      }
    })();
  }, [user, authReady, refresh]);

  const activeClub = clubs.find((c) => c.id === activeClubId) || null;
  const role = activeClub?.myRole || null;
  const status = clubStatus(activeClub);

  // Remember when people were last in the app (once per session per club)
  useEffect(() => {
    if (!user || !activeClub || touched.current[activeClub.id]) return;
    touched.current[activeClub.id] = true;
    touchMember(activeClub.id, user);
  }, [user, activeClub]);

  // The club's games
  useEffect(() => {
    let cancelled = false;
    if (!activeClub) { setClubDatasets({}); return undefined; }
    setClubDataLoading(true);
    loadClubDatasets(activeClub, { editor: EDIT_ROLES.includes(role) })
      .then((d) => { if (!cancelled) setClubDatasets(d); })
      .catch((e) => { console.warn('[ClubContext] club data', e); if (!cancelled) setClubDatasets({}); })
      .finally(() => { if (!cancelled) setClubDataLoading(false); });
    return () => { cancelled = true; };
    // reload when the club, its analysts or the "reload" counter change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeClub?.id, (activeClub?.analystUids || []).join(','), EDIT_ROLES.includes(role) ? '' : (activeClub?.sharedDatasets || []).join('|'), role, dataVersion]);

  // Your own scouting settings and starred players (used when you're not in a club)
  const reloadProfile = useCallback(async () => {
    const uid = getAuth().currentUser?.uid;
    if (!uid) return;
    const snap = await getDoc(doc(firestore, 'users', uid));
    if (getAuth().currentUser?.uid !== uid) return; // someone else signed in meanwhile
    const data = snap.exists() ? snap.data() : {};
    setOwnScouting(data.scouting || null);
    setOwnStars(Array.isArray(data.stars) ? data.stars : []);
    setProfile({ uid, accountType: data.accountType || null, joinSkipped: !!data.joinSkipped });
  }, []);

  useEffect(() => {
    setOwnStars([]);
    setOwnScouting(null);
    setProfile({ uid: null, accountType: null, joinSkipped: false });
    if (user) reloadProfile().catch((e) => console.warn('[ClubContext] profile', e));
  }, [user, reloadProfile]);

  const saveProfile = useCallback(async (changes) => {
    if (!user) return;
    setProfile((p) => ({ ...p, ...changes }));
    try { await setDoc(doc(firestore, 'users', user.uid), changes, { merge: true }); } catch (e) { console.warn('[ClubContext] profile', e); }
  }, [user]);

  // Join with a typed code, or a pasted invite link
  const joinClub = useCallback(async (text) => {
    if (!user) throw new Error('Please sign in again.');
    const link = String(text || '').match(/\/join\/([A-Za-z0-9]+)/);
    const code = normaliseCode(link ? link[1] : text);
    if (!code) throw new Error('Enter your club code.');
    const invite = await getInvite(code);
    if (!invite || !invite.active) throw new Error('That code isn\'t working. Check it, or ask your club for a new one.');
    const res = await joinWithCode(user, code);
    await refresh();
    return res;
  }, [user, refresh]);

  const scouting = useMemo(
    () => settingsFor(activeClub ? activeClub.scouting : ownScouting, activeClub),
    [activeClub, ownScouting],
  );

  const saveScouting = useCallback(async (next) => {
    const merged = { ...scouting, ...next };
    if (activeClub) {
      setClubs((list) => list.map((c) => (c.id === activeClub.id ? { ...c, scouting: merged } : c)));
      await saveScoutingSettings({ clubId: activeClub.id }, merged);
    } else {
      setOwnScouting(merged);
      await saveScoutingSettings({ uid: user?.uid }, merged);
    }
  }, [scouting, activeClub, user]);

  // Players only see scouting games when the club allows it
  const visibleClubDatasets = useMemo(() => {
    if (!activeClub || role !== 'player' || scouting.playersSee) return clubDatasets;
    const out = {};
    Object.entries(clubDatasets).forEach(([name, info]) => {
      const games = (info.games || []).filter((g) => classifyGame(g, scouting) === 'ours');
      if (games.length) out[name] = { ...info, games };
    });
    return out;
  }, [activeClub, role, scouting, clubDatasets]);

  // Which datasets players and coaches see
  const saveSharing = useCallback(async (shared, seen) => {
    if (!activeClub) return;
    const next = { sharedDatasets: shared, sharingSeen: seen, sharingSetUp: true };
    setClubs((list) => list.map((c) => (c.id === activeClub.id ? { ...c, ...next } : c)));
    await saveSharedDatasets(activeClub.id, shared, seen);
  }, [activeClub]);

  const switchClub = useCallback(async (clubId) => {
    setActiveClubId(clubId);
    if (user) { try { await setActiveClub(user, clubId); } catch (e) { console.warn(e); } }
  }, [user]);

  const updateStars = useCallback(async (stars) => {
    if (!user) return;
    if (!activeClub) {
      setOwnStars(stars);
      try { await setDoc(doc(firestore, 'users', user.uid), { stars }, { merge: true }); } catch (e) { console.warn('[ClubContext] stars', e); }
      return;
    }
    setClubs((list) => list.map((c) => (c.id === activeClub.id ? { ...c, myMember: { ...c.myMember, stars } } : c)));
    try { await saveStars(activeClub.id, user.uid, stars); } catch (e) { console.warn('[ClubContext] stars', e); }
  }, [user, activeClub]);

  // True only once we know: signed in, clubs loaded, and there are none
  const hasNoClub = !!user && clubsCheckedFor === user.uid && !loading && clubs.length === 0;

  const loadCounty = useCallback(async () => {
    if (countyAsked.current) return;
    countyAsked.current = true;
    setCounty({ status: 'loading', datasets: {} });
    try {
      setCounty({ status: 'ready', datasets: await loadCountyDataset() });
    } catch (e) {
      console.warn('[ClubContext] could not load the county games', e);
      setCounty({ status: 'error', datasets: {} });
    }
  }, []);

  const value = useMemo(() => ({
    user,
    authReady,
    isGuest,
    startGuest: () => setGuest(true),
    isAdmin,
    clubs,
    activeClub,
    role,
    status,
    loading,
    canEdit: !activeClub || (EDIT_ROLES.includes(role) && status.active),
    isViewer: !!activeClub && !EDIT_ROLES.includes(role),
    stars: activeClub ? (activeClub.myMember?.stars || []) : ownStars,
    hasNoClub,
    county,
    loadCounty,
    accountType: profile.accountType,
    joinSkipped: profile.joinSkipped,
    profileReady: !!user && profile.uid === user.uid,
    reloadProfile,
    saveProfile,
    joinClub,
    clubDatasets: visibleClubDatasets,
    clubDataLoading,
    scouting,
    saveScouting,
    saveSharing,
    canSeeScouting: !activeClub || role !== 'player' || scouting.playersSee,
    refresh,
    reloadClubData: () => setDataVersion((v) => v + 1),
    switchClub,
    updateStars,
  }), [user, authReady, isGuest, setGuest, isAdmin, clubs, activeClub, role, status, loading, visibleClubDatasets, clubDataLoading, scouting, saveScouting, saveSharing, refresh, switchClub, updateStars, ownStars, hasNoClub, county, loadCounty, profile, reloadProfile, saveProfile, joinClub]);

  return <ClubContext.Provider value={value}>{children}</ClubContext.Provider>;
}

export function useClub() {
  return useContext(ClubContext) || {
    user: null, authReady: false, isGuest: false, startGuest: () => {}, isAdmin: false, clubs: [], activeClub: null, role: null, status: clubStatus(null),
    loading: false, canEdit: true, isViewer: false, stars: [], hasNoClub: false, county: { status: 'idle', datasets: {} }, loadCounty: () => {},
    accountType: null, joinSkipped: false, profileReady: false, reloadProfile: async () => {}, saveProfile: async () => {}, joinClub: async () => {}, clubDatasets: {}, clubDataLoading: false,
    scouting: settingsFor(null, null), saveScouting: async () => {}, saveSharing: async () => {}, canSeeScouting: true,
    refresh: () => {}, reloadClubData: () => {}, switchClub: () => {}, updateStars: () => {},
  };
}

// Datasets for Home, GAA Analysis and Saved Games:
// the active club's games, or your own saved games if you're not in a club,
// or the example team's games if you have neither.
export function useAnalysisData() {
  const saved = useContext(SavedGamesContext) || {};
  const club = useClub();
  const { hasNoClub, isGuest, county, loadCounty } = club;
  const nothingSaved = saved.loading === false && !saved.fetchError && Object.keys(saved.datasets || {}).length === 0;
  const needsCounty = isGuest || (hasNoClub && nothingSaved);
  useEffect(() => { if (needsCounty) loadCounty(); }, [needsCounty, loadCounty]);

  if (needsCounty && county.status !== 'error') {
    return {
      datasets: county.datasets,
      loading: county.status !== 'ready',
      fetchFullGameData: null,          // these games already carry their shots
      sourceKey: 'county',
      fromClub: false,
      isCountyData: true,               // the example team, so pages can say these aren't the user's own games
      nothingOwn: true,
    };
  }
  if (club.activeClub) {
    return {
      datasets: club.clubDatasets,
      loading: club.loading || club.clubDataLoading,
      fetchFullGameData: null,          // club games already carry their shots
      sourceKey: `club:${club.activeClub.id}`,
      fromClub: true,
    };
  }
  return {
    datasets: saved.datasets || {},
    loading: !isGuest && (!!saved.loading || club.loading),
    fetchFullGameData: saved.fetchFullGameData,
    sourceKey: 'own',
    fromClub: false,
    nothingOwn: needsCounty,            // no club and no saved games
  };
}

export const starKey = (team, player) => `${team}|${player}`;
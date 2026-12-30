// src/components/clubs.js
// Everything about clubs in one place: create, join, members, invites, plan, admin.
// For now the app writes these records straight to Firestore. Later, the plan/billing
// fields should only be changed by your server (Stripe) or an admin; see firestore.rules.
//
// Records
//   clubs/{clubId}                     name, type, county, colours, teams, ownerUid, plan, status…
//   clubs/{clubId}/members/{uid}       role, name, email, team, stars, joinedAt, lastSeen
//   clubs/{clubId}/history/{autoId}    at, by, byName, text
//   invites/{code}                     clubId, clubName, county, colours, active
//   users/{uid}                        clubIds[], activeClubId
//   clubs/{clubId}/games/{gameId}      the club's matches, written by the server; they stay when an analyst leaves
//   savedGames/{uid}/games/{gameId}    matches saved before that, still under the analyst's own account
import {
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, collection,
  query, orderBy, limit, where, writeBatch, arrayUnion, arrayRemove, serverTimestamp, increment,
} from 'firebase/firestore';
import { firestore } from '../firebase';

/* ============================== settings ============================== */
export const CLUB_PRICE_EUR = 150;            // per year
export const ANALYST_LIMIT = 3;               // owner + 2 more analysts
export const TRIAL_DAYS = 30;                 // starts when the club is set up; no card needed
// Stripe Payment Link for the Club plan, used by "Pay now". Leave empty until it exists.
// New clubs always start on the free trial, with or without it.
export const STRIPE_CLUB_LINK = '';
// Stripe customer portal for "Manage billing". Empty until set up.
export const STRIPE_PORTAL_LINK = '';
// Admins (you and your partner). The server should also give these accounts an
// `admin` custom claim; until then the app also accepts these emails.
export const ADMIN_EMAILS = ['fetzmitchell@gmail.com'];

export const ROLES = ['owner', 'analyst', 'coach', 'player'];
export const ROLE_LABEL = { owner: 'Owner', analyst: 'Analyst', coach: 'Coach', player: 'Player' };
export const EDIT_ROLES = ['owner', 'analyst'];
export const TEAM_OPTIONS = ['Senior Football', 'Intermediate Football', 'Junior Football', 'Ladies Football'];
export const COUNTIES = [
  'Antrim', 'Armagh', 'Carlow', 'Cavan', 'Clare', 'Cork', 'Derry', 'Donegal', 'Down', 'Dublin', 'Fermanagh',
  'Galway', 'Kerry', 'Kildare', 'Kilkenny', 'Laois', 'Leitrim', 'Limerick', 'Longford', 'Louth', 'Mayo', 'Meath',
  'Monaghan', 'Offaly', 'Roscommon', 'Sligo', 'Tipperary', 'Tyrone', 'Waterford', 'Westmeath', 'Wexford', 'Wicklow',
  'London', 'New York', 'Other',
];

/* ============================== helpers ============================== */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I

export function makeCode(len = 6) {
  const out = [];
  const rnd = new Uint32Array(len);
  (window.crypto || window.msCrypto).getRandomValues(rnd);
  for (let i = 0; i < len; i += 1) out.push(CODE_LETTERS[rnd[i] % CODE_LETTERS.length]);
  return out.join('');
}

export const normaliseCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export function inviteLink(code) {
  return `${window.location.origin}/join/${code}`;
}

export function initials(name = '') {
  const parts = String(name).replace(/[^A-Za-z\u00C0-\u00FF' ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const skip = ['GAA', 'CLG', 'GFC', 'HC'];
  const useful = parts.filter((p) => !skip.includes(p.toUpperCase()));
  const src = useful.length ? useful : parts;
  return ((src[0][0] || '') + (src[1] ? src[1][0] : '')).toUpperCase();
}

const toDate = (v) => {
  if (!v) return null;
  if (typeof v.toDate === 'function') return v.toDate();
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
export { toDate };

// Is the club allowed to tag and upload right now?
export function clubStatus(club) {
  if (!club) return { active: false, label: 'No club', tone: 'muted' };
  const now = new Date();
  if (club.status === 'waived') {
    const until = toDate(club.waivedUntil);
    if (!until || until > now) return { active: true, label: until ? `Free until ${until.toLocaleDateString('en-IE')}` : 'Fee waived', tone: 'blue' };
    return { active: false, label: 'Waiver ended', tone: 'red' };
  }
  if (club.status === 'trial') {
    const until = toDate(club.trialUntil);
    if (!until || until > now) return { active: true, label: until ? `Trial until ${until.toLocaleDateString('en-IE')}` : 'Trial', tone: 'blue' };
    return { active: false, label: 'Trial ended', tone: 'red' };
  }
  if (club.status === 'active') return { active: true, label: 'Active', tone: 'green' };
  if (club.status === 'pending_payment') return { active: false, label: 'Waiting for payment', tone: 'amber' };
  if (club.status === 'overdue') return { active: false, label: 'Overdue', tone: 'red' };
  return { active: false, label: club.status || 'Unknown', tone: 'muted' };
}

// Whole days until the free trial ends: 0 is today. null if the club isn't on a live trial.
export function trialDaysLeft(club) {
  const until = club && club.status === 'trial' ? toDate(club.trialUntil) : null;
  if (!until || until <= new Date()) return null;
  const midnight = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((midnight(until) - midnight(new Date())) / 86400000);
}

export const canEdit = (role, club) => EDIT_ROLES.includes(role) && clubStatus(club).active;

async function bumpCount(clubId, by) {
  try { await updateDoc(doc(firestore, 'clubs', clubId), { memberCount: increment(by) }); } catch (e) { console.warn('[clubs] count', e); }
}

async function logHistory(clubId, user, text) {
  try {
    await addDoc(collection(firestore, 'clubs', clubId, 'history'), {
      at: serverTimestamp(),
      by: user?.uid || null,
      byName: user?.displayName || user?.email || 'Someone',
      text,
    });
  } catch (e) {
    console.warn('[clubs] history', e);
  }
}

/* ============================== reading ============================== */
export async function getClub(clubId) {
  const snap = await getDoc(doc(firestore, 'clubs', clubId));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

// Clubs the user belongs to, with their role in each
export async function getMyClubs(user) {
  if (!user) return { clubs: [], activeClubId: null };
  const userSnap = await getDoc(doc(firestore, 'users', user.uid));
  const data = userSnap.exists() ? userSnap.data() : {};
  const ids = Array.isArray(data.clubIds) ? data.clubIds : [];
  const rows = await Promise.all(ids.map(async (id) => {
    try {
      const [club, member] = await Promise.all([
        getClub(id),
        getDoc(doc(firestore, 'clubs', id, 'members', user.uid)),
      ]);
      // Removed from the club, or the club was deleted
      if (!club || !member.exists()) return null;
      return { ...club, myRole: member.data().role, myMember: { id: member.id, ...member.data() } };
    } catch (e) {
      // No signal: say so, rather than treating it as "not in a club"
      if (e && e.code === 'unavailable') throw e;
      console.warn('[clubs] could not read club', id, e);
      return null;
    }
  }));
  const clubs = rows.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  const activeClubId = clubs.some((c) => c.id === data.activeClubId) ? data.activeClubId : (clubs[0]?.id || null);
  return { clubs, activeClubId };
}

export async function getMembers(clubId) {
  const snap = await getDocs(collection(firestore, 'clubs', clubId, 'members'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function getHistory(clubId, max = 20) {
  const snap = await getDocs(query(collection(firestore, 'clubs', clubId, 'history'), orderBy('at', 'desc'), limit(max)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function getInvite(code) {
  const c = normaliseCode(code);
  if (!c) return null;
  const snap = await getDoc(doc(firestore, 'invites', c));
  return snap.exists() ? { code: c, ...snap.data() } : null;
}

/* ============================== writing ============================== */
async function freshInvite(clubId, club, user) {
  for (let tries = 0; tries < 5; tries += 1) {
    const code = makeCode();
    // eslint-disable-next-line no-await-in-loop
    const exists = await getDoc(doc(firestore, 'invites', code));
    if (!exists.exists()) {
      // eslint-disable-next-line no-await-in-loop
      await setDoc(doc(firestore, 'invites', code), {
        clubId,
        clubName: club.name,
        county: club.county || '',
        type: club.type || 'club',
        colours: club.colours || [],
        teams: club.teams || [],
        ownerName: club.ownerName || '',
        active: true,
        createdAt: serverTimestamp(),
        createdBy: user.uid,
      });
      return code;
    }
  }
  throw new Error('Could not make an invite code. Please try again.');
}

export async function createClub(user, { type, name, county, colours, teams }) {
  const ref = doc(collection(firestore, 'clubs'));
  const trialUntil = new Date();
  trialUntil.setDate(trialUntil.getDate() + TRIAL_DAYS);
  const club = {
    type: type === 'county' ? 'county' : 'club',
    name: name.trim(),
    county: county || '',
    colours: colours || ['#2f8f4e', '#f4f4f4'],
    teams: teams || [],
    ownerUid: user.uid,
    ownerName: user.displayName || user.email || '',
    ownerEmail: user.email || '',
    analystUids: [user.uid],     // whose saved games make up the club's data
    plan: 'club',
    status: 'trial',
    trialUntil,                  // a real date, so the database rules can check it
    memberCount: 1,
    createdAt: serverTimestamp(),
  };
  await setDoc(ref, club);
  await setDoc(doc(firestore, 'clubs', ref.id, 'members', user.uid), {
    uid: user.uid,
    role: 'owner',
    name: user.displayName || '',
    email: user.email || '',
    team: '',
    stars: [],
    joinedWith: 'created',
    joinedAt: serverTimestamp(),
    lastSeen: serverTimestamp(),
  });
  const code = await freshInvite(ref.id, club, user);
  await updateDoc(ref, { inviteCode: code });
  await setDoc(doc(firestore, 'users', user.uid), { clubIds: arrayUnion(ref.id), activeClubId: ref.id }, { merge: true });
  await logHistory(ref.id, user, `${club.type === 'county' ? 'County team' : 'Club'} created`);
  return { id: ref.id, ...club, inviteCode: code };
}

// Anyone with a live link or code joins straight away as a Player
export async function joinWithCode(user, code) {
  const invite = await getInvite(code);
  if (!invite || !invite.active) throw new Error('This invite link has expired. Ask your club for a new one.');
  const memberRef = doc(firestore, 'clubs', invite.clubId, 'members', user.uid);
  const existing = await getDoc(memberRef);
  if (existing.exists()) {
    await setDoc(doc(firestore, 'users', user.uid), { clubIds: arrayUnion(invite.clubId), activeClubId: invite.clubId }, { merge: true });
    return { clubId: invite.clubId, clubName: invite.clubName, already: true };
  }
  await setDoc(memberRef, {
    uid: user.uid,
    role: 'player',
    name: user.displayName || '',
    email: user.email || '',
    team: '',
    stars: [],
    joinedWith: code === invite.code ? 'link' : 'code',
    inviteCode: invite.code,
    joinedAt: serverTimestamp(),
    lastSeen: serverTimestamp(),
  });
  await setDoc(doc(firestore, 'users', user.uid), { clubIds: arrayUnion(invite.clubId), activeClubId: invite.clubId }, { merge: true });
  await bumpCount(invite.clubId, 1);
  await logHistory(invite.clubId, user, `${user.displayName || user.email} joined as Player`);
  return { clubId: invite.clubId, clubName: invite.clubName, already: false };
}

export async function setActiveClub(user, clubId) {
  await setDoc(doc(firestore, 'users', user.uid), { activeClubId: clubId }, { merge: true });
}

export async function touchMember(clubId, user) {
  try {
    await updateDoc(doc(firestore, 'clubs', clubId, 'members', user.uid), {
      lastSeen: serverTimestamp(),
      ...(user.displayName ? { name: user.displayName } : {}),
      ...(user.email ? { email: user.email } : {}),
    });
  } catch (e) {
    console.warn('[clubs] lastSeen', e);
  }
}

export async function changeRole(club, member, role, by) {
  if (!ROLES.includes(role) || role === 'owner') throw new Error('Use "Change owner" to hand over the club.');
  const batch = writeBatch(firestore);
  batch.update(doc(firestore, 'clubs', club.id, 'members', member.id), { role });
  // Analysts' saved games are part of the club's data
  batch.update(doc(firestore, 'clubs', club.id), {
    analystUids: role === 'analyst' ? arrayUnion(member.id) : arrayRemove(member.id),
  });
  await batch.commit();
  await logHistory(club.id, by, `${member.name || member.email} is now ${ROLE_LABEL[role]}`);
}

export async function setMemberTeam(club, member, team, by) {
  await updateDoc(doc(firestore, 'clubs', club.id, 'members', member.id), { team });
  await logHistory(club.id, by, `${member.name || member.email} moved to ${team || 'no team'}`);
}

export async function removeMember(club, member, by) {
  if (member.role === 'owner') throw new Error('The owner can\'t be removed. Hand the club to someone else first.');
  await deleteDoc(doc(firestore, 'clubs', club.id, 'members', member.id));
  await updateDoc(doc(firestore, 'clubs', club.id), { analystUids: arrayRemove(member.id), memberCount: increment(-1) });
  await logHistory(club.id, by, `${member.name || member.email} was removed`);
}

export async function leaveClub(club, user) {
  await deleteDoc(doc(firestore, 'clubs', club.id, 'members', user.uid));
  await setDoc(doc(firestore, 'users', user.uid), { clubIds: arrayRemove(club.id) }, { merge: true });
  await bumpCount(club.id, -1);
  await logHistory(club.id, user, `${user.displayName || user.email} left`);
}

export async function newInviteLink(club, by) {
  if (club.inviteCode) {
    try { await updateDoc(doc(firestore, 'invites', club.inviteCode), { active: false }); } catch (e) { console.warn(e); }
  }
  const code = await freshInvite(club.id, club, by);
  await updateDoc(doc(firestore, 'clubs', club.id), { inviteCode: code });
  await logHistory(club.id, by, 'Made a new invite link (the old one no longer works)');
  return code;
}

export async function updateClubDetails(club, changes, by) {
  await updateDoc(doc(firestore, 'clubs', club.id), changes);
  if (club.inviteCode && (changes.name || changes.colours || changes.teams)) {
    try {
      await updateDoc(doc(firestore, 'invites', club.inviteCode), {
        ...(changes.name ? { clubName: changes.name } : {}),
        ...(changes.colours ? { colours: changes.colours } : {}),
        ...(changes.teams ? { teams: changes.teams } : {}),
      });
    } catch (e) { console.warn(e); }
  }
  await logHistory(club.id, by, 'Club details updated');
}

export async function setStars(clubId, uid, stars) {
  await updateDoc(doc(firestore, 'clubs', clubId, 'members', uid), { stars });
}

/* ============================== admin (you and your partner) ============================== */
export async function adminListClubs() {
  const snap = await getDocs(collection(firestore, 'clubs'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function adminWaive(club, { until, percent, reason }, by) {
  const pct = Number(percent) || 100;
  if (pct >= 100) {
    await updateDoc(doc(firestore, 'clubs', club.id), {
      status: 'waived', waivedUntil: until || null, waiveReason: reason || '', discountPercent: 100,
    });
    await logHistory(club.id, by, `Fee waived${until ? ` until ${new Date(until).toLocaleDateString('en-IE')}` : ''}${reason ? ` (${reason})` : ''}`);
  } else {
    // A part-discount needs a Stripe coupon from the server; record what was agreed
    await updateDoc(doc(firestore, 'clubs', club.id), { discountPercent: pct, discountReason: reason || '', discountUntil: until || null });
    await logHistory(club.id, by, `${pct}% discount agreed${reason ? ` (${reason})` : ''}; apply the coupon in Stripe`);
  }
}

export async function adminEndWaiver(club, by) {
  await updateDoc(doc(firestore, 'clubs', club.id), { status: 'overdue', waivedUntil: null, discountPercent: 0 });
  await logHistory(club.id, by, 'Waiver ended');
}

export async function adminSetStatus(club, status, by, extra = {}) {
  await updateDoc(doc(firestore, 'clubs', club.id), { status, ...extra });
  await logHistory(club.id, by, `Plan set to ${status}`);
}

export async function adminChangeOwner(club, newOwner, by) {
  const batch = writeBatch(firestore);
  batch.update(doc(firestore, 'clubs', club.id), {
    ownerUid: newOwner.id,
    ownerName: newOwner.name || newOwner.email || '',
    ownerEmail: newOwner.email || '',
    analystUids: arrayUnion(newOwner.id),
  });
  batch.update(doc(firestore, 'clubs', club.id, 'members', newOwner.id), { role: 'owner' });
  if (club.ownerUid && club.ownerUid !== newOwner.id) {
    batch.update(doc(firestore, 'clubs', club.id, 'members', club.ownerUid), { role: 'analyst' });
  }
  await batch.commit();
  await logHistory(club.id, by, `${newOwner.name || newOwner.email} is now the owner`);
}

export async function adminDeleteClub(club, by) {
  // Members' saved games are not touched; only the club and its records go
  const members = await getMembers(club.id);
  const batch = writeBatch(firestore);
  members.forEach((m) => batch.delete(doc(firestore, 'clubs', club.id, 'members', m.id)));
  if (club.inviteCode) batch.update(doc(firestore, 'invites', club.inviteCode), { active: false });
  batch.delete(doc(firestore, 'clubs', club.id));
  await batch.commit();
  console.info('[clubs] deleted', club.id, 'by', by?.uid);
}

/* ============================== club data ============================== */
// The club's games: its own (clubs/{id}/games), plus any still saved under its owner's and
// analysts' accounts. A game the server has moved to the club carries movedFrom ('uid/gameId'),
// so it isn't counted twice while the old copy is still there.
// Returns datasets in the same shape as SavedGamesContext: { name: { games: [...] } },
// each game carrying its gameData so pages don't need to fetch it again.
export async function loadClubDatasets(club, { editor = false } = {}) {
  // Owner and analysts see every dataset they've saved (to choose what to share).
  // Players and coaches only get the datasets the club has shared.
  const uids = Array.from(new Set([club.ownerUid, ...(club.analystUids || [])].filter(Boolean)));
  const shared = Array.isArray(club.sharedDatasets) ? club.sharedDatasets.filter(Boolean) : [];
  if (!editor && !shared.length) return {};
  const chunks = [];
  for (let i = 0; i < shared.length; i += 10) chunks.push(shared.slice(i, i + 10));
  const sources = [
    { path: `clubs/${club.id}/games`, ofClub: true },
    ...uids.map((uid) => ({ path: `savedGames/${uid}/games`, uid })),
  ];
  const reads = sources.map(({ path }) => {
    const col = collection(firestore, path);
    if (editor) return getDocs(col).then((snap) => snap.docs);
    // only ask for shared datasets, so the database rules can allow the read
    return Promise.all(chunks.map((c) => getDocs(query(col, where('datasetName', 'in', c)))))
      .then((snaps) => snaps.flatMap((snap) => snap.docs));
  });
  const datasets = {};
  const results = await Promise.allSettled(reads);
  const moved = new Set(results[0].status === 'fulfilled' ? results[0].value.map((d) => d.data().movedFrom).filter(Boolean) : []);
  results.forEach((r, i) => {
    if (r.status !== 'fulfilled') { console.warn('[clubs] could not read games in', sources[i].path, r.reason); return; }
    r.value.forEach((d) => {
      const g = d.data();
      const { ofClub } = sources[i];
      if (!ofClub && moved.has(`${sources[i].uid}/${d.id}`)) return;
      const ownerId = ofClub ? (g.savedBy || club.ownerUid) : sources[i].uid;
      if (g.sport && g.sport !== 'GAA') return;
      const name = g.datasetName || 'Club games';
      if (!editor && !shared.includes(name)) return;
      if (!datasets[name]) datasets[name] = { games: [], isPublished: false, ownerId, savedBy: [], shared: shared.includes(name) };
      if (!datasets[name].savedBy.includes(ownerId)) datasets[name].savedBy.push(ownerId);
      const gd = Array.isArray(g.gameData) ? g.gameData : Object.values(g.gameData || {});
      datasets[name].games.push({
        ...g,
        gameId: `${ofClub ? 'club' : ownerId}/${d.id}`,   // where it's saved + id, so two games never clash
        docId: d.id,
        ownerId,
        gameName: g.gameName || d.id,
        sport: g.sport || 'GAA',
        gameDataCount: gd.length,
        gameData: gd,
      });
    });
  });
  return datasets;
}

/** Which datasets players and coaches can see. seen = datasets you've decided on (shared or kept private). */
export async function saveSharedDatasets(clubId, shared, seen) {
  await updateDoc(doc(firestore, 'clubs', clubId), {
    sharedDatasets: Array.from(new Set(shared)),
    sharingSeen: Array.from(new Set(seen)),
    sharingSetUp: true,
  });
}
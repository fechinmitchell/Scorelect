// Sidebar.js
// Laptop: a slim icon rail that is always visible; the full menu slides out over the page.
// Phone:  no rail at all; a menu button opens the same menu over the page.
import React, { useState, useEffect, useCallback } from 'react';
import PropTypes from 'prop-types';
import './Sidebar.css';
import logo from './assests/logo/scorelectlogo-grey.jpeg';
import Swal from 'sweetalert2';
import { useUser } from './UserContext';
import { useAuth } from './AuthContext';
import { auth } from './firebase';
import {
  FaHome,
  FaSave,
  FaQuestionCircle,
  FaDatabase,
  FaChartBar,
  FaSignOutAlt,
  FaSignInAlt,
  FaUserCircle,
  FaChevronLeft,
  FaChartLine,
  FaBars,
  FaTimes,
  FaUsers,
  FaUserShield,
  FaBinoculars,
  FaDumbbell,
} from 'react-icons/fa';
import { useClub } from './components/ClubContext';
import { initials, ROLE_LABEL } from './components/clubs';
import { doc, getDoc } from 'firebase/firestore';
import { firestore } from './firebase';

const API_URL = process.env.REACT_APP_API_URL;
const RAIL_WIDTH = 60; // px, keep in step with --sb-rail in Sidebar.css

// Phone: narrow screen, or a touch device whose short side is phone-sized
// (covers phones in landscape and browsers that report a desktop width)
function isPhoneScreen() {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia && window.matchMedia('(max-width: 768px)').matches) return true;
  const shortSide = Math.min(window.screen.width, window.screen.height);
  const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  return touch && shortSide <= 768;
}

const Sidebar = ({ onNavigate, onLogout, onSportChange, selectedSport, hidden = false }) => {
  const [open, setOpen] = useState(false);          // the full menu is closed by default
  const [isPhone, setIsPhone] = useState(isPhoneScreen);
  const { userRole, setUserRole } = useUser();
  const { currentUser } = useAuth();
  const { user, activeClub, clubs, role, status: clubStatus, isAdmin: clubAdmin, switchClub, canSeeScouting } = useClub();
  const [loading, setLoading] = useState(false);
  const [logoClickCount, setLogoClickCount] = useState(0);
  const [permissions, setPermissions] = useState({});
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  // Check if user is logged in
  useEffect(() => {
    setIsLoggedIn(!!auth.currentUser);
    const unsubscribe = auth.onAuthStateChanged((user) => {
      setIsLoggedIn(!!user);
    });
    return () => unsubscribe();
  }, []);

  // Fetch permission settings (including "analysis") from Firestore
  useEffect(() => {
    const fetchPermissions = async () => {
      try {
        const settingsRef = doc(firestore, 'adminSettings', 'config');
        const settingsSnap = await getDoc(settingsRef);
        if (settingsSnap.exists()) {
          setPermissions(settingsSnap.data().permissions || {});
        } else {
          console.log('No settings found; defaulting analysis permission to 0 (all users)');
          setPermissions({ analysis: 0 });
        }
      } catch (error) {
        console.error('Error fetching permissions:', error);
      }
    };
    fetchPermissions();
  }, []);

  // Make sure phones lay the page out at their real width. Without this tag
  // a phone draws the page about 800-980px wide and shrinks it, so everything
  // looks tiny. (Also add the same tag to public/index.html.)
  useEffect(() => {
    const wanted = 'width=device-width, initial-scale=1, viewport-fit=cover';
    let meta = document.querySelector('meta[name="viewport"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'viewport');
      document.head.appendChild(meta);
    }
    if (meta.getAttribute('content') !== wanted) {
      meta.setAttribute('content', wanted);
      setIsPhone(isPhoneScreen());
    }
  }, []);

  // Track phone vs laptop
  useEffect(() => {
    const handleResize = () => setIsPhone(isPhoneScreen());
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Tell the rest of the page how much room the rail takes:
  // App.css uses this: .app { margin-left: var(--sidebar-width) }
  useEffect(() => {
    document.documentElement.style.setProperty('--sidebar-width', isPhone || hidden ? '0px' : `${RAIL_WIDTH}px`);
    document.body.classList.toggle('sb-is-phone', isPhone);
  }, [isPhone, hidden]);

  // While the menu is open: Esc closes it, and on a phone the page behind can't scroll
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    if (isPhone) document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, isPhone]);

  // Every navigation closes the menu first
  const go = useCallback((path) => {
    setOpen(false);
    onNavigate(path);
  }, [onNavigate]);

  // Scorelect is GAA-only for now: if an old choice of another sport was saved, switch back to GAA
  useEffect(() => {
    if (selectedSport !== 'GAA' && onSportChange) onSportChange('GAA');
  }, [selectedSport, onSportChange]);

  // Handle logo clicks: triple-click opens admin login, a single click goes Home.
  const handleLogoClick = () => {
    const newCount = logoClickCount + 1;
    setLogoClickCount(newCount);
    setTimeout(() => setLogoClickCount(0), 1500);
    if (newCount >= 3) {
      go('/admin-login');
    } else {
      go('/');
    }
  };

  const fetchUserData = async () => {
    const user = auth.currentUser;
    if (user) {
      setLoading(true);
      const uid = user.uid;
      try {
        const response = await fetch(`${API_URL}/get-user-data`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uid }),
        });
        const data = await response.json();
        setUserRole(data.role);
        go('/profile');
      } catch (error) {
        console.error('Error fetching user data:', error);
        Swal.fire('Error', 'Could not fetch user data.', 'error');
      } finally {
        setLoading(false);
      }
    } else {
      go('/signin');
    }
  };

  // Check whether the current user is allowed to access Analysis.
  // Permission levels:
  //   0 = All users (including non-logged-in),
  //   1 = Only free users (logged in as "free"),
  //   2 = Only premium users.
  const hasAnalysisAccess = () => {
    const analysisPermission = permissions['analysis'] || 0;
    if (analysisPermission === 0) return true;
    if (analysisPermission > 0 && !currentUser) return false;
    if (analysisPermission === 1 && userRole === 'free') return true;
    if (analysisPermission === 2 && userRole === 'premium') return true;
    return false;
  };

  const handleAnalysisAccess = () => {
    if (!hasAnalysisAccess()) {
      setOpen(false);
      Swal.fire('Authentication Required', 'Please sign in to access the Analysis page.', 'warning')
        .then(() => go('/signin'));
      return;
    }
    // GAA only: straight to the dashboard (data is chosen or uploaded on that page)
    go('/analysis/gaa-dashboard');
  };

  // Sign out asks for confirmation; signed-out users go to sign in
  const handleLogoutClick = () => {
    if (isLoggedIn) {
      setOpen(false);
      Swal.fire({
        title: 'Sign Out',
        text: 'Are you sure you want to sign out?',
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'Yes, sign out',
        cancelButtonText: 'Cancel'
      }).then((result) => {
        if (result.isConfirmed) {
          onLogout();
        }
      });
    } else {
      go('/signin');
    }
  };

  // Menu contents, shared by the rail (icons only) and the full menu (icons + labels)
  const path = typeof window !== 'undefined' ? window.location.pathname : '';
  const items = [
    { key: 'home', label: 'Home', icon: <FaHome />, onClick: () => go('/'), path: '/' },
    { key: 'saved', label: 'Saved Games', icon: <FaSave />, onClick: () => go('/saved-games'), path: '/saved-games' },
    { key: 'howto', label: 'How To', icon: <FaQuestionCircle />, onClick: () => go('/howto'), path: '/howto' },
    { key: 'sep-analytics', separator: 'Analytics' },
    { key: 'player-data', label: 'Player Data', icon: <FaChartLine />, onClick: () => go('/player-data-gaa'), path: '/player-data-gaa' },
    { key: 'team-data', label: 'Team Data', icon: <FaDatabase />, onClick: () => go('/team-data-gaa'), path: '/team-data-gaa' },
    ...(canSeeScouting ? [{ key: 'opposition', label: 'Opposition', icon: <FaBinoculars />, onClick: () => go('/opposition'), path: '/opposition' }] : []),
    { key: 'testing', label: 'Testing', icon: <FaDumbbell />, onClick: () => go('/testing'), path: '/testing' },
    { key: 'analysis', label: 'Analysis', icon: <FaChartBar />, onClick: handleAnalysisAccess, path: '/analysis' },
    { key: 'sep-account', separator: 'Account' },
    ...(user ? [{ key: 'club', label: activeClub ? 'Club' : 'Set up a club', icon: <FaUsers />, onClick: () => go(activeClub ? '/club' : '/club/new'), path: '/club' }] : []),
    ...(clubAdmin ? [{ key: 'admin', label: 'Admin', icon: <FaUserShield />, onClick: () => go('/admin'), path: '/admin' }] : []),
    { key: 'profile', label: loading ? 'Loading…' : 'Profile', icon: <FaUserCircle />, onClick: fetchUserData, path: '/profile', busy: loading },
    isLoggedIn
      ? { key: 'signout', label: 'Sign Out', icon: <FaSignOutAlt />, onClick: handleLogoutClick }
      : { key: 'signin', label: 'Sign In', icon: <FaSignInAlt />, onClick: handleLogoutClick, path: '/signin' },
  ];
  const isActive = (item) => !!item.path && (item.path === '/' ? path === '/' : path.startsWith(item.path));

  // Sign in, sign up and invite pages. The page set-up above still has to run on them.
  if (hidden) return null;

  return (
    <>
      {/* Laptop: icon rail, always visible */}
      {!isPhone && (
        <aside className="sb-rail" aria-label="Main menu (collapsed)">
          <button
            type="button"
            className="sb-rail-toggle"
            aria-label="Open menu"
            aria-expanded={open}
            onClick={() => setOpen(true)}
          >
            <FaBars />
          </button>
          <ul className="sb-rail-list">
            {items.map(item => (item.separator
              ? <li key={item.key} className="sb-rail-sep" aria-hidden="true" />
              : (
                <li key={item.key}>
                  <button
                    type="button"
                    className={`sb-rail-btn ${isActive(item) ? 'is-active' : ''}`}
                    title={item.label}
                    aria-label={item.label}
                    aria-current={isActive(item) ? 'page' : undefined}
                    onClick={item.onClick}
                    disabled={item.busy}
                  >
                    {item.icon}
                  </button>
                </li>
              )))}
          </ul>
        </aside>
      )}

      {/* Phone: floating menu button */}
      {isPhone && !open && (
        <button type="button" className="sb-fab" aria-label="Open menu" onClick={() => setOpen(true)}>
          <FaBars />
        </button>
      )}

      {/* Full menu: slides out over the page on both laptop and phone */}
      {open && <div className="sb-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />}
      <aside
        className={`sb-panel ${open ? 'is-open' : ''} ${isPhone ? 'is-phone' : ''}`}
        aria-label="Main menu"
        aria-hidden={!open}
      >
        <div className="sb-panel-head">
          <img
            src={logo}
            alt="Scorelect"
            className="sb-logo"
            onClick={handleLogoClick}
          />
          <button
            type="button"
            className="sb-close"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
            tabIndex={open ? 0 : -1}
          >
            {isPhone ? <FaTimes /> : <FaChevronLeft />}
          </button>
        </div>

        {activeClub && (
          <div className="sb-club">
            <span className="sb-club-crest" style={{ background: activeClub.colours?.[0] || '#2f8f4e', color: activeClub.colours?.[1] || '#fff' }}>{initials(activeClub.name)}</span>
            <span className="sb-club-text">
              {clubs.length > 1 ? (
                <select
                  className="sb-club-select"
                  value={activeClub.id}
                  onChange={(e) => { switchClub(e.target.value); setOpen(false); }}
                  aria-label="Switch club"
                  tabIndex={open ? 0 : -1}
                >
                  {clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              ) : <strong>{activeClub.name}</strong>}
              <small>{ROLE_LABEL[role] || ''}{clubStatus.active ? '' : ' · plan paused'}</small>
            </span>
          </div>
        )}

        <ul className="sb-list">
          {items.map(item => (item.separator
            ? <li key={item.key} className="sb-sep">{item.separator}</li>
            : (
              <li key={item.key}>
                <button
                  type="button"
                  className={`sb-item ${isActive(item) ? 'is-active' : ''} ${item.busy ? 'is-busy' : ''}`}
                  aria-current={isActive(item) ? 'page' : undefined}
                  onClick={item.onClick}
                  disabled={item.busy}
                  tabIndex={open ? 0 : -1}
                >
                  <span className="sb-item-icon">{item.icon}</span>
                  {item.label}
                </button>
              </li>
            )))}
        </ul>
      </aside>
    </>
  );
};

Sidebar.propTypes = {
  onNavigate: PropTypes.func.isRequired,
  onLogout: PropTypes.func.isRequired,
  onSportChange: PropTypes.func,
  selectedSport: PropTypes.string,
  hidden: PropTypes.bool,
};

export default Sidebar;
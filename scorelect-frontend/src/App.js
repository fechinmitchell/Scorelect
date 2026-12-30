// src/App.js
import React, { useState, useEffect, useContext } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { getAuth, signOut } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { firestore } from './firebase';

/* ────────────── page + component imports ────────────── */
import SignIn from './SignIn';
import SignUp from './SignUp';
import PitchGraphic from './PitchGraphic';
import SoccerPitch from './SoccerPitch';
import BasketballCourt from './BasketballCourt';
import AmericanFootballPitch from './AmericanFootballPitch';
import Sidebar from './Sidebar';
import Upgrade from './Upgrade';
import Profile from './Profile';
import HowTo from './HowTo';
import Testing from './Testing';
import SavedGames from './SavedGames';
import Success from './Success';
import Cancel from './Cancel';
import Analysis from './Analysis';
import SoccerFilterPage from './components/SoccerFilterPage';
import SoccerAnalysisDashboard from './components/SoccerAnalysisDashboard';
import HeatmapPage from './pages/HeatmapPage';
import HeatmapGAA from './pages/HeatmapGAA';
import HeatmapAF from './pages/HeatMapAF';
import HeatmapBBall from './pages/HeatmapBBall';
import BballCollect from './blogs/BballCollect';
import SoccerCollect from './blogs/SoccerCollect';
import GAACollect from './blogs/GAACollect';
import AmericanFootballCollect from './blogs/AmericanFootballCollect';
import { ToastContainer, toast } from 'react-toastify';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import 'react-toastify/dist/ReactToastify.css';
import './App.css';
import { GameContext } from './GameContext';
import SportsDataHub from './SportsDataHub';
import PublishDataset from './PublishDataset';
import { SavedGamesProvider } from './components/SavedGamesContext';
import { SportsDataHubProvider } from './components/SportsDataHubContext';
import Training from './Training';
import SportSelectionPage from './SportSelectionPage';
import PlayerDataGAA from './PlayerDataGAA';
import ErrorBoundary from './components/ErrorBoundary';
import PlayerShotDataGAA from './components/PlayerShotDataGAA';
import TeamDataGAA from './TeamDataGAA';
import TeamDetails from './components/TeamDetails';
import AnalysisGAA from './AnalysisGAA';
import GAAAnalysisDashboard from './components/GAAAnalysisDashboard';
import AdminLogin from './AdminLogin';
import AdminSettings from './AdminSettings';
import Sessions from './Sessions';
import TeamTrends from './components/TeamTrends';
import SessionEditor from './SessionEditor';
import SessionDetail from './SessionDetail';
import ManualTagging from './ManualTagging';
import DashboardHome from './DashboardHome';
import TagGate from './components/TagGate';
import Players from './Players';
import AnalysisSoccer from './AnalysisSoccer';
import ManualTaggingSoccer from './ManualTaggingSoccer';
import AIAssistedTaggingSoccer from './AIAssistedTaggingSoccer';
import AITrainingModelArena from './AITrainingModelArena'; // Add this import

/* Club accounts */
import { ClubProvider } from './components/ClubContext';
import ClubSetup from './ClubSetup';
import ClubPage from './ClubPage';
import JoinClub from './JoinClub';
import AdminClubs from './AdminClubs';
import Opposition from './Opposition';

/* AI-powered dashboard (layout + nested routes) */
import AIGAADashboard from './AIDashboard/AIGAADashboard';

// The only pages you can open without signing in (also shown without the side menu)
const SIGNED_OUT_PAGES = /^\/(signin|signup|join)(\/|$)/;

const API_BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:5001';

const App = () => {
  /* ────────────── global auth / state ────────────── */
  const [user, setUser] = useState(null);
  const [userRole, setUserRole] = useState('free');
  const [isAdmin, setIsAdmin] = useState(false); // Track admin status separately
  const [authLoading, setAuthLoading] = useState(true); // Track if auth is still loading
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { loadedCoords, setLoadedCoords } = useContext(GameContext);

  const [selectedSport, setSelectedSport] = useState(() =>
    localStorage.getItem('selectedSport') || 'GAA'
  );

  /* ────────────── auth listener ────────────── */
  useEffect(() => {
    const auth = getAuth();
    const unsubscribe = auth.onAuthStateChanged(async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        const userDocRef = doc(firestore, 'users', currentUser.uid);
        const userDoc = await getDoc(userDocRef);
        if (userDoc.exists()) {
          const userData = userDoc.data();
          setUserRole(userData.role || 'free');
          // Check if user is admin
          setIsAdmin(currentUser.email === 'fetzmitchell@gmail.com');
        } else {
          // merge, so this can't wipe details that Sign Up or a club invite saves at the same moment
          await setDoc(userDocRef, { role: 'free', email: currentUser.email }, { merge: true });
          setUserRole('free');
          setIsAdmin(currentUser.email === 'fetzmitchell@gmail.com');
        }
      } else {
        setUserRole('free');
        setIsAdmin(false);
      }
      setAuthLoading(false); // Auth check complete
    });
    return () => unsubscribe();
  }, []);

  /* ────────────── persist sport selection ────────────── */
  useEffect(() => {
    if (selectedSport) {
      localStorage.setItem('selectedSport', selectedSport);
    }
  }, [selectedSport]);

  /* ────────────── helpers ────────────── */
  const loadGame = (sport, game) => {
    setSelectedSport(sport);
    setLoadedCoords(game);
    navigate('/pitch', { state: { gameLoaded: true } });
  };

  const handleSportChange = (sport) => {
    setSelectedSport(sport);
    setLoadedCoords([]);
    navigate('/');
  };

  const handleNavigate = (path) => {
    if (path === '/') setLoadedCoords([]);
    navigate(path);
  };

  const handleLogout = async () => {
    const auth = getAuth();
    if (auth.currentUser) {
      navigate('/signin'); // leave the page first, so the next person to sign in isn't sent back to it
      await signOut(auth);
      setUser(null);
      setUserRole('free');
      setIsAdmin(false);
      toast.success('Successfully logged out');
      setLoadedCoords([]);
    } else {
      toast.error('You are not logged in. Please sign in.');
      navigate('/signin');
    }
    setSelectedSport('GAA');
    localStorage.removeItem('selectedSport', 'GAA');
  };

  /* ────────────── choose correct pitch component ────────────── */
  const renderSelectedSport = () => {
    if (!selectedSport) return <Navigate replace to="/select-sport" />;
    if (loadedCoords && loadedCoords.analysisType === 'video') {
      return <ManualTagging gameData={loadedCoords} />;
    }
    
    // Pass 'paid' as userType to enable all features for all users
    switch (selectedSport) {
      case 'GAA':
        return <PitchGraphic userType="paid" userId={user?.uid} apiUrl={API_BASE_URL} />;
      case 'Soccer':
        return <SoccerPitch userType="paid" userId={user?.uid} apiUrl={API_BASE_URL} />;
      case 'Basketball':
        return <BasketballCourt userType="paid" userId={user?.uid} apiUrl={API_BASE_URL} />;
      case 'AmericanFootball':
        return <AmericanFootballPitch userType="paid" userId={user?.uid} apiUrl={API_BASE_URL} />;
      default:
        return <Navigate replace to="/select-sport" />;
    }
  };

  // Every page except sign in, sign up and club invites needs an account
  const isOpenPage = SIGNED_OUT_PAGES.test(pathname);
  const signedIn = !!(user || getAuth().currentUser);

  // Protected route component for admin-only access
  const ProtectedAdminRoute = ({ children }) => {
    // Wait for auth to finish loading before redirecting
    if (authLoading) {
      return (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
          <div style={{ textAlign: 'center' }}>
            <div className="spinner" style={{ 
              width: '40px', 
              height: '40px', 
              border: '4px solid #f3f3f3',
              borderTop: '4px solid #7c3aed',
              borderRadius: '50%',
              animation: 'spin 1s linear infinite',
              margin: '0 auto 16px'
            }} />
            <p>Loading...</p>
          </div>
        </div>
      );
    }
    if (!isAdmin) {
      return <Navigate to="/" replace />;
    }
    return children;
  };

  /* ────────────── JSX ────────────── */
  return (
    <SavedGamesProvider>
      <ClubProvider>
      <SportsDataHubProvider>
        <div className="app">
          <ToastContainer />
          <div className="main-container">
            <Sidebar
              onLogout={handleLogout}
              onSportChange={handleSportChange}
              onNavigate={handleNavigate}
              userType="paid" // Always show as 'paid' for UI purposes
              user={user}
              selectedSport={selectedSport}
              hidden={isOpenPage || !signedIn}
            />

            <div className="content-area">
              <ErrorBoundary>
                {!isOpenPage && !signedIn ? (
                  // Wait to hear whether they're signed in, then send them to sign in (and back here after)
                  authLoading
                    ? <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '50vh' }}><p>Loading...</p></div>
                    : <Navigate replace to="/signin" state={{ from: `${pathname}${search}` }} />
                ) : (
                <Routes>
                  {/* --------------- top-level routes --------------- */}
                  <Route path="/" element={<Navigate replace to="/dashboard" />} />
                  <Route path="/select-sport" element={<SportSelectionPage onSportSelect={handleSportChange} />} />
                  <Route path="/upgrade" element={<Upgrade setUserRole={setUserRole} />} />
                  <Route path="/saved-games" element={<SavedGames userType="paid" onLoadGame={loadGame} selectedSport={selectedSport} />} />
                  <Route path="/profile" element={authLoading ? <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '50vh' }}><p>Loading...</p></div> : (user ? <Profile onLogout={handleLogout} apiUrl={API_BASE_URL} /> : <Navigate replace to="/signin" />)} />
                  <Route path="/signin" element={<SignIn apiUrl={API_BASE_URL} />} />
                  <Route path="/signup" element={<SignUp apiUrl={API_BASE_URL} />} />
                  <Route path="/success" element={<Success setUserRole={setUserRole} />} />
                  <Route path="/cancel" element={<Cancel />} />
                  <Route path="/howto" element={<HowTo />} />
                  <Route path="/testing" element={<Testing />} />
                  <Route path="/sports-datahub" element={<SportsDataHub />} />
                  <Route path="/publish-dataset" element={<PublishDataset />} />
                  <Route path="/training/*" element={<Training selectedSport={selectedSport} onSportChange={handleSportChange} />} />
                  <Route path="/analysis" element={<Analysis onSportSelect={setSelectedSport} selectedSport={selectedSport} />} />
                  <Route path="/analysis-gaa" element={<AnalysisGAA onSportSelect={setSelectedSport} selectedSport={selectedSport} />} />
                  <Route path="/analysis/gaa-dashboard" element={<GAAAnalysisDashboard />} />
                  <Route path="/analysis/soccer-filter" element={<SoccerFilterPage />} />
                  <Route path="/analysis/soccer-dashboard" element={<SoccerAnalysisDashboard />} />
                  <Route path="/player-data-gaa" element={<PlayerDataGAA />} />
                  <Route path="/player/:playerName" element={<PlayerShotDataGAA />} />
                  <Route path="/team-trends" element={<TeamTrends />} />
                  <Route path="/analysis/heatmap" element={<HeatmapPage />} />
                  <Route path="/analysis/heatmap-gaa" element={<HeatmapGAA />} />
                  <Route path="/analysis/heatmap-af" element={<HeatmapAF />} />
                  <Route path="/analysis/heatmap-bball" element={<HeatmapBBall />} />
                  <Route path="/blog/basketball-statistics" element={<BballCollect />} />
                  <Route path="/blog/soccercollect" element={<SoccerCollect />} />
                  <Route path="/blog/gaacollect" element={<GAACollect />} />
                  <Route path="/blog/americanfootballCollect" element={<AmericanFootballCollect />} />
                  <Route path="/team/:teamName" element={<TeamDetails />} />
                  <Route path="/team-data-gaa" element={<TeamDataGAA />} />
                  
                  {/* --------------- club accounts --------------- */}
                  <Route path="/club" element={authLoading ? <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '50vh' }}><p>Loading...</p></div> : (user ? <ClubPage /> : <Navigate replace to="/signin" />)} />
                  <Route path="/club/new" element={authLoading ? <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '50vh' }}><p>Loading...</p></div> : (user ? <ClubSetup /> : <Navigate replace to="/signin" />)} />
                  <Route path="/join/:code" element={<JoinClub />} />
                  <Route path="/admin" element={<AdminClubs />} />
                  <Route path="/opposition" element={<Opposition />} />

                  {/* Admin-only routes - Protected */}
                  <Route path="/admin-login" element={<AdminLogin />} />
                  <Route path="/admin-settings" element={
                    <ProtectedAdminRoute>
                      <AdminSettings />
                    </ProtectedAdminRoute>
                  } />
                  
                  <Route path="/sessions" element={<Sessions selectedSport={selectedSport} />} />
                  <Route path="/session-editor/:sessionId" element={<SessionEditor selectedSport={selectedSport} />} />
                  <Route path="/session-detail/:sessionId" element={<SessionDetail />} />
                  <Route path="/players/:sport" element={<Players />} />
                  <Route path="/players" element={<Players />} />
                  <Route path="/tagging/manual" element={<TagGate><ManualTagging /></TagGate>} />
                  <Route path="/dashboard" element={<DashboardHome onNavigate={handleNavigate} selectedSport={selectedSport} />} />
                  <Route path="/analysis-soccer" element={<AnalysisSoccer />} />
                  <Route path="/soccer-pitch" element={<TagGate><SoccerPitch /></TagGate>} />
                  <Route path="/manual-tagging-soccer" element={<TagGate><ManualTaggingSoccer /></TagGate>} />
                  <Route path="/ai-tagging-soccer" element={<TagGate><AIAssistedTaggingSoccer /></TagGate>} />
                  <Route path="/ai-training-model-arena" element={<AITrainingModelArena />} /> {/* Add this route */}

                  {/* --------------- pitch route --------------- */}
                  <Route path="/pitch" element={<TagGate>{renderSelectedSport()}</TagGate>} />

                  {/* --------------- AI dashboard (layout + nested tabs) --------------- */}
                  <Route path="/ai-dashboard/*" element={<AIGAADashboard />} />

                  {/* --------------- fallback --------------- */}
                  <Route path="*" element={<Navigate replace to="/select-sport" />} />
                </Routes>
                )}
              </ErrorBoundary>

              <Analytics />
              <SpeedInsights />
            </div>
          </div>
        </div>
      </SportsDataHubProvider>
      </ClubProvider>
    </SavedGamesProvider>
  );
};

export default App;
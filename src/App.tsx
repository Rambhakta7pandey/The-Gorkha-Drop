import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  ChevronRight,
  LogOut,
  MapPin,
  Play,
  RotateCcw,
  Settings2,
  Shield,
  SlidersHorizontal,
  Swords,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { BattleArena3D } from './components/BattleArena3D';
import { CustomHudModal } from './components/CustomHudModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NepalRouteMap } from './components/NepalRouteMap';
import { TournamentPanel } from './components/TournamentPanel';
import { getRouteFallbackArenaPoints, NEPAL_ROUTES } from './data/nepalRoutes';
import {
  advanceTournamentMatch,
  auth,
  completeCombatRoom,
  createCombatRoom,
  db,
  fetchLeaderboard,
  handleFirestoreError,
  joinCombatRoomByCode,
  OperationType,
  recordMatchStats,
  signInWithGoogle,
  signOutPlayer,
  syncUserProfile,
} from './lib/firebase';
import type {
  ArenaPoint,
  CombatRoomDoc,
  GameMode,
  NepalRoutePreset,
  UserProfile,
} from './types/game';

interface ActiveDeployment {
  roomCode: string;
  mode: GameMode;
  route: NepalRoutePreset;
  arenaPoints: ArenaPoint[];
  roundsToWin: number;
  withAiBots: boolean;
  tournamentId?: string;
  matchId?: string;
}

type LobbySetupMode = 'duel_1v1' | 'multiplayer_ffa' | 'solo_warmup' | 'tournament';

const MODE_LABELS: Record<LobbySetupMode, { title: string; sub: string }> = {
  duel_1v1: { title: 'Clash 1v1 + AI', sub: '2 Players + Random AI Bots' },
  multiplayer_ffa: { title: 'Battle Arena 6P', sub: 'Multiplayer + Random AI Bots' },
  solo_warmup: { title: 'AI Game (Play)', sub: '5 Random AI · Houses & Loot' },
  tournament: { title: 'Tournament Cup', sub: '4 / 8 Player Bracket' },
};

const RESUME_STORAGE_PREFIX = 'gorkha_resume_v1_';

function loadSavedResume(uid: string): ActiveDeployment | null {
  try {
    const raw = window.localStorage.getItem(`${RESUME_STORAGE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveDeployment;
    if (!parsed?.roomCode || !parsed?.route?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveResumeSession(uid: string, dep: ActiveDeployment | null) {
  try {
    if (!dep) {
      window.localStorage.removeItem(`${RESUME_STORAGE_PREFIX}${uid}`);
    } else {
      window.localStorage.setItem(`${RESUME_STORAGE_PREFIX}${uid}`, JSON.stringify(dep));
    }
  } catch {
    // Ignore storage quota issues
  }
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Free Fire Match Setup Selections
  const [setupMode, setSetupMode] = useState<LobbySetupMode>('solo_warmup');
  const [selectedRoute, setSelectedRoute] = useState<NepalRoutePreset>(NEPAL_ROUTES[0]);
  const [selectedRounds, setSelectedRounds] = useState<3 | 4 | 5>(4);
  const [withAiBots, setWithAiBots] = useState(true);
  const [arenaPointsByRoute, setArenaPointsByRoute] = useState<Record<string, ArenaPoint[]>>({});

  // Clean Game Lobby Modals
  const [showMatchSetup, setShowMatchSetup] = useState(false);
  const [showRouteMapPreview, setShowRouteMapPreview] = useState(false);
  const [showTournaments, setShowTournaments] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showCustomHud, setShowCustomHud] = useState(false);

  const [openRooms, setOpenRooms] = useState<CombatRoomDoc[]>([]);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [deploying, setDeploying] = useState(false);

  const [leaderboard, setLeaderboard] = useState<UserProfile[]>([]);
  const [deployment, setDeployment] = useState<ActiveDeployment | null>(null);
  const [resumableSession, setResumableSession] = useState<ActiveDeployment | null>(null);
  const [restartNonce, setRestartNonce] = useState(0);
  const [matchSummary, setMatchSummary] = useState<{
    winnerName: string;
    myKills: number;
    didWin: boolean;
    myRounds: number;
    oppRounds: number;
    roundsToWin: number;
  } | null>(null);

  // Google Maps Demo Key Tier 1 & 2 quota listener
  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Firebase Auth readiness gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          const synced = await syncUserProfile(user);
          setProfile(synced);
          setResumableSession(loadSavedResume(synced.uid));
        } catch (err) {
          console.error(err);
        }
      } else {
        setProfile(null);
        setResumableSession(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Subscribe to open rooms in Firestore once authenticated
  useEffect(() => {
    if (!authReady || !profile?.uid) return;
    const path = 'rooms';
    const q = query(
      collection(db, path),
      where('status', 'in', ['waiting', 'active']),
      limit(20)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: CombatRoomDoc[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              code: String(data.code || ''),
              hostUid: String(data.hostUid || ''),
              hostName: String(data.hostName || 'Host'),
              mode: data.mode || 'duel_1v1',
              routeId: String(data.routeId || NEPAL_ROUTES[0].id),
              routeName: String(data.routeName || NEPAL_ROUTES[0].name),
              maxPlayers: Number(data.maxPlayers || 2),
              playerUids: Array.isArray(data.playerUids) ? data.playerUids : [],
              status: data.status || 'waiting',
              tournamentId: data.tournamentId ? String(data.tournamentId) : undefined,
            };
          })
          .filter((r) => r.status === 'waiting' || r.status === 'active')
          .slice(0, 12);
        setOpenRooms(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return unsub;
  }, [authReady, profile?.uid]);

  // Fetch leaderboard when leaderboard modal opens
  useEffect(() => {
    if (!authReady || !profile?.uid || !showLeaderboard) return;
    void fetchLeaderboard().then(setLeaderboard);
  }, [authReady, profile?.uid, showLeaderboard]);

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In failed. Please allow popups and retry.'
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRoutePathReady = useCallback(
    (points: ArenaPoint[]) => {
      setArenaPointsByRoute((prev) => ({
        ...prev,
        [selectedRoute.id]: points,
      }));
    },
    [selectedRoute.id]
  );

  const getPointsForRoute = (routeId: string) =>
    arenaPointsByRoute[routeId] || getRouteFallbackArenaPoints(routeId);

  const handleCreateRoom = async (mode: 'duel_1v1' | 'multiplayer_ffa') => {
    if (!profile || deploying) return;
    setDeploying(true);
    setLobbyError(null);
    try {
      const room = await createCombatRoom({
        hostUid: profile.uid,
        hostName: profile.displayName,
        mode,
        routeId: selectedRoute.id,
        routeName: selectedRoute.name,
        maxPlayers: mode === 'duel_1v1' ? 2 : 6,
      });
      const nextDep: ActiveDeployment = {
        roomCode: room.code,
        mode,
        route: selectedRoute,
        arenaPoints: getPointsForRoute(selectedRoute.id),
        roundsToWin: selectedRounds,
        withAiBots,
      };
      setShowMatchSetup(false);
      setDeployment(nextDep);
      setResumableSession(nextDep);
      saveResumeSession(profile.uid, nextDep);
    } catch (err: unknown) {
      setLobbyError(err instanceof Error ? err.message : 'Failed to create room.');
    } finally {
      setDeploying(false);
    }
  };

  const handleJoinRoom = async (code: string) => {
    if (!profile || !code.trim() || deploying) return;
    setDeploying(true);
    setLobbyError(null);
    try {
      const joined = await joinCombatRoomByCode(code, profile.uid);
      if (!joined) {
        setLobbyError('Room code not found.');
        return;
      }
      const routeObj =
        NEPAL_ROUTES.find((r) => r.id === joined.routeId) || selectedRoute;
      const nextDep: ActiveDeployment = {
        roomCode: joined.code,
        mode: joined.mode,
        route: routeObj,
        arenaPoints: getPointsForRoute(routeObj.id),
        roundsToWin: selectedRounds,
        withAiBots,
      };
      setShowMatchSetup(false);
      setDeployment(nextDep);
      setResumableSession(nextDep);
      saveResumeSession(profile.uid, nextDep);
    } catch (err: unknown) {
      setLobbyError(err instanceof Error ? err.message : 'Unable to join room.');
    } finally {
      setDeploying(false);
    }
  };

  const handleSoloWarmup = () => {
    if (!profile) return;
    const nextDep: ActiveDeployment = {
      roomCode: 'AI-ARENA',
      mode: 'solo_warmup',
      route: selectedRoute,
      arenaPoints: getPointsForRoute(selectedRoute.id),
      roundsToWin: selectedRounds,
      withAiBots: true,
    };
    setShowMatchSetup(false);
    setDeployment(nextDep);
    setResumableSession(nextDep);
    saveResumeSession(profile.uid, nextDep);
  };

  const handlePlayGame = () => {
    if (setupMode === 'solo_warmup') {
      handleSoloWarmup();
    } else if (setupMode === 'tournament') {
      setShowTournaments(true);
    } else {
      void handleCreateRoom(setupMode);
    }
  };

  const handleResumeGame = () => {
    if (!resumableSession) return;
    setMatchSummary(null);
    setDeployment(resumableSession);
  };

  const handleMatchFinish = async (result: {
    winnerUid: string;
    winnerName: string;
    myKills: number;
    didWin: boolean;
    myRounds: number;
    oppRounds: number;
    roundsToWin: number;
  }) => {
    setMatchSummary({
      winnerName: result.winnerName,
      myKills: result.myKills,
      didWin: result.didWin,
      myRounds: result.myRounds,
      oppRounds: result.oppRounds,
      roundsToWin: result.roundsToWin,
    });
    setResumableSession(null);
    if (profile) saveResumeSession(profile.uid, null);

    if (!profile || !deployment) return;

    try {
      await recordMatchStats(
        profile.uid,
        result.didWin,
        result.myKills,
        result.didWin ? (deployment.tournamentId ? 35 : 15) : 3
      );
      const updatedProfile = await syncUserProfile(auth.currentUser!);
      setProfile(updatedProfile);

      if (deployment.mode !== 'solo_warmup') {
        await completeCombatRoom(deployment.roomCode, result.winnerUid, result.winnerName);
      }

      if (deployment.tournamentId && deployment.matchId) {
        await advanceTournamentMatch(
          deployment.tournamentId,
          deployment.matchId,
          result.winnerUid,
          result.winnerName
        );
      }
    } catch (err) {
      console.error('Error recording match finish:', err);
    }
  };

  const quotaBanner = quotaExceeded ? (
    <div className="fixed top-0 inset-x-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-900 shadow-sm">
      <span>
        Google Maps Platform quota reached. If you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-amber-950 underline hover:text-amber-800"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
    </div>
  ) : null;

  // --- Active 3D Battle Arena ---
  if (profile && deployment) {
    return (
      <ErrorBoundary>
        {quotaBanner}
        <BattleArena3D
          roomCode={deployment.roomCode}
          mode={deployment.mode}
          route={deployment.route}
          arenaPoints={deployment.arenaPoints}
          profile={profile}
          roundsToWin={deployment.roundsToWin}
          withAiBots={deployment.withAiBots}
          restartTrigger={restartNonce}
          onRematchStarted={() => setMatchSummary(null)}
          onMatchFinish={handleMatchFinish}
          onExitArena={() => {
            if (!matchSummary) {
              setResumableSession(deployment);
              saveResumeSession(profile.uid, deployment);
            }
            setDeployment(null);
            setMatchSummary(null);
          }}
        />
        {matchSummary && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4">
            <div className="w-full max-w-md rounded-2xl border border-amber-400/35 bg-[#121820] p-7 text-center shadow-2xl">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-400">
                <Trophy className="h-8 w-8" />
              </div>
              <h2 className="mt-4 font-display text-3xl font-bold text-white">
                {matchSummary.didWin ? 'BOOYAH! VICTORY' : 'SERIES COMPLETE'}
              </h2>
              <p className="mt-1 text-sm text-slate-300">
                Winner: <span className="font-semibold text-amber-400">{matchSummary.winnerName}</span>
              </p>
              <div className="mt-5 grid grid-cols-3 gap-2.5 rounded-xl border border-white/10 bg-[#0b0f14] p-4">
                <div>
                  <div className="text-[11px] text-slate-400">Rounds</div>
                  <div className="font-mono-num text-xl font-bold text-cyan-300">
                    {matchSummary.myRounds} – {matchSummary.oppRounds}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Your Kills</div>
                  <div className="font-mono-num text-xl font-bold text-white">
                    {matchSummary.myKills}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Reward</div>
                  <div className="font-display pt-1 text-sm font-bold text-emerald-400">
                    {matchSummary.didWin ? '+15 Trophies' : '+3 Trophies'}
                  </div>
                </div>
              </div>
              <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setMatchSummary(null);
                    setResumableSession(deployment);
                    saveResumeSession(profile.uid, deployment);
                    setRestartNonce((n) => n + 1);
                  }}
                  className="flex items-center justify-center gap-2 rounded-xl bg-amber-500 py-3 text-sm font-bold text-slate-950 hover:bg-amber-400"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Restart Match</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMatchSummary(null);
                    setResumableSession(null);
                    saveResumeSession(profile.uid, null);
                    setDeployment(null);
                  }}
                  className="rounded-xl border border-white/20 bg-[#0b0f14] py-3 text-sm font-bold text-white hover:border-cyan-400 hover:text-cyan-200"
                >
                  Return to Lobby
                </button>
              </div>
            </div>
          </div>
        )}
      </ErrorBoundary>
    );
  }

  // --- Title / Google Sign-In Gate ---
  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b0f14] text-slate-300">
        <div className="font-display text-lg font-semibold">Loading Gorkha Drop...</div>
      </div>
    );
  }

  if (!profile) {
    return (
      <ErrorBoundary>
        {quotaBanner}
        <div className="relative flex h-screen w-screen items-end overflow-hidden bg-[#0b0f14] p-6 sm:items-center sm:p-12">
          <img
            src="/src/assets/images/ff_lobby_character_stage_1797143688561.jpg"
            alt="Gorkha Drop Nepal Tactical Shooter Lobby"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0b0f14]/92 via-[#0b0f14]/45 to-transparent" />

          <div className="relative z-10 max-w-md">
            <div className="font-display text-xs font-bold tracking-[0.25em] text-amber-400 uppercase">
              Nepal Route Battle Royale
            </div>
            <h1 className="mt-2 font-display text-5xl font-black tracking-tight text-white sm:text-6xl">
              GORKHA DROP
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-200">
              नेपालकै रुटहरूमा Free Fire शैलीको 3D मल्टिप्लेयर फाइट र नकआउट टुर्नामेन्ट। Google बाट लगइन गरी सिधै म्याच सुरु गर्नुहोस्।
            </p>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={authLoading}
              className="mt-7 flex items-center gap-3 rounded-xl bg-amber-500 px-6 py-3.5 text-sm font-bold text-slate-950 shadow-xl shadow-amber-500/25 transition-colors hover:bg-amber-400 disabled:opacity-60"
            >
              <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#0b0f14"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              <span>{authLoading ? 'Signing in...' : 'Sign in with Google to Play'}</span>
            </button>

            {authError && (
              <div className="mt-4 rounded-xl border border-red-500/40 bg-red-950/80 px-4 py-2.5 text-xs text-red-200">
                {authError}
              </div>
            )}
          </div>
        </div>
      </ErrorBoundary>
    );
  }

  // --- Clean Free Fire Game Lobby (Zero Middle Clutter, Character Centerpiece, Match Setup + Play/Resume Dock) ---
  return (
    <ErrorBoundary>
      {quotaBanner}
      <div className="relative h-screen w-screen overflow-hidden bg-[#0b0f14] text-slate-100 select-none">
        {/* Full-Bleed Center Character Stage Backdrop */}
        <img
          src="/src/assets/images/ff_lobby_character_stage_1797143688561.jpg"
          alt="Gorkha Drop Lobby Stage"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0b0f14]/88 via-transparent to-[#0b0f14]/65" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0b0f14]/55 via-transparent to-[#0b0f14]/65" />

        {/* Top Bar: Operator Identity (Left) & Compact Game Actions (Right) */}
        <header className="relative z-20 flex items-center justify-between gap-6 px-5 py-4 sm:px-7">
          {/* Player Badge */}
          <div className="flex items-center gap-3 rounded-xl border border-white/15 bg-[#0b0f14]/80 px-3.5 py-2 backdrop-blur-sm">
            {profile.photoUrl ? (
              <img
                src={profile.photoUrl}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-lg object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500 font-display text-sm font-black text-slate-950">
                {profile.displayName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate font-display text-sm font-bold text-white">
                {profile.displayName}
              </div>
              <div className="font-mono-num flex items-center gap-2 text-[11px] text-amber-400">
                <span>{profile.wins}W</span>
                <span className="text-slate-500">·</span>
                <span>{profile.kills}K</span>
                <span className="text-slate-500">·</span>
                <span>{profile.trophies} Trophies</span>
              </div>
            </div>
          </div>

          {/* Right Game Utility Buttons */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCustomHud(true)}
              className="flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-[#0b0f14]/85 px-3 py-2 text-xs font-semibold text-cyan-200 backdrop-blur-sm hover:border-cyan-400 whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Custom HUD</span>
            </button>
            <button
              type="button"
              onClick={() => setShowTournaments(true)}
              className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#0b0f14]/85 px-3 py-2 text-xs font-semibold text-slate-200 backdrop-blur-sm hover:border-amber-400 hover:text-white whitespace-nowrap shrink-0"
            >
              <Trophy className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden sm:inline">Tournaments</span>
            </button>
            <button
              type="button"
              onClick={() => setShowLeaderboard(true)}
              className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#0b0f14]/85 px-3 py-2 text-xs font-semibold text-slate-200 backdrop-blur-sm hover:border-amber-400 hover:text-white whitespace-nowrap shrink-0"
            >
              <Shield className="h-3.5 w-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Rankings</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutPlayer()}
              className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#0b0f14]/85 px-3 py-2 text-xs font-medium text-slate-300 backdrop-blur-sm hover:border-red-400 hover:text-white whitespace-nowrap shrink-0"
              title="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Sign out</span>
            </button>
          </div>
        </header>

        {/* Left Edge Minimal Quick Menu (Match Setup & Open Rooms) */}
        <div className="absolute bottom-6 left-5 z-20 flex flex-col items-start gap-2.5 sm:left-7">
          {openRooms.length > 0 && (
            <button
              type="button"
              onClick={() => setShowMatchSetup(true)}
              className="flex items-center gap-2 rounded-xl border border-amber-400/45 bg-[#0b0f14]/85 px-3.5 py-2 text-xs font-semibold text-amber-300 backdrop-blur-sm hover:border-amber-400"
            >
              <Users className="h-4 w-4" />
              <span>Join Live Rooms ({openRooms.length})</span>
            </button>
          )}
          <div className="hidden text-[11px] text-slate-300/85 sm:block">
            Drag Screen = Look · WASD / Stick = Move · FIRE / [F] = Shoot · [G] Gloo · [C] Crouch
          </div>
        </div>

        {/* Bottom-Right Classic Free Fire Launch Corner (Match Setup Selector + Resume + Play Game) */}
        <div className="absolute right-5 bottom-6 z-20 flex flex-col items-end gap-3 sm:right-7">
          {/* Compact Mode & Route Selector Card (Opens Match Setup) */}
          <button
            type="button"
            onClick={() => setShowMatchSetup(true)}
            className="flex w-72 items-center justify-between gap-3 rounded-xl border border-white/20 bg-[#0b0f14]/88 px-4 py-3 text-left backdrop-blur-sm transition-colors hover:border-amber-400"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] font-bold text-amber-400">
                <Settings2 className="h-3.5 w-3.5 shrink-0" />
                <span>MATCH SETUP</span>
                <span className="text-slate-500">·</span>
                <span>{selectedRounds} ROUNDS</span>
              </div>
              <div className="mt-0.5 truncate font-display text-base font-bold text-white">
                {MODE_LABELS[setupMode].title}
              </div>
              <div className="truncate text-xs text-slate-300">
                {selectedRoute.nameNp} ({selectedRoute.name})
              </div>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
          </button>

          {/* Primary Play / Resume Game Action Row */}
          <div className="flex items-center gap-2.5">
            {resumableSession && (
              <button
                type="button"
                onClick={handleResumeGame}
                className="flex items-center gap-2 rounded-xl border border-cyan-400/60 bg-cyan-500/20 px-5 py-4 font-display text-sm font-black tracking-wide text-cyan-200 shadow-lg backdrop-blur-sm transition-colors hover:bg-cyan-500/30 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-4 w-4" />
                <span>RESUME GAME</span>
              </button>
            )}

            <button
              type="button"
              disabled={deploying}
              onClick={handlePlayGame}
              className="flex items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-9 py-4 font-display text-base font-black tracking-wider text-slate-950 shadow-xl shadow-amber-500/30 transition-transform hover:scale-[1.02] hover:from-amber-400 hover:to-orange-400 active:scale-[0.99] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-5 w-5 fill-slate-950" />
              <span>{deploying ? 'STARTING...' : 'PLAY GAME'}</span>
            </button>
          </div>
        </div>

        {/* ========================================================================
            CLEAN OVERLAY MODALS (Match Setup, Tournaments, Leaderboard, Custom HUD)
            ======================================================================== */}

        {/* 1. Match Setup Modal */}
        {showMatchSetup && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
            <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/15 bg-[#121820] p-6 shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div>
                  <h2 className="font-display text-2xl font-bold text-white">Match Setup</h2>
                  <p className="text-xs text-slate-400">
                    Choose game mode, match rounds, and Nepal route battleground.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMatchSetup(false)}
                  className="rounded-lg border border-white/15 p-2 text-slate-300 hover:border-amber-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Game Mode Selector */}
              <div className="mt-5">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  1. Select Game Mode
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {(['duel_1v1', 'multiplayer_ffa', 'solo_warmup', 'tournament'] as LobbySetupMode[]).map(
                    (m) => {
                      const active = setupMode === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setSetupMode(m)}
                          className={`rounded-xl border p-3 text-left transition-colors ${
                            active
                              ? 'border-amber-400 bg-amber-500/15'
                              : 'border-white/10 bg-[#0b0f14] hover:border-white/25'
                          }`}
                        >
                          <div className="font-display text-sm font-bold text-white">
                            {MODE_LABELS[m].title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {MODE_LABELS[m].sub}
                          </div>
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              {/* Match Rounds & Random AI Players Selector */}
              <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-white/10 bg-[#0b0f14] p-3.5">
                  <div>
                    <div className="text-xs font-bold text-white">2. Match Rounds</div>
                    <div className="text-[11px] text-slate-400">
                      First player to win 4–5 rounds claims Booyah
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {([3, 4, 5] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setSelectedRounds(r)}
                        className={`flex-1 rounded-lg px-2.5 py-2 text-xs font-bold transition-colors ${
                          selectedRounds === r
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-white/5 text-slate-300 hover:text-white'
                        }`}
                      >
                        {r} Rounds
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-white/10 bg-[#0b0f14] p-3.5">
                  <div>
                    <div className="text-xs font-bold text-white">Random AI Players</div>
                    <div className="text-[11px] text-slate-400">
                      Add roaming AI bots in multiplayer & solo matches
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setWithAiBots(true)}
                      className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
                        withAiBots
                          ? 'bg-cyan-500 text-slate-950'
                          : 'bg-white/5 text-slate-300 hover:text-white'
                      }`}
                    >
                      AI Bots ON
                    </button>
                    <button
                      type="button"
                      onClick={() => setWithAiBots(false)}
                      className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
                        !withAiBots
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-white/5 text-slate-300 hover:text-white'
                      }`}
                    >
                      Human Only
                    </button>
                  </div>
                </div>
              </div>

              {/* Nepal Route Selector */}
              <div className="mt-5">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    3. Nepal Route Battleground
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowRouteMapPreview((v) => !v)}
                    className="text-xs font-semibold text-cyan-400 hover:text-cyan-300"
                  >
                    {showRouteMapPreview ? 'Hide Route Map' : 'Preview Route Map'}
                  </button>
                </div>

                <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {NEPAL_ROUTES.map((r) => {
                    const active = selectedRoute.id === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setSelectedRoute(r)}
                        className={`rounded-xl border p-3 text-left transition-colors ${
                          active
                            ? 'border-amber-400 bg-amber-500/12'
                            : 'border-white/10 bg-[#0b0f14] hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-sm font-bold text-white">
                            {r.nameNp}
                          </span>
                          <MapPin
                            className={`h-4 w-4 shrink-0 ${
                              active ? 'text-amber-400' : 'text-slate-500'
                            }`}
                          />
                        </div>
                        <div className="mt-0.5 text-xs text-amber-400/90">{r.name}</div>
                      </button>
                    );
                  })}
                </div>

                {showRouteMapPreview && (
                  <div className="mt-3">
                    <NepalRouteMap
                      route={selectedRoute}
                      onRoutePathReady={handleRoutePathReady}
                      className="h-[260px] w-full"
                    />
                  </div>
                )}
              </div>

              {/* Join Room by Code / Open Rooms (when 1v1 or Multiplayer selected) */}
              {(setupMode === 'duel_1v1' || setupMode === 'multiplayer_ffa') && (
                <div className="mt-5 rounded-xl border border-white/10 bg-[#0b0f14] p-4">
                  <div className="text-xs font-bold text-white">Join Room or Open Matches</div>
                  <div className="mt-2.5 flex gap-2">
                    <input
                      type="text"
                      value={joinCodeInput}
                      onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                      placeholder="Enter Room Code (e.g. K7X29M)"
                      maxLength={12}
                      className="flex-1 rounded-xl border border-white/10 bg-[#121820] px-3.5 py-2.5 font-mono-num text-xs text-white uppercase outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      disabled={deploying || !joinCodeInput.trim()}
                      onClick={() => void handleJoinRoom(joinCodeInput)}
                      className="rounded-xl bg-cyan-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
                    >
                      Join Room
                    </button>
                  </div>

                  {openRooms.length > 0 && (
                    <div className="mt-3 space-y-2">
                      {openRooms.slice(0, 4).map((room) => (
                        <div
                          key={room.id}
                          className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#121820] px-3 py-2"
                        >
                          <div className="min-w-0 text-xs">
                            <span className="font-mono-num font-bold text-amber-400">{room.code}</span>
                            <span className="mx-1.5 text-slate-500">·</span>
                            <span className="text-white">{room.hostName}</span>
                            <span className="mx-1.5 text-slate-500">·</span>
                            <span className="text-slate-400">
                              {room.playerUids.length}/{room.maxPlayers}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleJoinRoom(room.code)}
                            className="rounded-lg bg-amber-500 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-amber-400"
                          >
                            Join
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {lobbyError && (
                <div className="mt-4 rounded-lg bg-red-950/70 px-3 py-2 text-xs text-red-200">
                  {lobbyError}
                </div>
              )}

              <div className="mt-6 flex items-center justify-end gap-3 border-t border-white/10 pt-4">
                <button
                  type="button"
                  onClick={() => setShowMatchSetup(false)}
                  className="rounded-xl border border-white/15 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:text-white"
                >
                  Save Setup
                </button>
                <button
                  type="button"
                  disabled={deploying}
                  onClick={handlePlayGame}
                  className="flex items-center gap-2 rounded-xl bg-amber-500 px-6 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  <Swords className="h-4 w-4" />
                  <span>{setupMode === 'tournament' ? 'Open Tournaments' : 'Confirm & Play'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 2. Tournaments Overlay Modal */}
        {showTournaments && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4">
            <div className="max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-white/15 bg-[#0b0f14] p-6 shadow-2xl">
              <div className="mb-5 flex items-center justify-between border-b border-white/10 pb-4">
                <div className="flex items-center gap-2.5">
                  <Trophy className="h-5 w-5 text-amber-400" />
                  <h2 className="font-display text-xl font-bold text-white">
                    Nepal Knockout Tournaments
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTournaments(false)}
                  className="rounded-lg border border-white/15 p-2 text-slate-300 hover:border-amber-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <TournamentPanel
                profile={profile}
                selectedRoute={selectedRoute}
                onLaunchTournamentMatch={({ roomCode, routeId, tournamentId, matchId }) => {
                  const routeObj =
                    NEPAL_ROUTES.find((r) => r.id === routeId) || selectedRoute;
                  const nextDep: ActiveDeployment = {
                    roomCode,
                    mode: 'tournament_match',
                    route: routeObj,
                    arenaPoints: getPointsForRoute(routeObj.id),
                    roundsToWin: selectedRounds,
                    withAiBots: false,
                    tournamentId,
                    matchId,
                  };
                  setShowTournaments(false);
                  setDeployment(nextDep);
                  setResumableSession(nextDep);
                  saveResumeSession(profile.uid, nextDep);
                }}
              />
            </div>
          </div>
        )}

        {/* 3. Leaderboard Overlay Modal */}
        {showLeaderboard && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4">
            <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/15 bg-[#121820] p-6 shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div className="flex items-center gap-2.5">
                  <Shield className="h-6 w-6 text-amber-400" />
                  <h2 className="font-display text-xl font-bold text-white">
                    Nepal Route Rankings
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowLeaderboard(false)}
                  className="rounded-lg border border-white/15 p-2 text-slate-300 hover:border-amber-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-xs text-slate-400">
                      <th className="py-2.5 pr-4">Rank</th>
                      <th className="py-2.5 pr-4">Operator</th>
                      <th className="py-2.5 pr-4 text-right">Wins</th>
                      <th className="py-2.5 pr-4 text-right">Kills</th>
                      <th className="py-2.5 pr-4 text-right">Matches</th>
                      <th className="py-2.5 text-right">Trophies</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {leaderboard.map((row, idx) => (
                      <tr key={row.uid} className="text-slate-200">
                        <td className="py-3 pr-4 font-mono-num text-amber-400">#{idx + 1}</td>
                        <td className="py-3 pr-4 font-semibold text-white">{row.displayName}</td>
                        <td className="py-3 pr-4 text-right font-mono-num">{row.wins}</td>
                        <td className="py-3 pr-4 text-right font-mono-num">{row.kills}</td>
                        <td className="py-3 pr-4 text-right font-mono-num">{row.matchesPlayed}</td>
                        <td className="py-3 text-right font-mono-num font-bold text-amber-400">
                          {row.trophies}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 4. Free Fire Custom HUD Editor */}
        {showCustomHud && (
          <CustomHudModal uid={profile.uid} onClose={() => setShowCustomHud(false)} />
        )}
      </div>
    </ErrorBoundary>
  );
}

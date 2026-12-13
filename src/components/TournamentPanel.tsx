import React, { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { Award, Play, Plus, Swords, Trophy, Users } from 'lucide-react';
import { NEPAL_ROUTES } from '../data/nepalRoutes';
import {
  createCombatRoom,
  createTournament,
  db,
  handleFirestoreError,
  joinCombatRoomByCode,
  joinTournament,
  OperationType,
  startTournamentBracket,
} from '../lib/firebase';
import type { NepalRoutePreset, TournamentDoc, TournamentMatchNode, UserProfile } from '../types/game';

interface TournamentPanelProps {
  profile: UserProfile;
  selectedRoute: NepalRoutePreset;
  onLaunchTournamentMatch: (params: {
    roomCode: string;
    routeId: string;
    tournamentId: string;
    matchId: string;
  }) => void;
}

export const TournamentPanel: React.FC<TournamentPanelProps> = ({
  profile,
  selectedRoute,
  onLaunchTournamentMatch,
}) => {
  const [tournaments, setTournaments] = useState<TournamentDoc[]>([]);
  const [title, setTitle] = useState('Nepal Cup Championship');
  const [maxPlayers, setMaxPlayers] = useState<4 | 8>(4);
  const [creating, setCreating] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);

  useEffect(() => {
    const path = 'tournaments';
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(12)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: TournamentDoc[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || 'Nepal Tournament'),
            hostUid: String(data.hostUid || ''),
            hostName: String(data.hostName || 'Host'),
            routeId: String(data.routeId || NEPAL_ROUTES[0].id),
            routeName: String(data.routeName || NEPAL_ROUTES[0].name),
            maxPlayers: data.maxPlayers === 8 ? 8 : 4,
            participantUids: Array.isArray(data.participantUids) ? data.participantUids : [],
            participants: Array.isArray(data.participants) ? data.participants : [],
            matches: Array.isArray(data.matches) ? data.matches : [],
            status: data.status || 'registration',
            championUid: data.championUid ? String(data.championUid) : undefined,
            championName: data.championName ? String(data.championName) : undefined,
          };
        });
        setTournaments(rows);
        if (!activeId && rows.length > 0) {
          setActiveId(rows[0].id);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return unsub;
  }, [activeId]);

  const activeTournament = tournaments.find((t) => t.id === activeId) || tournaments[0] || null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || creating) return;
    setCreating(true);
    try {
      const created = await createTournament({
        title: title.trim(),
        hostUid: profile.uid,
        hostName: profile.displayName,
        hostPhoto: profile.photoUrl,
        routeId: selectedRoute.id,
        routeName: selectedRoute.name,
        maxPlayers,
      });
      setActiveId(created.id);
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async (t: TournamentDoc) => {
    setBusyMsg('Registering...');
    try {
      await joinTournament(t.id, {
        uid: profile.uid,
        displayName: profile.displayName,
        photoUrl: profile.photoUrl,
      });
    } finally {
      setBusyMsg(null);
    }
  };

  const handleStartBracket = async (t: TournamentDoc) => {
    setBusyMsg('Generating knockout bracket...');
    try {
      await startTournamentBracket(t);
    } finally {
      setBusyMsg(null);
    }
  };

  const handleEnterMatch = async (t: TournamentDoc, match: TournamentMatchNode) => {
    setBusyMsg(`Joining bracket match ${match.roomCode}...`);
    try {
      let room = null;
      try {
        room = await joinCombatRoomByCode(match.roomCode, profile.uid);
      } catch {
        // Room already full/active or not yet readable; WebSocket room join handles direct match reconnect
      }

      if (!room) {
        try {
          await createCombatRoom({
            hostUid: profile.uid,
            hostName: profile.displayName,
            mode: 'tournament_match',
            routeId: t.routeId,
            routeName: t.routeName,
            maxPlayers: 2,
            tournamentId: t.id,
            matchIndex: match.slot,
            forcedCode: match.roomCode,
          });
        } catch {
          // Opponent created room simultaneously; proceed straight to WebSocket arena
        }
      }

      onLaunchTournamentMatch({
        roomCode: match.roomCode,
        routeId: t.routeId,
        tournamentId: t.id,
        matchId: match.id,
      });
    } finally {
      setBusyMsg(null);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Create & List Tournaments */}
      <div className="flex flex-col gap-5 lg:col-span-5">
        <form
          onSubmit={handleCreate}
          className="rounded-2xl border border-white/10 bg-[#121820] p-5"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-bold text-white">
              Host Nepal Tournament
            </h3>
            <span className="text-xs text-amber-400">{selectedRoute.nameNp}</span>
          </div>

          <div className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-400">
                Tournament Name
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
                placeholder="Kathmandu Showdown Cup"
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#0b0f14] px-3.5 py-2.5 text-sm text-white outline-none focus:border-amber-400"
              />
            </div>

            <div className="flex items-center gap-2">
              {([4, 8] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setMaxPlayers(sz)}
                  className={`flex-1 rounded-xl border py-2 text-xs font-semibold transition-colors ${
                    maxPlayers === sz
                      ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                      : 'border-white/10 bg-[#0b0f14] text-slate-400 hover:text-white'
                  }`}
                >
                  {sz}-Player Knockout
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={creating}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>{creating ? 'Creating...' : 'Create Tournament'}</span>
            </button>
          </div>
        </form>

        <div className="rounded-2xl border border-white/10 bg-[#121820] p-5">
          <h4 className="font-display text-sm font-bold text-slate-200">
            Active & Open Tournaments
          </h4>
          <div className="mt-3 space-y-2.5">
            {tournaments.length === 0 && (
              <p className="text-xs text-slate-400">
                No tournaments yet. Host the first Nepal Route Cup above!
              </p>
            )}
            {tournaments.map((t) => {
              const selected = activeTournament?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveId(t.id)}
                  className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                    selected
                      ? 'border-amber-400 bg-amber-500/10'
                      : 'border-white/10 bg-[#0b0f14] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-display text-sm font-bold text-white">
                      {t.title}
                    </span>
                    <span className="font-mono-num shrink-0 text-[11px] text-amber-400">
                      {t.participants.length}/{t.maxPlayers}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                    <span>{t.routeName}</span>
                    <span>·</span>
                    <span className="capitalize">
                      {t.status.replace('_', ' ')}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right: Live Tournament Bracket View */}
      <div className="rounded-2xl border border-white/10 bg-[#121820] p-6 lg:col-span-7">
        {!activeTournament ? (
          <div className="flex h-full min-h-[320px] flex-col items-center justify-center text-center text-slate-400">
            <Trophy className="h-10 w-10 text-amber-500/60" />
            <p className="mt-3 text-sm">Select or create a Nepal Route Tournament to view the bracket.</p>
          </div>
        ) : (
          <div>
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <h3 className="font-display text-2xl font-bold text-white">
                  {activeTournament.title}
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  Route: {activeTournament.routeName} · Host: {activeTournament.hostName}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {activeTournament.status === 'registration' &&
                  !activeTournament.participantUids.includes(profile.uid) &&
                  activeTournament.participants.length < activeTournament.maxPlayers && (
                    <button
                      type="button"
                      onClick={() => handleJoin(activeTournament)}
                      className="rounded-xl bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400"
                    >
                      Join Bracket
                    </button>
                  )}

                {activeTournament.status === 'registration' &&
                  activeTournament.hostUid === profile.uid &&
                  activeTournament.participants.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => handleStartBracket(activeTournament)}
                      className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Start Bracket ({activeTournament.participants.length} Players)</span>
                    </button>
                  )}
              </div>
            </div>

            {busyMsg && (
              <div className="mt-3 rounded-lg bg-amber-500/15 px-3 py-2 text-xs text-amber-300">
                {busyMsg}
              </div>
            )}

            {/* Champion Banner */}
            {activeTournament.status === 'completed' && activeTournament.championName && (
              <div className="mt-4 flex items-center gap-3 rounded-xl border border-amber-400/40 bg-amber-500/15 p-4">
                <Award className="h-8 w-8 text-amber-400" />
                <div>
                  <div className="text-xs font-semibold text-amber-300">Tournament Champion</div>
                  <div className="font-display text-xl font-bold text-white">
                    {activeTournament.championName}
                  </div>
                </div>
              </div>
            )}

            {/* Registered Roster */}
            <div className="mt-5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                <Users className="h-4 w-4 text-cyan-400" />
                <span>
                  Registered Operators ({activeTournament.participants.length}/{activeTournament.maxPlayers})
                </span>
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {activeTournament.participants.map((p, idx) => (
                  <div
                    key={p.uid}
                    className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#0b0f14] px-2.5 py-2"
                  >
                    <span className="font-mono-num text-[11px] text-amber-400">#{idx + 1}</span>
                    <span className="truncate text-xs font-medium text-slate-200">
                      {p.displayName}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Bracket Rounds */}
            {activeTournament.matches.length > 0 && (
              <div className="mt-6 space-y-5">
                {Array.from(new Set(activeTournament.matches.map((m) => m.round)))
                  .sort((a, b) => a - b)
                  .map((roundNum) => {
                    const roundMatches = activeTournament.matches.filter((m) => m.round === roundNum);
                    const totalRounds = Math.max(...activeTournament.matches.map((m) => m.round));
                    const roundLabel =
                      roundNum === totalRounds
                        ? 'Grand Final'
                        : roundNum === totalRounds - 1
                          ? 'Semifinals'
                          : 'Quarterfinals';

                    return (
                      <div key={roundNum}>
                        <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                          {roundLabel}
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {roundMatches.map((m) => {
                            const isMyMatch =
                              m.p1Uid === profile.uid || m.p2Uid === profile.uid;
                            const canFight = isMyMatch && m.status === 'ready';

                            return (
                              <div
                                key={m.id}
                                className="rounded-xl border border-white/10 bg-[#0b0f14] p-3.5"
                              >
                                <div className="flex items-center justify-between text-[11px] text-slate-400">
                                  <span className="font-mono-num">Match {m.roomCode}</span>
                                  <span className="capitalize text-cyan-400">{m.status}</span>
                                </div>

                                <div className="mt-2.5 space-y-1.5 text-xs">
                                  <div
                                    className={`flex items-center justify-between rounded px-2 py-1 ${
                                      m.winnerUid && m.winnerUid === m.p1Uid
                                        ? 'bg-emerald-500/20 font-bold text-emerald-300'
                                        : 'bg-white/5 text-slate-200'
                                    }`}
                                  >
                                    <span className="truncate">{m.p1Name || 'TBD'}</span>
                                    {m.winnerUid === m.p1Uid && <span>WIN</span>}
                                  </div>
                                  <div
                                    className={`flex items-center justify-between rounded px-2 py-1 ${
                                      m.winnerUid && m.winnerUid === m.p2Uid
                                        ? 'bg-emerald-500/20 font-bold text-emerald-300'
                                        : 'bg-white/5 text-slate-200'
                                    }`}
                                  >
                                    <span className="truncate">{m.p2Name || 'TBD'}</span>
                                    {m.winnerUid === m.p2Uid && <span>WIN</span>}
                                  </div>
                                </div>

                                {canFight && (
                                  <button
                                    type="button"
                                    onClick={() => handleEnterMatch(activeTournament, m)}
                                    className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
                                  >
                                    <Swords className="h-3.5 w-3.5" />
                                    <span>Enter Duel Now</span>
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

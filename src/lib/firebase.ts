import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  CombatRoomDoc,
  TournamentDoc,
  TournamentMatchNode,
  TournamentParticipant,
  UserProfile,
} from '../types/game';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  await syncUserProfile(cred.user);
  return cred.user;
}

export async function signOutPlayer(): Promise<void> {
  await signOut(auth);
}

export async function syncUserProfile(user: User): Promise<UserProfile> {
  const userPath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/account`;
  const userRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'account');

  const safeName = (user.displayName || user.email?.split('@')[0] || 'GorkhaPlayer').slice(0, 80);
  const safePhoto = (user.photoURL || '').slice(0, 512);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const initialData = {
        uid: user.uid,
        displayName: safeName,
        photoUrl: safePhoto,
        wins: 0,
        kills: 0,
        matchesPlayed: 0,
        trophies: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(userRef, initialData);
    } else {
      await updateDoc(userRef, {
        displayName: safeName,
        photoUrl: safePhoto,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }

  if (user.email) {
    try {
      await setDoc(
        privateRef,
        {
          uid: user.uid,
          email: user.email.slice(0, 254),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, privatePath);
    }
  }

  try {
    const latest = await getDoc(userRef);
    const d = latest.data();
    return {
      uid: user.uid,
      displayName: String(d?.displayName || safeName),
      photoUrl: String(d?.photoUrl || safePhoto),
      wins: Number(d?.wins || 0),
      kills: Number(d?.kills || 0),
      matchesPlayed: Number(d?.matchesPlayed || 0),
      trophies: Number(d?.trophies || 0),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }
}

export async function recordMatchStats(
  uid: string,
  didWin: boolean,
  kills: number,
  trophiesEarned: number
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      matchesPlayed: increment(1),
      wins: increment(didWin ? 1 : 0),
      kills: increment(Math.max(0, kills)),
      trophies: increment(Math.max(0, trophiesEarned)),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchLeaderboard(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(
      collection(db, 'users'),
      orderBy('wins', 'desc'),
      limit(15)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid || d.id),
        displayName: String(data.displayName || 'Player'),
        photoUrl: String(data.photoUrl || ''),
        wins: Number(data.wins || 0),
        kills: Number(data.kills || 0),
        matchesPlayed: Number(data.matchesPlayed || 0),
        trophies: Number(data.trophies || 0),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export async function createCombatRoom(params: {
  hostUid: string;
  hostName: string;
  mode: 'duel_1v1' | 'multiplayer_ffa' | 'tournament_match';
  routeId: string;
  routeName: string;
  maxPlayers: number;
  tournamentId?: string;
  matchIndex?: number;
  forcedCode?: string;
}): Promise<CombatRoomDoc> {
  const code = params.forcedCode || generateRoomCode();
  const roomId = `room_${code}`;
  const path = `rooms/${roomId}`;

  const payload: Record<string, unknown> = {
    code,
    hostUid: params.hostUid,
    hostName: params.hostName.slice(0, 80),
    mode: params.mode,
    routeId: params.routeId,
    routeName: params.routeName.slice(0, 120),
    maxPlayers: Math.min(8, Math.max(2, params.maxPlayers)),
    playerUids: [params.hostUid],
    status: 'waiting',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.tournamentId) payload.tournamentId = params.tournamentId;
  if (typeof params.matchIndex === 'number') payload.matchIndex = params.matchIndex;

  try {
    await setDoc(doc(db, 'rooms', roomId), payload);
    return {
      id: roomId,
      code,
      hostUid: params.hostUid,
      hostName: params.hostName.slice(0, 80),
      mode: params.mode,
      routeId: params.routeId,
      routeName: params.routeName.slice(0, 120),
      maxPlayers: Math.min(8, Math.max(2, params.maxPlayers)),
      playerUids: [params.hostUid],
      status: 'waiting',
      tournamentId: params.tournamentId,
      matchIndex: params.matchIndex,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function joinCombatRoomByCode(code: string, uid: string): Promise<CombatRoomDoc | null> {
  const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!cleanCode) return null;
  const roomId = `room_${cleanCode}`;
  const path = `rooms/${roomId}`;
  const ref = doc(db, 'rooms', roomId);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data();
    const playerUids = Array.isArray(data.playerUids) ? [...data.playerUids] : [];
    const maxPlayers = Number(data.maxPlayers || 2);

    if (!playerUids.includes(uid)) {
      if (data.status !== 'waiting' || playerUids.length >= maxPlayers) {
        throw new Error('Room is full or already finished.');
      }
      playerUids.push(uid);
      await updateDoc(ref, {
        playerUids,
        status: playerUids.length >= 2 ? 'active' : 'waiting',
        updatedAt: serverTimestamp(),
      });
    }

    return {
      id: roomId,
      code: String(data.code || cleanCode),
      hostUid: String(data.hostUid),
      hostName: String(data.hostName),
      mode: data.mode,
      routeId: String(data.routeId),
      routeName: String(data.routeName),
      maxPlayers,
      playerUids,
      status: playerUids.length >= 2 ? 'active' : data.status,
      tournamentId: data.tournamentId ? String(data.tournamentId) : undefined,
      matchIndex: typeof data.matchIndex === 'number' ? data.matchIndex : undefined,
    };
  } catch (err) {
    if (err instanceof Error && err.message === 'Room is full or already finished.') {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function completeCombatRoom(
  roomCode: string,
  winnerUid: string,
  winnerName: string
): Promise<void> {
  const roomId = `room_${roomCode.toUpperCase()}`;
  const path = `rooms/${roomId}`;
  const ref = doc(db, 'rooms', roomId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    if (snap.data()?.status === 'completed') return;
    await updateDoc(ref, {
      status: 'completed',
      winnerUid: winnerUid.slice(0, 128),
      winnerName: winnerName.slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchOpenRooms(): Promise<CombatRoomDoc[]> {
  const path = 'rooms';
  try {
    const q = query(
      collection(db, 'rooms'),
      where('status', 'in', ['waiting', 'active']),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          code: String(data.code),
          hostUid: String(data.hostUid),
          hostName: String(data.hostName),
          mode: data.mode,
          routeId: String(data.routeId),
          routeName: String(data.routeName),
          maxPlayers: Number(data.maxPlayers || 2),
          playerUids: Array.isArray(data.playerUids) ? data.playerUids : [],
          status: data.status,
          tournamentId: data.tournamentId ? String(data.tournamentId) : undefined,
        };
      })
      .filter((r) => r.status === 'waiting' || r.status === 'active');
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createTournament(params: {
  title: string;
  hostUid: string;
  hostName: string;
  hostPhoto: string;
  routeId: string;
  routeName: string;
  maxPlayers: 4 | 8;
}): Promise<TournamentDoc> {
  const tId = `tourn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `tournaments/${tId}`;

  const firstParticipant: TournamentParticipant = {
    uid: params.hostUid,
    displayName: params.hostName.slice(0, 80),
    photoUrl: params.hostPhoto.slice(0, 512),
  };

  try {
    await setDoc(doc(db, 'tournaments', tId), {
      title: params.title.slice(0, 100),
      hostUid: params.hostUid,
      hostName: params.hostName.slice(0, 80),
      routeId: params.routeId,
      routeName: params.routeName.slice(0, 120),
      maxPlayers: params.maxPlayers,
      participantUids: [params.hostUid],
      participants: [firstParticipant],
      matches: [],
      status: 'registration',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: tId,
      title: params.title.slice(0, 100),
      hostUid: params.hostUid,
      hostName: params.hostName.slice(0, 80),
      routeId: params.routeId,
      routeName: params.routeName.slice(0, 120),
      maxPlayers: params.maxPlayers,
      participantUids: [params.hostUid],
      participants: [firstParticipant],
      matches: [],
      status: 'registration',
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function joinTournament(
  tournamentId: string,
  participant: TournamentParticipant
): Promise<void> {
  const path = `tournaments/${tournamentId}`;
  const ref = doc(db, 'tournaments', tournamentId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const data = snap.data();
    const uids: string[] = Array.isArray(data.participantUids) ? [...data.participantUids] : [];
    const list: TournamentParticipant[] = Array.isArray(data.participants)
      ? [...data.participants]
      : [];
    if (uids.includes(participant.uid)) return;
    if (uids.length >= Number(data.maxPlayers || 4) || data.status !== 'registration') return;

    uids.push(participant.uid);
    list.push({
      uid: participant.uid,
      displayName: participant.displayName.slice(0, 80),
      photoUrl: participant.photoUrl.slice(0, 512),
    });

    await updateDoc(ref, {
      participantUids: uids,
      participants: list,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function startTournamentBracket(tournament: TournamentDoc): Promise<void> {
  const path = `tournaments/${tournament.id}`;
  const ref = doc(db, 'tournaments', tournament.id);
  const p = tournament.participants;
  if (p.length < 2) return;

  const totalRound1 = tournament.maxPlayers === 8 && p.length > 4 ? 4 : 2;
  const matches: TournamentMatchNode[] = [];

  for (let i = 0; i < totalRound1; i++) {
    const p1 = p[i * 2];
    const p2 = p[i * 2 + 1];
    const roomCode = `T${tournament.id.slice(-4).toUpperCase()}R1M${i + 1}`;
    const hasBoth = Boolean(p1 && p2);
    const autoWin = Boolean(p1 && !p2);

    matches.push({
      id: `r1_m${i}`,
      round: 1,
      slot: i,
      p1Uid: p1?.uid || '',
      p1Name: p1?.displayName || 'BYE',
      p2Uid: p2?.uid || '',
      p2Name: p2?.displayName || 'BYE',
      winnerUid: autoWin ? p1.uid : '',
      winnerName: autoWin ? p1.displayName : '',
      roomCode,
      status: autoWin ? 'completed' : hasBoth ? 'ready' : 'pending',
    });
  }

  if (totalRound1 === 4) {
    for (let i = 0; i < 2; i++) {
      matches.push({
        id: `r2_m${i}`,
        round: 2,
        slot: i,
        p1Uid: '',
        p1Name: 'TBD',
        p2Uid: '',
        p2Name: 'TBD',
        winnerUid: '',
        winnerName: '',
        roomCode: `T${tournament.id.slice(-4).toUpperCase()}R2M${i + 1}`,
        status: 'pending',
      });
    }
    matches.push({
      id: 'r3_m0',
      round: 3,
      slot: 0,
      p1Uid: '',
      p1Name: 'TBD',
      p2Uid: '',
      p2Name: 'TBD',
      winnerUid: '',
      winnerName: '',
      roomCode: `T${tournament.id.slice(-4).toUpperCase()}FIN`,
      status: 'pending',
    });
  } else {
    // 4-player bracket -> Final is round 2
    const r1m0 = matches[0];
    const r1m1 = matches[1];
    matches.push({
      id: 'r2_m0',
      round: 2,
      slot: 0,
      p1Uid: r1m0?.winnerUid || '',
      p1Name: r1m0?.winnerName || 'TBD',
      p2Uid: r1m1?.winnerUid || '',
      p2Name: r1m1?.winnerName || 'TBD',
      winnerUid: '',
      winnerName: '',
      roomCode: `T${tournament.id.slice(-4).toUpperCase()}FIN`,
      status: r1m0?.winnerUid && r1m1?.winnerUid ? 'ready' : 'pending',
    });
  }

  try {
    await updateDoc(ref, {
      status: 'in_progress',
      matches,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function advanceTournamentMatch(
  tournamentId: string,
  matchId: string,
  winnerUid: string,
  winnerName: string
): Promise<void> {
  const path = `tournaments/${tournamentId}`;
  const ref = doc(db, 'tournaments', tournamentId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const data = snap.data();
    if (data.status === 'completed') return;

    const matches: TournamentMatchNode[] = Array.isArray(data.matches)
      ? data.matches.map((m: TournamentMatchNode) => ({ ...m }))
      : [];

    const idx = matches.findIndex((m) => m.id === matchId);
    if (idx === -1) return;
    const current = matches[idx];
    if (current.status === 'completed') return;

    current.winnerUid = winnerUid;
    current.winnerName = winnerName;
    current.status = 'completed';

    const maxRound = Math.max(...matches.map((m) => m.round));
    if (current.round === maxRound) {
      await updateDoc(ref, {
        matches,
        status: 'completed',
        championUid: winnerUid,
        championName: winnerName,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    // Advance winner into next round
    const nextRound = current.round + 1;
    const nextSlot = Math.floor(current.slot / 2);
    const nextMatch = matches.find((m) => m.round === nextRound && m.slot === nextSlot);
    if (nextMatch) {
      if (current.slot % 2 === 0) {
        nextMatch.p1Uid = winnerUid;
        nextMatch.p1Name = winnerName;
      } else {
        nextMatch.p2Uid = winnerUid;
        nextMatch.p2Name = winnerName;
      }
      if (nextMatch.p1Uid && nextMatch.p2Uid) {
        nextMatch.status = 'ready';
      }
    }

    await updateDoc(ref, {
      matches,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

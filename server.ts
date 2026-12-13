import express from 'express';
import { createServer as createHttpServer } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  ARENA_COLLIDERS,
  HOUSE_SPECS,
  createArenaLoot,
  pickRandomAiProfiles,
  rayHitsArenaColliders,
  resolveObstacleMovement,
} from './src/data/arenaStructures.ts';
import type {
  GameMode,
  KillFeedEntry,
  NetGlooWall,
  NetLootItem,
  NetPlayerState,
  RoomSnapshot,
  ShotVisualEvent,
  WeaponId,
} from './src/types/game.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

interface WeaponServerConfig {
  damage: number;
  headshotMultiplier: number;
  fireRateMs: number;
  range: number;
}

const WEAPON_STATS: Record<WeaponId, WeaponServerConfig> = {
  ak47: { damage: 24, headshotMultiplier: 1.85, fireRateMs: 120, range: 150 },
  mp40: { damage: 17, headshotMultiplier: 1.6, fireRateMs: 72, range: 100 },
  awm: { damage: 78, headshotMultiplier: 2.2, fireRateMs: 850, range: 245 },
  m1887: { damage: 68, headshotMultiplier: 1.75, fireRateMs: 480, range: 36 },
  pan: { damage: 65, headshotMultiplier: 1.5, fireRateMs: 380, range: 4.2 },
};

interface ClientMeta {
  ws: WebSocket;
  uid: string;
  roomCode: string;
}

interface ServerGrenade {
  id: string;
  ownerUid: string;
  ownerName: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  explodeAt: number;
}

interface BotBrainState {
  waypointIdx: number;
  strafePhase: number;
  nextShotAt: number;
  nextDecisionAt: number;
}

interface ServerRoom {
  roomCode: string;
  mode: GameMode;
  routeId: string;
  withAiBots: boolean;
  status: 'waiting' | 'active' | 'completed';
  players: Map<string, NetPlayerState>;
  botBrains: Map<string, BotBrainState>;
  lastShotAt: Map<string, number>;
  glooWalls: NetGlooWall[];
  activeGrenades: ServerGrenade[];
  lootItems: NetLootItem[];
  lootRespawnAt: Map<string, number>;
  zone: {
    centerX: number;
    centerZ: number;
    radius: number;
    targetRadius: number;
    phase: number;
    dps: number;
  };
  winnerUid: string | null;
  winnerName: string | null;
  currentRound: number;
  roundsToWin: number;
  roundStatus: 'fighting' | 'round_break';
  roundWinnerUid: string | null;
  roundWinnerName: string | null;
  roundBreakUntil: number;
  countdownSec: number;
  elapsedSec: number;
  startedAt: number | null;
}

const SPAWN_SLOTS: Array<{ x: number; z: number; yaw: number }> = [
  { x: -72, z: 22, yaw: -Math.PI / 2 },
  { x: 72, z: -22, yaw: Math.PI / 2 },
  { x: -24, z: -64, yaw: Math.PI },
  { x: 24, z: 64, yaw: 0 },
  { x: -55, z: -48, yaw: -Math.PI * 0.75 },
  { x: 55, z: 48, yaw: Math.PI * 0.25 },
  { x: 0, z: -78, yaw: Math.PI },
  { x: 0, z: 78, yaw: 0 },
  { x: -32, z: -6.5, yaw: 0 },
  { x: 32, z: 6.5, yaw: Math.PI },
  { x: -12, z: 36, yaw: -Math.PI / 2 },
  { x: 12, z: -36, yaw: Math.PI / 2 },
];

const AI_PATROL_POINTS: Array<{ x: number; z: number }> = [
  // Inside Houses + Doorways + Road Hiding Spots
  ...HOUSE_SPECS.map((h) => ({ x: h.x + 1.5, z: h.z + 1.5 })),
  { x: 0, z: 0 },
  { x: -22, z: 12 },
  { x: 22, z: -12 },
  { x: -42, z: -10 },
  { x: 42, z: 10 },
  { x: -16, z: -42 },
  { x: 16, z: 42 },
];

const rooms = new Map<string, ServerRoom>();
const clientSockets = new Map<WebSocket, ClientMeta>();

function getOrCreateRoom(
  roomCode: string,
  mode: GameMode,
  routeId: string,
  roundsToWin = 4,
  withAiBots = true
): ServerRoom {
  let room = rooms.get(roomCode);
  if (!room) {
    room = {
      roomCode,
      mode,
      routeId,
      withAiBots,
      status: 'waiting',
      players: new Map(),
      botBrains: new Map(),
      lastShotAt: new Map(),
      glooWalls: [],
      activeGrenades: [],
      lootItems: createArenaLoot(),
      lootRespawnAt: new Map(),
      zone: {
        centerX: 0,
        centerZ: 0,
        radius: 120,
        targetRadius: 20,
        phase: 1,
        dps: 4,
      },
      winnerUid: null,
      winnerName: null,
      currentRound: 1,
      roundsToWin: Math.min(7, Math.max(1, Math.round(roundsToWin) || 4)),
      roundStatus: 'fighting',
      roundWinnerUid: null,
      roundWinnerName: null,
      roundBreakUntil: 0,
      countdownSec: 0,
      elapsedSec: 0,
      startedAt: null,
    };
    rooms.set(roomCode, room);
  }
  return room;
}

function populateRandomAiBots(room: ServerRoom, forceRefreshNames = false) {
  if (!room.withAiBots) {
    for (const [uid, p] of room.players.entries()) {
      if (p.isBot) {
        room.players.delete(uid);
        room.botBrains.delete(uid);
      }
    }
    return;
  }

  const desiredBots = room.mode === 'tournament_match' ? 0 : 4;
  const existingBots = Array.from(room.players.values()).filter((p) => p.isBot);
  if (!forceRefreshNames && existingBots.length === desiredBots) return;

  for (const b of existingBots) {
    room.players.delete(b.uid);
    room.botBrains.delete(b.uid);
  }

  if (desiredBots <= 0) return;
  const profiles = pickRandomAiProfiles(desiredBots);
  profiles.forEach((bp, idx) => {
    const sp = SPAWN_SLOTS[(idx + 2) % SPAWN_SLOTS.length];
    room.players.set(bp.uid, {
      uid: bp.uid,
      displayName: bp.displayName,
      photoUrl: '',
      isBot: true,
      x: sp.x,
      y: 0,
      z: sp.z,
      yaw: sp.yaw,
      pitch: 0,
      hp: 175,
      maxHp: 175,
      ep: 40,
      armor: 35,
      weapon: bp.weapon,
      glooWalls: 2,
      medkits: 1,
      grenades: 1,
      kills: 0,
      deaths: 0,
      roundWins: 0,
      alive: true,
      isMoving: false,
      isCrouching: false,
      isProne: false,
      isHealing: false,
      teamSlot: 10 + idx,
    });
    room.botBrains.set(bp.uid, {
      waypointIdx: Math.floor(Math.random() * AI_PATROL_POINTS.length),
      strafePhase: Math.random() * Math.PI * 2,
      nextShotAt: Date.now() + 1400 + Math.random() * 900,
      nextDecisionAt: Date.now() + 1000 + Math.random() * 1500,
    });
  });
}

function serializeRoom(room: ServerRoom): RoomSnapshot {
  return {
    roomCode: room.roomCode,
    mode: room.mode,
    routeId: room.routeId,
    status: room.status,
    players: Array.from(room.players.values()),
    glooWalls: room.glooWalls,
    lootItems: room.lootItems,
    zone: room.zone,
    winnerUid: room.winnerUid,
    winnerName: room.winnerName,
    currentRound: room.currentRound,
    roundsToWin: room.roundsToWin,
    roundStatus: room.roundStatus,
    roundWinnerUid: room.roundWinnerUid,
    roundWinnerName: room.roundWinnerName,
    countdownSec: room.countdownSec,
    elapsedSec: room.elapsedSec,
  };
}

function broadcastToRoom(roomCode: string, payload: unknown) {
  const msg = JSON.stringify(payload);
  for (const [ws, meta] of clientSockets.entries()) {
    if (meta.roomCode === roomCode && ws.readyState === WebSocket.OPEN) {
      ws.send(msg);
    }
  }
}

function resetRoundOnly(room: ServerRoom) {
  room.status = 'active';
  room.roundStatus = 'fighting';
  room.roundWinnerUid = null;
  room.roundWinnerName = null;
  room.roundBreakUntil = 0;
  room.glooWalls = [];
  room.activeGrenades = [];
  room.lootItems = createArenaLoot();
  room.lootRespawnAt.clear();
  room.zone = {
    centerX: 0,
    centerZ: 0,
    radius: 120,
    targetRadius: 20,
    phase: 1,
    dps: 4,
  };
  room.elapsedSec = 0;
  room.startedAt = Date.now();

  let humanIdx = 0;
  let botIdx = 0;
  const humanCount = Math.max(2, Array.from(room.players.values()).filter((p) => !p.isBot).length);
  for (const player of room.players.values()) {
    if (player.isBot) {
      const botSlot = 2 + ((botIdx + room.currentRound) % (SPAWN_SLOTS.length - 2));
      const spawn = SPAWN_SLOTS[botSlot];
      player.x = spawn.x;
      player.y = 0;
      player.z = spawn.z;
      player.yaw = spawn.yaw;
      player.pitch = 0;
      player.hp = 175;
      player.maxHp = 175;
      player.ep = 40;
      player.armor = 35;
      player.alive = true;
      player.isMoving = false;
      player.isCrouching = false;
      player.isProne = false;
      player.isHealing = false;
      const brain = room.botBrains.get(player.uid);
      if (brain) {
        brain.nextShotAt = Date.now() + 1200 + Math.random() * 800;
        brain.waypointIdx = Math.floor(Math.random() * AI_PATROL_POINTS.length);
      }
      botIdx++;
    } else {
      const shiftedSlot = (humanIdx + (room.currentRound - 1)) % humanCount;
      const spawn = SPAWN_SLOTS[shiftedSlot % 8];
      player.x = spawn.x;
      player.y = 0;
      player.z = spawn.z;
      player.yaw = spawn.yaw;
      player.pitch = 0;
      player.hp = 200;
      player.maxHp = 200;
      player.ep = 50;
      player.armor = 50;
      player.glooWalls = 4;
      player.medkits = 2;
      player.grenades = 2;
      player.alive = true;
      player.isCrouching = false;
      player.isProne = false;
      player.isHealing = false;
      player.teamSlot = humanIdx;
      humanIdx++;
    }
  }
}

function resetRoomForMatch(room: ServerRoom) {
  room.winnerUid = null;
  room.winnerName = null;
  room.currentRound = 1;
  populateRandomAiBots(room, true);
  for (const player of room.players.values()) {
    player.kills = 0;
    player.deaths = 0;
    player.roundWins = 0;
  }
  resetRoundOnly(room);
}

function rayHitsBox2D(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  boxX: number,
  boxY: number,
  boxZ: number,
  boxYaw: number,
  halfW: number,
  halfH: number,
  halfD: number
): number | null {
  // Transform ray into local gloo wall space
  const relX = ox - boxX;
  const relY = oy - boxY;
  const relZ = oz - boxZ;
  const cos = Math.cos(-boxYaw);
  const sin = Math.sin(-boxYaw);

  const lox = relX * cos - relZ * sin;
  const loz = relX * sin + relZ * cos;
  const ldx = dx * cos - dz * sin;
  const ldz = dx * sin + dz * cos;

  const min = [-halfW, 0, -halfD];
  const max = [halfW, halfH * 2, halfD];
  const orig = [lox, relY, loz];
  const dir = [ldx, dy, ldz];

  let tMin = 0;
  let tMax = maxDist;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-6) {
      if (orig[i] < min[i] || orig[i] > max[i]) return null;
    } else {
      let t1 = (min[i] - orig[i]) / dir[i];
      let t2 = (max[i] - orig[i]) / dir[i];
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return null;
    }
  }
  return tMin > 0 ? tMin : null;
}

function rayHitsPlayer(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  target: NetPlayerState
): { dist: number; headshot: boolean } | null {
  const headY = target.y + (target.isProne ? 0.45 : target.isCrouching ? 1.1 : 1.58);
  const hx = ox - target.x;
  const hy = oy - headY;
  const hz = oz - target.z;
  const bHead = hx * dx + hy * dy + hz * dz;
  const cHead = hx * hx + hy * hy + hz * hz - 0.38 * 0.38;
  const discHead = bHead * bHead - cHead;
  if (discHead >= 0) {
    const t = -bHead - Math.sqrt(discHead);
    if (t > 0.2 && t <= maxDist) {
      return { dist: t, headshot: true };
    }
  }

  const bodyHeights = target.isProne
    ? [0.32]
    : target.isCrouching
      ? [0.65, 0.35]
      : [1.05, 0.55];
  for (const bh of bodyHeights) {
    const by = target.y + bh;
    const bx = ox - target.x;
    const bdy = oy - by;
    const bz = oz - target.z;
    const b = bx * dx + bdy * dy + bz * dz;
    const c = bx * bx + bdy * bdy + bz * bz - 0.54 * 0.54;
    const disc = b * b - c;
    if (disc >= 0) {
      const t = -b - Math.sqrt(disc);
      if (t > 0.2 && t <= maxDist) {
        return { dist: t, headshot: false };
      }
    }
  }
  return null;
}

function checkMatchWinner(room: ServerRoom) {
  if (room.status !== 'active' || room.roundStatus !== 'fighting') return;
  const allPlayers = Array.from(room.players.values());
  if (allPlayers.length < 2) return;

  const humans = allPlayers.filter((p) => !p.isBot);
  const bots = allPlayers.filter((p) => p.isBot);
  const aliveHumans = humans.filter((p) => p.alive);
  const aliveBots = bots.filter((p) => p.alive);

  let roundVictor: NetPlayerState | null = null;
  if (humans.length >= 2) {
    // 2+ real players (with optional AI bots): last standing human wins the round immediately!
    if (aliveHumans.length === 1) {
      roundVictor = aliveHumans[0];
    } else if (aliveHumans.length === 0) {
      roundVictor = aliveBots[0] || [...humans].sort((a, b) => b.kills - a.kills)[0];
    }
  } else if (humans.length === 1) {
    // 1 human vs AI bots
    if (!humans[0].alive) {
      roundVictor = aliveBots[0] || bots[0];
    } else if (bots.length > 0 && aliveBots.length === 0) {
      roundVictor = humans[0];
    }
  }

  if (!roundVictor) return;

  roundVictor.roundWins += 1;
  room.roundWinnerUid = roundVictor.uid;
  room.roundWinnerName = roundVictor.displayName;

  if (roundVictor.roundWins >= room.roundsToWin) {
    room.status = 'completed';
    room.winnerUid = roundVictor.uid;
    room.winnerName = roundVictor.displayName;
    broadcastToRoom(room.roomCode, {
      type: 'match_over',
      winnerUid: roundVictor.uid,
      winnerName: roundVictor.displayName,
      currentRound: room.currentRound,
      roundsToWin: room.roundsToWin,
      players: allPlayers,
    });
  } else {
    room.roundStatus = 'round_break';
    room.roundBreakUntil = Date.now() + 2800;
    broadcastToRoom(room.roomCode, {
      type: 'round_over',
      round: room.currentRound,
      roundsToWin: room.roundsToWin,
      winnerUid: roundVictor.uid,
      winnerName: roundVictor.displayName,
      players: allPlayers,
    });
  }
}

function executeServerFireShot(
  room: ServerRoom,
  shooter: NetPlayerState,
  weapon: WeaponId,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number
) {
  const stats = WEAPON_STATS[weapon] || WEAPON_STATS.ak47;
  const len = Math.hypot(dx, dy, dz) || 1;
  const ndx = dx / len;
  const ndy = dy / len;
  const ndz = dz / len;

  // 1. Check static House Walls, Indoor Dividers, Crates, Boulders & Bunkers
  let maxDist = stats.range;
  const hitStaticDist = rayHitsArenaColliders(ox, oy, oz, ndx, ndy, ndz, maxDist, ARENA_COLLIDERS);
  if (hitStaticDist !== null && hitStaticDist < maxDist) {
    maxDist = hitStaticDist;
  }

  // 2. Check Gloo Walls
  let closestWallDist = maxDist;
  let hitWall: NetGlooWall | null = null;
  for (const wall of room.glooWalls) {
    if (wall.hp <= 0) continue;
    const dist = rayHitsBox2D(
      ox,
      oy,
      oz,
      ndx,
      ndy,
      ndz,
      closestWallDist,
      wall.x,
      wall.y,
      wall.z,
      wall.yaw,
      2.1,
      1.25,
      0.28
    );
    if (dist !== null && dist < closestWallDist) {
      closestWallDist = dist;
      hitWall = wall;
    }
  }

  // 3. Check closest opponent BEFORE any wall/cover
  let closestPlayerDist = closestWallDist;
  let hitTarget: NetPlayerState | null = null;
  let isHeadshot = false;
  for (const other of room.players.values()) {
    if (other.uid === shooter.uid || !other.alive) continue;
    const hit = rayHitsPlayer(ox, oy, oz, ndx, ndy, ndz, closestPlayerDist, other);
    if (hit && hit.dist < closestPlayerDist) {
      closestPlayerDist = hit.dist;
      hitTarget = other;
      isHeadshot = hit.headshot;
    }
  }

  let dealtDamage = 0;
  if (hitTarget) {
    const rawDmg = isHeadshot
      ? Math.round(stats.damage * stats.headshotMultiplier)
      : stats.damage;
    if (!isHeadshot && hitTarget.armor > 0) {
      const absorbed = Math.min(hitTarget.armor, Math.round(rawDmg * 0.35));
      hitTarget.armor -= absorbed;
      dealtDamage = rawDmg - absorbed;
    } else {
      dealtDamage = rawDmg;
    }

    hitTarget.hp = Math.max(0, hitTarget.hp - dealtDamage);

    if (hitTarget.hp <= 0 && hitTarget.alive) {
      hitTarget.alive = false;
      hitTarget.deaths += 1;
      shooter.kills += 1;

      const killEvent: KillFeedEntry = {
        id: `kill_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        killerName: shooter.displayName,
        victimName: hitTarget.displayName,
        weapon,
        headshot: isHeadshot,
        timestamp: Date.now(),
      };
      broadcastToRoom(room.roomCode, { type: 'kill_feed', entry: killEvent });
      checkMatchWinner(room);
    }
  } else if (hitWall) {
    hitWall.hp = Math.max(0, hitWall.hp - stats.damage);
    if (hitWall.hp <= 0) {
      room.glooWalls = room.glooWalls.filter((w) => w.id !== hitWall!.id);
    }
  }

  const endDist = hitTarget || hitWall ? closestPlayerDist : maxDist;
  const shotEvent: ShotVisualEvent = {
    shooterUid: shooter.uid,
    weapon,
    origin: [ox, oy, oz],
    end: [ox + ndx * endDist, oy + ndy * endDist, oz + ndz * endDist],
    hitUid: hitTarget ? hitTarget.uid : null,
    headshot: isHeadshot,
    damage: dealtDamage,
  };
  broadcastToRoom(room.roomCode, { type: 'shot_event', shot: shotEvent });
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size, connectedClients: clientSockets.size });
  });

  app.get('/api/rooms/live', (_req, res) => {
    const active = Array.from(rooms.values()).map((r) => ({
      roomCode: r.roomCode,
      mode: r.mode,
      routeId: r.routeId,
      status: r.status,
      playerCount: r.players.size,
    }));
    res.json({ rooms: active });
  });

  const httpServer = createHttpServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'join_room') {
        const roomCode = String(msg.roomCode || 'DEFAULT').toUpperCase().slice(0, 16);
        const mode = (msg.mode as GameMode) || 'duel_1v1';
        const routeId = String(msg.routeId || 'ktm_heritage_route');
        const requestedRounds = Number(msg.roundsToWin) || 4;
        const withAiBots = msg.withAiBots !== false;
        const uid = String(msg.uid || '');
        const displayName = String(msg.displayName || 'Operator').slice(0, 48);
        const photoUrl = String(msg.photoUrl || '');

        if (!uid) return;

        // Remove from previous room if switching
        const prev = clientSockets.get(ws);
        if (prev && prev.roomCode !== roomCode) {
          const oldRoom = rooms.get(prev.roomCode);
          oldRoom?.players.delete(prev.uid);
        }

        const room = getOrCreateRoom(roomCode, mode, routeId, requestedRounds, withAiBots);
        const humanCountBefore = Array.from(room.players.values()).filter((p) => !p.isBot).length;
        if (humanCountBefore === 0) {
          room.routeId = routeId;
          room.withAiBots = withAiBots;
          room.roundsToWin = Math.min(7, Math.max(1, Math.round(requestedRounds) || 4));
        }

        const existingPlayer = room.players.get(uid);
        const slotIdx = existingPlayer ? existingPlayer.teamSlot : humanCountBefore;
        const spawn = SPAWN_SLOTS[slotIdx % 8];

        if (!existingPlayer) {
          room.players.set(uid, {
            uid,
            displayName,
            photoUrl,
            isBot: false,
            x: spawn.x,
            y: 0,
            z: spawn.z,
            yaw: spawn.yaw,
            pitch: 0,
            hp: 200,
            maxHp: 200,
            ep: 50,
            armor: 50,
            weapon: 'ak47',
            glooWalls: 4,
            medkits: 2,
            grenades: 2,
            kills: 0,
            deaths: 0,
            roundWins: 0,
            alive: true,
            isMoving: false,
            isCrouching: false,
            isProne: false,
            isHealing: false,
            teamSlot: slotIdx,
          });
        }

        clientSockets.set(ws, { ws, uid, roomCode });

        const humanPlayersCount = Array.from(room.players.values()).filter((p) => !p.isBot).length;
        // Auto-activate duel or tournament match once 2+ real players connect
        if (room.status === 'waiting' && humanPlayersCount >= 2) {
          resetRoomForMatch(room);
        } else if (room.mode === 'solo_warmup' && room.status === 'waiting') {
          resetRoomForMatch(room);
        }

        ws.send(JSON.stringify({ type: 'room_joined', snapshot: serializeRoom(room) }));
        broadcastToRoom(roomCode, { type: 'room_snapshot', snapshot: serializeRoom(room) });
        return;
      }

      const meta = clientSockets.get(ws);
      if (!meta) return;
      const room = rooms.get(meta.roomCode);
      if (!room) return;
      const player = room.players.get(meta.uid);
      if (!player) return;

      if (type === 'start_match') {
        if (room.status !== 'active') {
          resetRoomForMatch(room);
          broadcastToRoom(room.roomCode, { type: 'room_snapshot', snapshot: serializeRoom(room) });
        }
        return;
      }

      if (type === 'restart_match') {
        const humans = Array.from(room.players.values()).filter((p) => !p.isBot);
        if (humans.length >= 2 || room.withAiBots || room.mode === 'solo_warmup') {
          resetRoomForMatch(room);
          broadcastToRoom(room.roomCode, {
            type: 'match_restarted',
            snapshot: serializeRoom(room),
          });
        } else {
          room.status = 'waiting';
          room.winnerUid = null;
          room.winnerName = null;
          room.currentRound = 1;
          player.roundWins = 0;
          player.kills = 0;
          player.deaths = 0;
          broadcastToRoom(room.roomCode, {
            type: 'match_restarted',
            snapshot: serializeRoom(room),
          });
        }
        return;
      }

      if (type === 'player_state') {
        if (!player.alive) return;
        player.x = Math.max(-135, Math.min(135, Number(msg.x) || 0));
        player.y = Math.max(0, Math.min(18, Number(msg.y) || 0));
        player.z = Math.max(-135, Math.min(135, Number(msg.z) || 0));
        player.yaw = Number(msg.yaw) || 0;
        player.pitch = Number(msg.pitch) || 0;
        player.isMoving = Boolean(msg.isMoving);
        player.isCrouching = Boolean(msg.isCrouching);
        player.isProne = Boolean(msg.isProne);
        player.isHealing = Boolean(msg.isHealing);
        const w = String(msg.weapon || 'ak47') as WeaponId;
        if (w === 'ak47' || w === 'mp40' || w === 'awm' || w === 'm1887' || w === 'pan') {
          player.weapon = w;
        }
        return;
      }

      if (type === 'fire_shot') {
        if (!player.alive || room.status !== 'active' || room.roundStatus !== 'fighting') return;
        const weapon = (msg.weapon as WeaponId) || player.weapon;
        const stats = WEAPON_STATS[weapon] || WEAPON_STATS.ak47;
        const now = Date.now();
        const prevShot = room.lastShotAt.get(player.uid) || 0;
        if (now - prevShot < stats.fireRateMs * 0.78) return;
        room.lastShotAt.set(player.uid, now);

        const ox = Number(msg.ox) || player.x;
        const oy = Number(msg.oy) || player.y + 1.45;
        const oz = Number(msg.oz) || player.z;
        const dx = Number(msg.dx) || 0;
        const dy = Number(msg.dy) || 0;
        const dz = Number(msg.dz) || -1;

        executeServerFireShot(room, player, weapon, ox, oy, oz, dx, dy, dz);
        return;
      }

      if (type === 'deploy_gloo') {
        if (!player.alive || room.status !== 'active' || room.roundStatus !== 'fighting' || player.glooWalls <= 0) return;
        player.glooWalls -= 1;
        const defaultDist = player.isCrouching ? 2.6 : 3.4;
        const rawGx = typeof msg.x === 'number' ? msg.x : player.x - Math.sin(player.yaw) * defaultDist;
        const rawGz = typeof msg.z === 'number' ? msg.z : player.z - Math.cos(player.yaw) * defaultDist;
        const reqDist = Math.hypot(rawGx - player.x, rawGz - player.z);
        const clampedScale = reqDist > 5.0 ? 5.0 / reqDist : 1;
        const gx = player.x + (rawGx - player.x) * clampedScale;
        const gz = player.z + (rawGz - player.z) * clampedScale;
        const gyaw = typeof msg.yaw === 'number' ? msg.yaw : player.yaw;

        const wall: NetGlooWall = {
          id: `gloo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          ownerUid: player.uid,
          x: gx,
          y: 0,
          z: gz,
          yaw: gyaw,
          hp: 300,
          maxHp: 300,
        };
        room.glooWalls.push(wall);
        if (room.glooWalls.length > 20) {
          room.glooWalls.shift();
        }
        broadcastToRoom(room.roomCode, { type: 'room_snapshot', snapshot: serializeRoom(room) });
        return;
      }

      if (type === 'throw_grenade') {
        if (!player.alive || room.status !== 'active' || room.roundStatus !== 'fighting' || player.grenades <= 0) return;
        player.grenades -= 1;
        const dx = Number(msg.dx) || -Math.sin(player.yaw);
        const dy = Number(msg.dy) || 0.25;
        const dz = Number(msg.dz) || -Math.cos(player.yaw);
        const len = Math.hypot(dx, dy, dz) || 1;
        const speed = 22;
        const vx = (dx / len) * speed;
        const vy = (dy / len) * speed + 4.8;
        const vz = (dz / len) * speed;
        const ox = player.x - Math.sin(player.yaw) * 0.6;
        const oy = player.y + 1.5;
        const oz = player.z - Math.cos(player.yaw) * 0.6;
        const explodeAt = Date.now() + 2000;
        const gId = `nade_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

        room.activeGrenades.push({
          id: gId,
          ownerUid: player.uid,
          ownerName: player.displayName,
          x: ox,
          y: oy,
          z: oz,
          vx,
          vy,
          vz,
          explodeAt,
        });

        broadcastToRoom(room.roomCode, {
          type: 'grenade_thrown',
          grenade: {
            id: gId,
            shooterUid: player.uid,
            origin: [ox, oy, oz],
            velocity: [vx, vy, vz],
            explodeAt,
          },
        });
        broadcastToRoom(room.roomCode, { type: 'room_snapshot', snapshot: serializeRoom(room) });
        return;
      }

      if (type === 'use_medkit') {
        if (!player.alive || room.status !== 'active' || player.medkits <= 0) return;
        if (player.hp >= player.maxHp) return;
        player.medkits -= 1;
        player.hp = Math.min(player.maxHp, player.hp + 75);
        player.isHealing = false;
        broadcastToRoom(room.roomCode, { type: 'room_snapshot', snapshot: serializeRoom(room) });
        return;
      }

      if (type === 'claim_loot') {
        if (!player.alive || room.status !== 'active') return;
        const lootId = String(msg.lootId || '');
        const item = room.lootItems.find((l) => l.id === lootId && l.active);
        if (!item) return;
        const dist = Math.hypot(player.x - item.x, player.z - item.z);
        if (dist > 4.5) return;
        item.active = false;
        room.lootRespawnAt.set(item.id, Date.now() + 26000);
        if (item.kind === 'medkit') player.medkits = Math.min(6, player.medkits + 1);
        if (item.kind === 'gloo') player.glooWalls = Math.min(8, player.glooWalls + 2);
        if (item.kind === 'grenade') player.grenades = Math.min(5, player.grenades + 1);
        if (item.kind === 'mushroom') player.ep = Math.min(100, player.ep + 50);
        if (item.kind === 'armor') player.armor = Math.min(100, player.armor + 50);
        if (item.kind === 'ak47') player.weapon = 'ak47';
        if (item.kind === 'mp40') player.weapon = 'mp40';
        if (item.kind === 'awm') player.weapon = 'awm';
        if (item.kind === 'm1887') player.weapon = 'm1887';
        broadcastToRoom(room.roomCode, { type: 'room_snapshot', snapshot: serializeRoom(room) });
        return;
      }
    });

    ws.on('close', () => {
      const meta = clientSockets.get(ws);
      clientSockets.delete(ws);
      if (meta) {
        const room = rooms.get(meta.roomCode);
        if (room) {
          room.players.delete(meta.uid);
          const remainingHumans = Array.from(room.players.values()).filter((p) => !p.isBot);
          if (remainingHumans.length === 0) {
            rooms.delete(meta.roomCode);
          } else {
            broadcastToRoom(meta.roomCode, {
              type: 'room_snapshot',
              snapshot: serializeRoom(room),
            });
          }
        }
      }
    });
  });

  // Authoritative 20Hz simulation broadcast, AI bots, grenade physics, loot respawns & Safe Zone loop
  setInterval(() => {
    const now = Date.now();
    const dt = 0.05;
    for (const room of rooms.values()) {
      if (room.status === 'active' && room.roundStatus === 'round_break') {
        if (now >= room.roundBreakUntil) {
          room.currentRound += 1;
          resetRoundOnly(room);
          broadcastToRoom(room.roomCode, {
            type: 'round_started',
            round: room.currentRound,
            snapshot: serializeRoom(room),
          });
        }
      } else if (room.status === 'active' && room.roundStatus === 'fighting' && room.startedAt) {
        room.elapsedSec = Math.floor((now - room.startedAt) / 1000);
        // Shrink safe zone gradually
        if (room.zone.radius > room.zone.targetRadius) {
          room.zone.radius = Math.max(room.zone.targetRadius, room.zone.radius - 0.045);
          room.zone.phase = room.zone.radius < 45 ? 3 : room.zone.radius < 80 ? 2 : 1;
          room.zone.dps = room.zone.phase * 4;
        }

        // Respawn picked-up guns/ammo/medkits every ~26s
        for (const l of room.lootItems) {
          if (!l.active) {
            const resp = room.lootRespawnAt.get(l.id);
            if (resp && now >= resp) {
              l.active = true;
              room.lootRespawnAt.delete(l.id);
            }
          }
        }

        // Simulate Authoritative Random AI Bots (Patrol around houses, check cover occlusion, shoot)
        for (const bot of room.players.values()) {
          if (!bot.isBot || !bot.alive) continue;
          const brain = room.botBrains.get(bot.uid);
          if (!brain) continue;

          brain.strafePhase += dt * 1.6;

          // Find closest visible or nearby enemy (prefers humans or closer bots)
          let target: NetPlayerState | null = null;
          let targetDist = Infinity;
          let targetVisible = false;
          for (const candidate of room.players.values()) {
            if (candidate.uid === bot.uid || !candidate.alive) continue;
            const d = Math.hypot(candidate.x - bot.x, candidate.z - bot.z);
            const dx = (candidate.x - bot.x) / Math.max(0.01, d);
            const dz = (candidate.z - bot.z) / Math.max(0.01, d);
            const wallHit = rayHitsArenaColliders(bot.x, 1.4, bot.z, dx, 0, dz, d, ARENA_COLLIDERS);
            const hasLos = wallHit === null;
            const scoreDist = hasLos ? d * 0.65 : d;
            if (scoreDist < targetDist) {
              targetDist = scoreDist;
              target = candidate;
              targetVisible = hasLos;
            }
          }

          let moveDx = 0;
          let moveDz = 0;
          if (target && targetVisible && Math.hypot(target.x - bot.x, target.z - bot.z) < 55) {
            const realD = Math.hypot(target.x - bot.x, target.z - bot.z) || 1;
            bot.yaw = Math.atan2(-(target.x - bot.x), -(target.z - bot.z));
            const advance = realD > 26 ? 1 : realD < 11 ? -0.6 : 0;
            const strafe = Math.sin(brain.strafePhase) * 0.8;
            moveDx = -Math.sin(bot.yaw) * advance + Math.cos(bot.yaw) * strafe;
            moveDz = -Math.cos(bot.yaw) * advance - Math.sin(bot.yaw) * strafe;

            if (now >= brain.nextShotAt) {
              brain.nextShotAt = now + 950 + Math.random() * 850;
              const aimErrYaw = (Math.random() - 0.5) * 0.22;
              const aimErrY = (Math.random() - 0.5) * 0.08;
              const sdx = -Math.sin(bot.yaw + aimErrYaw);
              const sdz = -Math.cos(bot.yaw + aimErrYaw);
              executeServerFireShot(room, bot, bot.weapon, bot.x, 1.42, bot.z, sdx, aimErrY, sdz);
            }
          } else {
            // Patrol toward next house/route waypoint
            const wp = AI_PATROL_POINTS[brain.waypointIdx % AI_PATROL_POINTS.length];
            const wx = wp.x - bot.x;
            const wz = wp.z - bot.z;
            const wDist = Math.hypot(wx, wz);
            if (wDist < 3.2 || now >= brain.nextDecisionAt) {
              brain.waypointIdx = Math.floor(Math.random() * AI_PATROL_POINTS.length);
              brain.nextDecisionAt = now + 6500 + Math.random() * 4000;
            } else {
              bot.yaw = Math.atan2(-wx, -wz);
              moveDx = wx / Math.max(0.01, wDist);
              moveDz = wz / Math.max(0.01, wDist);
            }
          }

          const moveLen = Math.hypot(moveDx, moveDz);
          if (moveLen > 0.05) {
            bot.isMoving = true;
            const speed = 5.4;
            const rawX = Math.max(-125, Math.min(125, bot.x + (moveDx / moveLen) * speed * dt));
            const rawZ = Math.max(-125, Math.min(125, bot.z + (moveDz / moveLen) * speed * dt));
            const res = resolveObstacleMovement(bot.x, bot.z, rawX, rawZ, 0.55, ARENA_COLLIDERS);
            if (Math.hypot(res.x - bot.x, res.z - bot.z) < 0.02) {
              // Slide around house wall if stuck
              brain.waypointIdx = (brain.waypointIdx + 1) % AI_PATROL_POINTS.length;
            }
            bot.x = res.x;
            bot.z = res.z;
          } else {
            bot.isMoving = false;
          }
        }

        // Simulate thrown Frag Grenades
        for (let i = room.activeGrenades.length - 1; i >= 0; i--) {
          const g = room.activeGrenades[i];
          g.vy -= 18 * dt;
          g.x += g.vx * dt;
          g.y += g.vy * dt;
          g.z += g.vz * dt;
          if (g.y < 0.15) {
            g.y = 0.15;
            g.vy = -g.vy * 0.42;
            g.vx *= 0.72;
            g.vz *= 0.72;
          }
          if (now >= g.explodeAt) {
            room.activeGrenades.splice(i, 1);
            broadcastToRoom(room.roomCode, {
              type: 'grenade_exploded',
              explosion: { id: g.id, x: g.x, y: g.y, z: g.z },
            });

            // Damage Gloo Walls in blast radius
            for (const w of room.glooWalls) {
              const d = Math.hypot(w.x - g.x, w.z - g.z);
              if (d < 8.5) {
                w.hp = Math.max(0, w.hp - Math.round(220 * (1 - d / 9)));
              }
            }
            room.glooWalls = room.glooWalls.filter((w) => w.hp > 0);

            // Damage Players in blast radius
            const owner = room.players.get(g.ownerUid);
            for (const p of room.players.values()) {
              if (!p.alive) continue;
              const dist = Math.hypot(p.x - g.x, p.z - g.z);
              if (dist < 8.2) {
                const dmg = Math.max(18, Math.round(125 * (1 - dist / 8.8)));
                p.hp = Math.max(0, p.hp - dmg);
                if (p.hp <= 0) {
                  p.alive = false;
                  p.deaths += 1;
                  if (owner && owner.uid !== p.uid) owner.kills += 1;
                  broadcastToRoom(room.roomCode, {
                    type: 'kill_feed',
                    entry: {
                      id: `kill_nade_${now}_${p.uid}`,
                      killerName: owner ? owner.displayName : g.ownerName,
                      victimName: p.displayName,
                      weapon: 'grenade',
                      headshot: false,
                      timestamp: now,
                    },
                  });
                  checkMatchWinner(room);
                }
              }
            }
          }
        }

        // Every ~0.5s: EP -> HP regen + Safe Zone tick damage
        if (Math.floor(now / 50) % 10 === 0) {
          for (const p of room.players.values()) {
            if (!p.alive) continue;
            if (p.ep > 0 && p.hp < p.maxHp) {
              const heal = Math.min(2, p.ep, p.maxHp - p.hp);
              p.ep -= heal;
              p.hp += heal;
            }
            const d = Math.hypot(p.x - room.zone.centerX, p.z - room.zone.centerZ);
            if (d > room.zone.radius) {
              p.hp = Math.max(0, p.hp - Math.round(room.zone.dps * 0.5));
              if (p.hp <= 0) {
                p.alive = false;
                p.deaths += 1;
                broadcastToRoom(room.roomCode, {
                  type: 'kill_feed',
                  entry: {
                    id: `kill_zone_${now}_${p.uid}`,
                    killerName: 'Electric Zone',
                    victimName: p.displayName,
                    weapon: 'zone',
                    headshot: false,
                    timestamp: now,
                  },
                });
                checkMatchWinner(room);
              }
            }
          }
        }
      }

      if (room.players.size > 0) {
        broadcastToRoom(room.roomCode, {
          type: 'room_snapshot',
          snapshot: serializeRoom(room),
        });
      }
    }
  }, 50);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Gorkha Drop server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

export type GameMode = 'duel_1v1' | 'multiplayer_ffa' | 'tournament_match' | 'solo_warmup';

export type WeaponId = 'ak47' | 'mp40' | 'awm' | 'm1887' | 'pan';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  labelNp: string;
  damage: number;
  headshotMultiplier: number;
  fireRateMs: number;
  magSize: number;
  reloadMs: number;
  range: number;
  spread: number;
  adsSpread: number;
  pelletColor: number;
}

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface ArenaPoint {
  x: number;
  z: number;
}

export interface NepalRoutePreset {
  id: string;
  name: string;
  nameNp: string;
  region: string;
  origin: LatLngPoint;
  destination: LatLngPoint;
  waypoints: LatLngPoint[];
  landmarkNames: string[];
  description: string;
  skyTheme: 'sunset' | 'alpine' | 'mist';
}

export interface UserProfile {
  uid: string;
  displayName: string;
  photoUrl: string;
  wins: number;
  kills: number;
  matchesPlayed: number;
  trophies: number;
}

export interface CombatRoomDoc {
  id: string;
  code: string;
  hostUid: string;
  hostName: string;
  mode: 'duel_1v1' | 'multiplayer_ffa' | 'tournament_match';
  routeId: string;
  routeName: string;
  maxPlayers: number;
  playerUids: string[];
  status: 'waiting' | 'active' | 'completed';
  winnerUid?: string;
  winnerName?: string;
  tournamentId?: string;
  matchIndex?: number;
}

export interface TournamentParticipant {
  uid: string;
  displayName: string;
  photoUrl: string;
}

export interface TournamentMatchNode {
  id: string;
  round: number; // 1 = QF or SF, 2 = SF or Final, 3 = Final
  slot: number;
  p1Uid: string;
  p1Name: string;
  p2Uid: string;
  p2Name: string;
  winnerUid: string;
  winnerName: string;
  roomCode: string;
  status: 'pending' | 'ready' | 'active' | 'completed';
}

export interface TournamentDoc {
  id: string;
  title: string;
  hostUid: string;
  hostName: string;
  routeId: string;
  routeName: string;
  maxPlayers: 4 | 8;
  participantUids: string[];
  participants: TournamentParticipant[];
  matches: TournamentMatchNode[];
  status: 'registration' | 'in_progress' | 'completed';
  championUid?: string;
  championName?: string;
}

export interface NetPlayerState {
  uid: string;
  displayName: string;
  photoUrl: string;
  isBot?: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  ep: number;
  armor: number;
  weapon: WeaponId;
  glooWalls: number;
  medkits: number;
  grenades: number;
  kills: number;
  deaths: number;
  roundWins: number;
  alive: boolean;
  isMoving: boolean;
  isCrouching: boolean;
  isProne: boolean;
  isHealing: boolean;
  teamSlot: number;
}

export interface NetGlooWall {
  id: string;
  ownerUid: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
}

export type LootKind =
  | 'medkit'
  | 'gloo'
  | 'armor'
  | 'ak47'
  | 'mp40'
  | 'awm'
  | 'm1887'
  | 'ammo'
  | 'grenade'
  | 'mushroom';

export interface NetLootItem {
  id: string;
  kind: LootKind;
  x: number;
  z: number;
  active: boolean;
}

export interface NetZoneState {
  centerX: number;
  centerZ: number;
  radius: number;
  targetRadius: number;
  phase: number;
  dps: number;
}

export interface RoomSnapshot {
  roomCode: string;
  mode: GameMode;
  routeId: string;
  status: 'waiting' | 'active' | 'completed';
  players: NetPlayerState[];
  glooWalls: NetGlooWall[];
  lootItems: NetLootItem[];
  zone: NetZoneState;
  winnerUid: string | null;
  winnerName: string | null;
  currentRound: number;
  roundsToWin: number;
  roundStatus: 'fighting' | 'round_break';
  roundWinnerUid: string | null;
  roundWinnerName: string | null;
  countdownSec: number;
  elapsedSec: number;
}

export interface ShotVisualEvent {
  shooterUid: string;
  weapon: WeaponId;
  origin: [number, number, number];
  end: [number, number, number];
  hitUid: string | null;
  headshot: boolean;
  damage: number;
}

export interface GrenadeThrownEvent {
  id: string;
  shooterUid: string;
  origin: [number, number, number];
  velocity: [number, number, number];
  explodeAt: number;
}

export interface GrenadeExplodedEvent {
  id: string;
  x: number;
  y: number;
  z: number;
}

export interface KillFeedEntry {
  id: string;
  killerName: string;
  victimName: string;
  weapon: WeaponId | 'zone' | 'grenade';
  headshot: boolean;
  timestamp: number;
}

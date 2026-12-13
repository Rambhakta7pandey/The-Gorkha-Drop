import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Crosshair,
  Flame,
  Heart,
  Lock,
  LogOut,
  MoveVertical,
  RotateCcw,
  RotateCw,
  Save,
  Shield,
  SlidersHorizontal,
  Unlock,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import type {
  ArenaPoint,
  GameMode,
  GrenadeExplodedEvent,
  GrenadeThrownEvent,
  KillFeedEntry,
  NepalRoutePreset,
  NetPlayerState,
  RoomSnapshot,
  ShotVisualEvent,
  UserProfile,
  WeaponId,
} from '../types/game';
import {
  ARENA_COLLIDERS,
  HOUSE_SPECS,
  OUTDOOR_COVERS,
  createArenaLoot,
  pickRandomAiProfiles,
  rayHitsArenaColliders,
  resolveObstacleMovement,
} from '../data/arenaStructures';
import { WEAPONS } from '../data/nepalRoutes';
import { combatAudio } from '../lib/audio';
import {
  cloneDefaultHudLayout,
  DEFAULT_HUD_LAYOUT,
  HUD_CONTROL_LABELS,
  loadHudLayout,
  saveHudLayout,
  type HudControlId,
  type HudLayoutMap,
} from '../lib/hudLayout';
import {
  buildHimalayanPerimeterAndFoliage,
  buildNepalRouteRoad,
  createEnterableHouse,
  createGlooGhostMesh,
  createGlooTexture,
  createGlooWallMesh,
  createLootItemMesh,
  createOperatorMesh,
  createOutdoorCoverMesh,
  createTerrainTexture,
  styleWeaponMesh,
  type OperatorRig,
} from '../lib/arenaBuilder';

interface BattleArena3DProps {
  roomCode: string;
  mode: GameMode;
  route: NepalRoutePreset;
  arenaPoints: ArenaPoint[];
  profile: UserProfile;
  roundsToWin?: number;
  withAiBots?: boolean;
  restartTrigger?: number;
  onRematchStarted?: () => void;
  onMatchFinish: (result: {
    winnerUid: string;
    winnerName: string;
    myKills: number;
    didWin: boolean;
    myRounds: number;
    oppRounds: number;
    roundsToWin: number;
  }) => void;
  onExitArena: () => void;
}

interface TracerBeam {
  mesh: THREE.Mesh;
  life: number;
}

interface ImpactParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

interface ActiveClientGrenade {
  id: string;
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  explodeAt: number;
  isLocalWarmup?: boolean;
}

interface FloatingDamagePopup {
  id: string;
  xPct: number;
  yPct: number;
  damage: number;
  headshot: boolean;
  createdAt: number;
}

interface LocalBot {
  uid: string;
  displayName: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  armor: number;
  alive: boolean;
  isMoving: boolean;
  weapon: WeaponId;
  nextShotAt: number;
  strafePhase: number;
  waypointIdx: number;
  nextDecisionAt: number;
  kills: number;
}

const _vec3 = new THREE.Vector3();
const _vec3b = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _rayOrig = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export const BattleArena3D: React.FC<BattleArena3DProps> = ({
  roomCode,
  mode,
  route,
  arenaPoints,
  profile,
  roundsToWin = 4,
  withAiBots = true,
  restartTrigger = 0,
  onRematchStarted,
  onMatchFinish,
  onExitArena,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);

  const [hudState, setHudState] = useState<{
    hp: number;
    maxHp: number;
    ep: number;
    armor: number;
    weapon: WeaponId;
    ammo: number;
    maxAmmo: number;
    reserveAmmo: number;
    reloading: boolean;
    glooWalls: number;
    glooPreview: boolean;
    medkits: number;
    healingProgress: number;
    grenades: number;
    kills: number;
    aliveCount: number;
    totalPlayers: number;
    zoneRadius: number;
    zonePhase: number;
    outsideZone: boolean;
    roomStatus: 'waiting' | 'active' | 'completed';
    winnerName: string | null;
    currentRound: number;
    roundsToWin: number;
    myRounds: number;
    oppRounds: number;
    roundStatus: 'fighting' | 'round_break';
    roundWinnerName: string | null;
    pointerLocked: boolean;
    ads: boolean;
    stance: 'stand' | 'crouch' | 'prone';
    autoSprint: boolean;
    targetLocked: boolean;
    hitmarker: 'none' | 'body' | 'head';
    damageFlash: number;
    muted: boolean;
  }>({
    hp: 200,
    maxHp: 200,
    ep: 50,
    armor: 50,
    weapon: 'ak47',
    ammo: 30,
    maxAmmo: 30,
    reserveAmmo: 90,
    reloading: false,
    glooWalls: 4,
    glooPreview: false,
    medkits: 2,
    healingProgress: 0,
    grenades: 2,
    kills: 0,
    aliveCount: 1,
    totalPlayers: 1,
    zoneRadius: 118,
    zonePhase: 1,
    outsideZone: false,
    roomStatus: mode === 'solo_warmup' ? 'active' : 'waiting',
    winnerName: null,
    currentRound: 1,
    roundsToWin,
    myRounds: 0,
    oppRounds: 0,
    roundStatus: 'fighting',
    roundWinnerName: null,
    pointerLocked: false,
    ads: false,
    stance: 'stand',
    autoSprint: false,
    targetLocked: false,
    hitmarker: 'none',
    damageFlash: 0,
    muted: combatAudio.muted,
  });

  const [killFeed, setKillFeed] = useState<KillFeedEntry[]>([]);
  const [dmgPopups, setDmgPopups] = useState<FloatingDamagePopup[]>([]);
  const [streakBanner, setStreakBanner] = useState<{ text: string; sub: string } | null>(null);
  const [wsConnected, setWsConnected] = useState(mode === 'solo_warmup');
  const [showPauseModal, setShowPauseModal] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Free Fire Custom HUD Editor State (per-user persistent button placement, size & opacity)
  const [hudLayout, setHudLayout] = useState<HudLayoutMap>(() => loadHudLayout(profile.uid));
  const [editingHud, setEditingHud] = useState(false);
  const [draftLayout, setDraftLayout] = useState<HudLayoutMap>(() => loadHudLayout(profile.uid));
  const [selectedHudId, setSelectedHudId] = useState<HudControlId>('mainFire');
  const [hudToolbarBottom, setHudToolbarBottom] = useState(false);
  const editingHudRef = useRef(false);
  useEffect(() => {
    editingHudRef.current = editingHud;
    if (editingHud && document.pointerLockElement) {
      document.exitPointerLock();
    }
  }, [editingHud]);

  // Virtual Joystick visual knob state
  const [joyKnob, setJoyKnob] = useState<{ x: number; y: number; active: boolean; sprintLock: boolean }>({
    x: 0,
    y: 0,
    active: false,
    sprintLock: false,
  });

  const onMatchFinishRef = useRef(onMatchFinish);
  useEffect(() => {
    onMatchFinishRef.current = onMatchFinish;
  }, [onMatchFinish]);

  const onRematchStartedRef = useRef(onRematchStarted);
  useEffect(() => {
    onRematchStartedRef.current = onRematchStarted;
  }, [onRematchStarted]);

  const actionsRef = useRef<{
    switchWeapon: (w: WeaponId) => void;
    deployGloo: () => void;
    setGlooPreview: (active: boolean) => void;
    useMedkit: () => void;
    throwGrenade: () => void;
    reload: () => void;
    toggleAds: () => void;
    toggleCrouch: () => void;
    toggleProne: () => void;
    toggleAutoSprint: () => void;
    jump: () => void;
    setVirtualFire: (firing: boolean) => void;
    dragAimDelta: (dx: number, dy: number) => void;
    setJoystickVector: (nx: number, ny: number, sprintLock: boolean) => void;
    togglePointerLock: () => void;
    startMatchNow: () => void;
    restartMatch: () => void;
    toggleMute: () => void;
  } | null>(null);

  useEffect(() => {
    if (restartTrigger > 0) {
      actionsRef.current?.restartMatch();
    }
  }, [restartTrigger]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();

    // --- Renderer Setup ---
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.domElement.style.touchAction = 'none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // --- Scene, Sky & Mandatory RoomEnvironment ---
    const scene = new THREE.Scene();
    const skyColors =
      route.skyTheme === 'alpine'
        ? { bg: 0x38597a, fog: 0x4b6e8f, sun: 0xfff3d6 }
        : route.skyTheme === 'mist'
          ? { bg: 0x344454, fog: 0x455869, sun: 0xffdeb0 }
          : { bg: 0x2f2836, fog: 0x463a45, sun: 0xffc88a };

    scene.background = new THREE.Color(skyColors.bg);
    scene.fog = new THREE.FogExp2(skyColors.fog, 0.0052);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      62,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.15,
      450
    );

    // --- Balanced 3-Point Outdoor Lighting Rig ---
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x3d3326, 0.72);
    hemi.position.set(0, 60, 0);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(skyColors.sun, 1.85);
    sun.position.set(65, 88, 45);
    sun.castShadow = !isSoftwareGl;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 260;
    const d = 115;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);

    const rim = new THREE.DirectionalLight(0x60a5fa, 0.45);
    rim.position.set(-70, 35, -60);
    scene.add(rim);

    // --- Ground Terrain ---
    const groundMat = new THREE.MeshStandardMaterial({
      map: createTerrainTexture(),
      roughness: 0.94,
      metalness: 0.02,
    });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(240, 64), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // --- Nepal Route Highway Ribbon & Checkpoints ---
    scene.add(buildNepalRouteRoad(arenaPoints));
    buildHimalayanPerimeterAndFoliage(scene, arenaPoints);

    // --- Enterable Houses, Interior Hiding Covers & Outdoor Architectural Cover ---
    for (const hSpec of HOUSE_SPECS) {
      scene.add(createEnterableHouse(hSpec));
    }
    for (const cov of OUTDOOR_COVERS) {
      scene.add(createOutdoorCoverMesh(cov));
    }

    // --- Safe Zone Ring Cylinder ---
    const zoneMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const zoneRing = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 38, 48, 1, true), zoneMat);
    zoneRing.position.y = 19;
    scene.add(zoneRing);

    // --- Dynamic Collections (Operators, Curved Gloo Walls, Hologram Ghost, Grenades, Loot, Tracers) ---
    const localRig = createOperatorMesh(0xf59e0b);
    scene.add(localRig.group);

    const glooGhost = createGlooGhostMesh();
    glooGhost.visible = false;
    scene.add(glooGhost);

    const remoteRigs = new Map<string, { rig: OperatorRig; targetPos: THREE.Vector3; targetYaw: number }>();
    const glooMeshes = new Map<string, THREE.Group>();
    const glooMat = new THREE.MeshStandardMaterial({
      map: createGlooTexture(),
      emissive: 0x06b6d4,
      emissiveIntensity: 0.35,
      roughness: 0.25,
      metalness: 0.4,
      transparent: true,
      opacity: 0.9,
    });

    const lootMeshes = new Map<string, THREE.Group>();
    const soloLootRespawn = new Map<string, number>();
    const tracers: TracerBeam[] = [];
    const particles: ImpactParticle[] = [];
    const activeGrenades: ActiveClientGrenade[] = [];

    // --- Local Player Simulation State ---
    const localState = {
      x: -72,
      y: 0,
      z: 22,
      vy: 0,
      yaw: -Math.PI / 2,
      pitch: 0.04,
      hp: 200,
      maxHp: 200,
      ep: 50,
      armor: 50,
      weapon: 'ak47' as WeaponId,
      ammoMap: { ak47: 30, mp40: 36, awm: 5, m1887: 2, pan: 1 } as Record<WeaponId, number>,
      reserveMap: { ak47: 90, mp40: 108, awm: 15, m1887: 12, pan: 0 } as Record<WeaponId, number>,
      reloadingUntil: 0,
      healingStartAt: 0,
      healingUntil: 0,
      glooWalls: 4,
      glooPreviewActive: false,
      medkits: 2,
      grenades: 2,
      kills: 0,
      alive: true,
      ads: false,
      stance: 'stand' as 'stand' | 'crouch' | 'prone',
      autoSprint: false,
      targetLocked: false,
      lastShotAt: 0,
      lastEpTick: 0,
      shakeIntensity: 0,
      hitstopUntil: 0,
      hitmarkerUntil: 0,
      hitmarkerType: 'none' as 'none' | 'body' | 'head',
      damageFlash: 0,
      walkCycle: 0,
      swingUntil: 0,
      roomStatus: (mode === 'solo_warmup' ? 'active' : 'waiting') as 'waiting' | 'active' | 'completed',
      winnerUid: null as string | null,
      winnerName: null as string | null,
      currentRound: 1,
      roundsToWin,
      myRoundWins: 0,
      oppRoundWins: 0,
      roundStatus: 'fighting' as 'fighting' | 'round_break',
      roundWinnerName: null as string | null,
      roundBreakUntil: 0,
      matchReported: false,
    };

    const SOLO_BOT_SPAWNS = [
      { x: 72, z: -22, yaw: Math.PI / 2 },
      { x: 32, z: 6.5, yaw: Math.PI },
      { x: -12, z: 36, yaw: -Math.PI / 2 },
      { x: 12, z: -36, yaw: Math.PI / 2 },
      { x: 55, z: 48, yaw: Math.PI * 0.25 },
    ];
    const SOLO_PATROL_PTS = [
      ...HOUSE_SPECS.map((h) => ({ x: h.x + 1.4, z: h.z + 1.4 })),
      { x: 0, z: 0 },
      { x: -24, z: 12 },
      { x: 24, z: -12 },
      { x: -42, z: -10 },
      { x: 42, z: 10 },
    ];

    // --- Random AI Opponents in Solo Practice Game ---
    const localBots: LocalBot[] =
      mode === 'solo_warmup'
        ? pickRandomAiProfiles(5).map((bp, idx) => {
            const sp = SOLO_BOT_SPAWNS[idx % SOLO_BOT_SPAWNS.length];
            return {
              uid: bp.uid,
              displayName: bp.displayName,
              x: sp.x,
              y: 0,
              z: sp.z,
              yaw: sp.yaw,
              hp: 175,
              maxHp: 175,
              armor: 35,
              alive: true,
              isMoving: false,
              weapon: bp.weapon,
              nextShotAt: performance.now() + 1400 + idx * 250,
              strafePhase: idx * 1.3,
              waypointIdx: idx % SOLO_PATROL_PTS.length,
              nextDecisionAt: performance.now() + 2500 + idx * 600,
              kills: 0,
            };
          })
        : [];

    let latestSnapshot: RoomSnapshot = {
      roomCode,
      mode,
      routeId: route.id,
      status: mode === 'solo_warmup' ? 'active' : 'waiting',
      players: [],
      glooWalls: [],
      lootItems: mode === 'solo_warmup' ? createArenaLoot() : [],
      zone: { centerX: 0, centerZ: 0, radius: 120, targetRadius: 20, phase: 1, dps: 4 },
      winnerUid: null,
      winnerName: null,
      currentRound: 1,
      roundsToWin,
      roundStatus: 'fighting',
      roundWinnerUid: null,
      roundWinnerName: null,
      countdownSec: 0,
      elapsedSec: 0,
    };

    // --- Input State (Keyboard + Pointer + Free Fire Virtual Controls) ---
    const heldKeys: Record<string, boolean> = {};
    let mouseDownLeft = false;
    let virtualFiring = false;
    let joyVec = { x: 0, y: 0, sprintLock: false };
    let isPointerLocked = false;
    let lookPointerId: number | null = null;
    let lastPointerX = 0;
    let lastPointerY = 0;

    function pushFloatingDamage(wx: number, wy: number, wz: number, damage: number, headshot: boolean) {
      if (damage <= 0) return;
      _projVec.set(wx, wy + (headshot ? 1.85 : 1.25), wz);
      _projVec.project(camera);
      if (_projVec.z > 1) return;
      const xPct = (_projVec.x * 0.5 + 0.5) * 100;
      const yPct = (-_projVec.y * 0.5 + 0.5) * 100;
      const popup: FloatingDamagePopup = {
        id: `dmg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        xPct: THREE.MathUtils.clamp(xPct, 12, 88),
        yPct: THREE.MathUtils.clamp(yPct, 15, 82),
        damage,
        headshot,
        createdAt: performance.now(),
      };
      setDmgPopups((prev) => [...prev.slice(-6), popup]);
    }

    function showStreakToast(text: string, sub: string) {
      setStreakBanner({ text, sub });
      window.setTimeout(() => {
        setStreakBanner((cur) => (cur?.text === text ? null : cur));
      }, 2200);
    }

    function spawnExplosionFx(x: number, y: number, z: number) {
      combatAudio.playExplosion();
      localState.shakeIntensity = Math.max(localState.shakeIntensity, 0.38);

      const shockGeo = new THREE.SphereGeometry(1.1, 14, 12);
      const shockMat = new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.78,
      });
      const shockMesh = new THREE.Mesh(shockGeo, shockMat);
      shockMesh.position.set(x, y + 0.4, z);
      scene.add(shockMesh);
      tracers.push({ mesh: shockMesh, life: 0.24 });

      for (let i = 0; i < 22; i++) {
        const pm = new THREE.Mesh(
          new THREE.BoxGeometry(0.24, 0.24, 0.24),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xf59e0b : 0xef4444 })
        );
        pm.position.set(x, y + 0.4, z);
        scene.add(pm);
        particles.push({
          mesh: pm,
          vx: (Math.random() - 0.5) * 18,
          vy: 3 + Math.random() * 11,
          vz: (Math.random() - 0.5) * 18,
          life: 0.42 + Math.random() * 0.28,
        });
      }
    }

    function spawnClientGrenadeMesh(g: GrenadeThrownEvent, isLocalWarmup = false) {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 12, 10),
        new THREE.MeshStandardMaterial({
          color: 0x166534,
          emissive: 0xef4444,
          emissiveIntensity: 0.85,
          roughness: 0.4,
        })
      );
      mesh.position.set(...g.origin);
      scene.add(mesh);
      activeGrenades.push({
        id: g.id,
        mesh,
        x: g.origin[0],
        y: g.origin[1],
        z: g.origin[2],
        vx: g.velocity[0],
        vy: g.velocity[1],
        vz: g.velocity[2],
        explodeAt: g.explodeAt,
        isLocalWarmup,
      });
    }

    function clearActiveGrenades() {
      for (const g of activeGrenades) {
        scene.remove(g.mesh);
        g.mesh.geometry.dispose();
      }
      activeGrenades.length = 0;
    }

    function resetSoloRound(fullSeriesReset: boolean) {
      if (fullSeriesReset) {
        localState.currentRound = 1;
        localState.myRoundWins = 0;
        localState.oppRoundWins = 0;
        localState.kills = 0;
        localState.matchReported = false;
        localState.winnerUid = null;
        localState.winnerName = null;
        setKillFeed([]);
      } else {
        localState.currentRound += 1;
      }

      const flipSide = localState.currentRound % 2 === 0;
      localState.x = flipSide ? 72 : -72;
      localState.y = 0;
      localState.z = flipSide ? -22 : 22;
      localState.vy = 0;
      localState.yaw = flipSide ? Math.PI / 2 : -Math.PI / 2;
      localState.pitch = 0.04;
      localState.hp = 200;
      localState.maxHp = 200;
      localState.ep = 50;
      localState.armor = 50;
      localState.glooWalls = 4;
      localState.glooPreviewActive = false;
      localState.medkits = 2;
      localState.grenades = 2;
      localState.alive = true;
      localState.ads = false;
      localState.stance = 'stand';
      localState.autoSprint = false;
      localState.reloadingUntil = 0;
      localState.healingUntil = 0;
      localState.ammoMap = { ak47: 30, mp40: 36, awm: 5, m1887: 2, pan: 1 };
      localState.reserveMap = { ak47: 90, mp40: 108, awm: 15, m1887: 12, pan: 0 };
      localState.roomStatus = 'active';
      localState.roundStatus = 'fighting';
      localState.roundWinnerName = null;
      localState.roundBreakUntil = 0;

      clearActiveGrenades();
      soloLootRespawn.clear();
      latestSnapshot.glooWalls = [];
      latestSnapshot.zone.radius = 120;
      latestSnapshot.lootItems = createArenaLoot();

      const freshProfiles = pickRandomAiProfiles(localBots.length);
      localBots.forEach((bot, idx) => {
        const sp = SOLO_BOT_SPAWNS[(idx + localState.currentRound) % SOLO_BOT_SPAWNS.length];
        if (fullSeriesReset && freshProfiles[idx]) {
          bot.displayName = freshProfiles[idx].displayName;
          bot.weapon = freshProfiles[idx].weapon;
        }
        bot.x = flipSide ? -sp.x : sp.x;
        bot.y = 0;
        bot.z = flipSide ? -sp.z : sp.z;
        bot.yaw = flipSide ? sp.yaw + Math.PI : sp.yaw;
        bot.hp = bot.maxHp;
        bot.armor = 35;
        bot.alive = true;
        bot.isMoving = false;
        bot.nextShotAt = performance.now() + 1200 + idx * 250;
        bot.waypointIdx = (idx + localState.currentRound) % SOLO_PATROL_PTS.length;
      });
    }

    function finishSoloRound(playerWonRound: boolean, roundWinnerLabel: string) {
      if (localState.roomStatus !== 'active' || localState.roundStatus !== 'fighting') return;
      if (playerWonRound) {
        localState.myRoundWins += 1;
      } else {
        localState.oppRoundWins += 1;
      }
      localState.roundWinnerName = roundWinnerLabel;

      if (
        localState.myRoundWins >= localState.roundsToWin ||
        localState.oppRoundWins >= localState.roundsToWin
      ) {
        const didWin = localState.myRoundWins >= localState.roundsToWin;
        localState.roomStatus = 'completed';
        localState.winnerUid = didWin ? profile.uid : 'bots';
        localState.winnerName = didWin ? profile.displayName : roundWinnerLabel;
        localState.matchReported = true;
        if (didWin) {
          combatAudio.playVictory();
          showStreakToast('BOOYAH!', `Won ${localState.myRoundWins}–${localState.oppRoundWins} Series!`);
        }
        if (document.pointerLockElement) document.exitPointerLock();
        onMatchFinishRef.current({
          winnerUid: localState.winnerUid,
          winnerName: localState.winnerName,
          myKills: localState.kills,
          didWin,
          myRounds: localState.myRoundWins,
          oppRounds: localState.oppRoundWins,
          roundsToWin: localState.roundsToWin,
        });
      } else {
        localState.roundStatus = 'round_break';
        localState.roundBreakUntil = performance.now() + 2600;
        showStreakToast(
          playerWonRound ? `ROUND ${localState.currentRound} WON!` : `ROUND ${localState.currentRound} LOST`,
          `Score ${localState.myRoundWins} - ${localState.oppRoundWins} · Next round in 3s`
        );
      }
    }

    // --- WebSocket Connection (Real Multiplayer) ---
    let ws: WebSocket | null = null;
    if (mode !== 'solo_warmup') {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);

      ws.onopen = () => {
        setWsConnected(true);
        ws?.send(
          JSON.stringify({
            type: 'join_room',
            roomCode,
            mode,
            routeId: route.id,
            roundsToWin,
            withAiBots,
            uid: profile.uid,
            displayName: profile.displayName,
            photoUrl: profile.photoUrl,
          })
        );
      };

      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        const t = String(msg.type || '');
        if (
          t === 'room_joined' ||
          t === 'room_snapshot' ||
          t === 'round_started' ||
          t === 'match_restarted'
        ) {
          const snap = msg.snapshot as RoomSnapshot;
          if (!snap) return;
          latestSnapshot = snap;
          localState.roomStatus = snap.status;
          localState.winnerUid = snap.winnerUid;
          localState.winnerName = snap.winnerName;
          localState.currentRound = snap.currentRound || 1;
          localState.roundsToWin = snap.roundsToWin || roundsToWin;
          localState.roundStatus = snap.roundStatus || 'fighting';
          localState.roundWinnerName = snap.roundWinnerName || null;

          if (t === 'round_started' || t === 'match_restarted') {
            clearActiveGrenades();
            localState.ammoMap = { ak47: 30, mp40: 36, awm: 5, m1887: 2, pan: 1 };
            localState.reserveMap = { ak47: 90, mp40: 108, awm: 15, m1887: 12, pan: 0 };
            localState.reloadingUntil = 0;
            localState.healingUntil = 0;
            localState.ads = false;
            localState.glooPreviewActive = false;
            localState.stance = 'stand';
          }
          if (t === 'match_restarted') {
            localState.matchReported = false;
            setKillFeed([]);
            showStreakToast('REMATCH STARTED!', `First to ${localState.roundsToWin} Rounds`);
            onRematchStartedRef.current?.();
          }

          const me = snap.players.find((p) => p.uid === profile.uid);
          const others = snap.players.filter((p) => p.uid !== profile.uid);
          localState.myRoundWins = me?.roundWins ?? 0;
          localState.oppRoundWins = others.reduce((m, o) => Math.max(m, o.roundWins ?? 0), 0);

          if (me) {
            if (me.hp < localState.hp) {
              localState.damageFlash = 0.85;
              localState.shakeIntensity = Math.max(localState.shakeIntensity, 0.22);
            }
            if (
              t === 'room_joined' ||
              t === 'round_started' ||
              t === 'match_restarted' ||
              (snap.status === 'active' && snap.elapsedSec < 2)
            ) {
              localState.x = me.x;
              localState.z = me.z;
              localState.yaw = me.yaw;
            }
            localState.hp = me.hp;
            localState.maxHp = me.maxHp;
            localState.ep = me.ep ?? localState.ep;
            localState.armor = me.armor;
            localState.glooWalls = me.glooWalls;
            localState.medkits = me.medkits;
            localState.grenades = me.grenades ?? localState.grenades;
            if (me.kills > localState.kills) {
              const k = me.kills;
              showStreakToast(
                k === 1 ? 'FIRST BLOOD' : k === 2 ? 'DOUBLE KILL' : `${k}x RAMPAGE!`,
                'Nepal Route Elimination'
              );
            }
            localState.kills = me.kills;
            localState.alive = me.alive;
          }
        } else if (t === 'round_over') {
          const rNum = Number(msg.round) || localState.currentRound;
          const rWinName = String(msg.winnerName || 'Operator');
          const rWinUid = String(msg.winnerUid || '');
          localState.roundStatus = 'round_break';
          localState.roundWinnerName = rWinName;
          localState.ads = false;
          localState.glooPreviewActive = false;
          if (rWinUid === profile.uid) {
            combatAudio.playVictory();
          }
          showStreakToast(
            `ROUND ${rNum} — ${rWinUid === profile.uid ? 'WON!' : rWinName}`,
            'Next round starting...'
          );
        } else if (t === 'shot_event') {
          const shot = msg.shot as ShotVisualEvent;
          if (shot) {
            spawnShotTracer(shot);
            if (shot.shooterUid !== profile.uid) {
              combatAudio.playShot(shot.weapon);
            } else if (shot.hitUid) {
              combatAudio.playHitConfirm(shot.headshot);
              localState.hitmarkerUntil = performance.now() + 240;
              localState.hitmarkerType = shot.headshot ? 'head' : 'body';
              pushFloatingDamage(shot.end[0], shot.end[1], shot.end[2], shot.damage, shot.headshot);
              if (shot.headshot) {
                localState.hitstopUntil = performance.now() + 45;
              }
            }
          }
        } else if (t === 'grenade_thrown') {
          const g = msg.grenade as GrenadeThrownEvent;
          if (g) {
            combatAudio.playGrenadeThrow();
            spawnClientGrenadeMesh(g, false);
          }
        } else if (t === 'grenade_exploded') {
          const ex = msg.explosion as GrenadeExplodedEvent;
          if (ex) {
            const idx = activeGrenades.findIndex((item) => item.id === ex.id);
            if (idx !== -1) {
              scene.remove(activeGrenades[idx].mesh);
              activeGrenades[idx].mesh.geometry.dispose();
              activeGrenades.splice(idx, 1);
            }
            spawnExplosionFx(ex.x, ex.y, ex.z);
          }
        } else if (t === 'kill_feed') {
          const entry = msg.entry as KillFeedEntry;
          if (entry) {
            setKillFeed((prev) => [entry, ...prev].slice(0, 5));
          }
        } else if (t === 'match_over') {
          const wUid = String(msg.winnerUid || '');
          const wName = String(msg.winnerName || 'Winner');
          const allP = Array.isArray(msg.players) ? (msg.players as NetPlayerState[]) : [];
          const meP = allP.find((p) => p.uid === profile.uid);
          const oppP = allP.filter((p) => p.uid !== profile.uid);
          const myR = meP?.roundWins ?? localState.myRoundWins;
          const oppR = oppP.reduce((m, o) => Math.max(m, o.roundWins ?? 0), localState.oppRoundWins);
          const reqRounds = Number(msg.roundsToWin) || localState.roundsToWin;

          localState.roomStatus = 'completed';
          localState.winnerUid = wUid;
          localState.winnerName = wName;
          localState.myRoundWins = myR;
          localState.oppRoundWins = oppR;
          if (wUid === profile.uid) {
            combatAudio.playVictory();
            showStreakToast('BOOYAH!', 'Victory on the Nepal Route');
          }
          if (!localState.matchReported) {
            localState.matchReported = true;
            if (document.pointerLockElement) document.exitPointerLock();
            onMatchFinishRef.current({
              winnerUid: wUid,
              winnerName: wName,
              myKills: localState.kills,
              didWin: wUid === profile.uid,
              myRounds: myR,
              oppRounds: oppR,
              roundsToWin: reqRounds,
            });
          }
        }
      };

      ws.onclose = () => setWsConnected(false);
    }

    function spawnShotTracer(shot: ShotVisualEvent) {
      if (shot.weapon === 'pan') return;
      const start = new THREE.Vector3(...shot.origin);
      const end = new THREE.Vector3(...shot.end);
      const dist = Math.max(0.5, start.distanceTo(end));
      const spec = WEAPONS[shot.weapon] || WEAPONS.ak47;

      const geo = new THREE.CylinderGeometry(0.035, 0.035, dist, 5);
      geo.rotateX(Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: spec.pelletColor,
        transparent: true,
        opacity: 0.92,
      });
      const beam = new THREE.Mesh(geo, mat);
      beam.position.lerpVectors(start, end, 0.5);
      beam.lookAt(end);
      scene.add(beam);
      tracers.push({ mesh: beam, life: 0.11 });

      const pCount = shot.hitUid ? 8 : 4;
      for (let i = 0; i < pCount; i++) {
        const pGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
        const pMat = new THREE.MeshBasicMaterial({
          color: shot.hitUid ? (shot.headshot ? 0xf59e0b : 0xef4444) : 0x94a3b8,
        });
        const pm = new THREE.Mesh(pGeo, pMat);
        pm.position.copy(end);
        scene.add(pm);
        particles.push({
          mesh: pm,
          vx: (Math.random() - 0.5) * 7,
          vy: 1.5 + Math.random() * 4.5,
          vz: (Math.random() - 0.5) * 7,
          life: 0.28 + Math.random() * 0.18,
        });
      }
    }

    function switchWeapon(w: WeaponId) {
      if (localState.weapon === w) return;
      localState.weapon = w;
      localState.reloadingUntil = 0;
      if (w === 'pan') localState.ads = false;
      styleWeaponMesh(localRig, w);
    }

    function triggerReload() {
      if (localState.weapon === 'pan') return;
      const spec = WEAPONS[localState.weapon];
      if (localState.ammoMap[localState.weapon] >= spec.magSize) return;
      if (localState.reserveMap[localState.weapon] <= 0) {
        showStreakToast('NO AMMO LEFT!', 'Loot Ammo Boxes inside houses or switch weapon');
        return;
      }
      if (localState.reloadingUntil > performance.now()) return;
      localState.reloadingUntil = performance.now() + spec.reloadMs;
      combatAudio.playReload();
    }

    function getGlooPlacementCoords() {
      // Free Fire Sit-Up Gloo places tighter (2.6m) for rapid close-combat shield
      const dist = localState.stance === 'crouch' ? 2.6 : 3.5;
      return {
        x: localState.x - Math.sin(localState.yaw) * dist,
        z: localState.z - Math.cos(localState.yaw) * dist,
        yaw: localState.yaw,
      };
    }

    function triggerDeployGloo() {
      if (!localState.alive || localState.roomStatus !== 'active') return;
      if (localState.glooWalls <= 0) return;
      localState.glooPreviewActive = false;
      const { x, z, yaw } = getGlooPlacementCoords();
      combatAudio.playGlooDeploy();
      if (mode === 'solo_warmup') {
        localState.glooWalls -= 1;
        latestSnapshot.glooWalls.push({
          id: `gloo_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          ownerUid: profile.uid,
          x,
          y: 0,
          z,
          yaw,
          hp: 300,
          maxHp: 300,
        });
      } else {
        ws?.send(JSON.stringify({ type: 'deploy_gloo', x, z, yaw }));
      }
    }

    function triggerThrowGrenade() {
      if (!localState.alive || localState.roomStatus !== 'active') return;
      if (localState.grenades <= 0) return;
      camera.getWorldDirection(_rayDir);
      combatAudio.playGrenadeThrow();

      if (mode === 'solo_warmup') {
        localState.grenades -= 1;
        const speed = 22;
        const g: GrenadeThrownEvent = {
          id: `nade_${Date.now()}`,
          shooterUid: profile.uid,
          origin: [
            localState.x - Math.sin(localState.yaw) * 0.6,
            localState.y + 1.5,
            localState.z - Math.cos(localState.yaw) * 0.6,
          ],
          velocity: [_rayDir.x * speed, _rayDir.y * speed + 4.8, _rayDir.z * speed],
          explodeAt: Date.now() + 2000,
        };
        spawnClientGrenadeMesh(g, true);
      } else {
        ws?.send(
          JSON.stringify({
            type: 'throw_grenade',
            dx: _rayDir.x,
            dy: _rayDir.y,
            dz: _rayDir.z,
          })
        );
      }
    }

    function triggerMedkit() {
      if (!localState.alive || localState.roomStatus !== 'active') return;
      if (localState.medkits <= 0 || localState.hp >= localState.maxHp) return;
      const now = performance.now();
      if (now < localState.healingUntil) return;
      localState.healingStartAt = now;
      localState.healingUntil = now + 1400;
      combatAudio.playHeal();
    }

    function toggleCrouch() {
      localState.stance = localState.stance === 'crouch' ? 'stand' : 'crouch';
      if (localState.stance !== 'stand') localState.autoSprint = false;
    }

    function toggleProne() {
      localState.stance = localState.stance === 'prone' ? 'stand' : 'prone';
      if (localState.stance !== 'stand') localState.autoSprint = false;
    }

    function triggerJump() {
      if (localState.y <= 0.01 && localState.alive) {
        if (localState.stance !== 'stand') {
          localState.stance = 'stand';
        }
        localState.vy = 7.6;
      }
    }

    actionsRef.current = {
      switchWeapon,
      deployGloo: triggerDeployGloo,
      setGlooPreview: (active: boolean) => {
        if (localState.glooWalls > 0 && localState.alive) {
          localState.glooPreviewActive = active;
        }
      },
      useMedkit: triggerMedkit,
      throwGrenade: triggerThrowGrenade,
      reload: triggerReload,
      toggleAds: () => {
        if (localState.weapon !== 'pan') localState.ads = !localState.ads;
      },
      toggleCrouch,
      toggleProne,
      toggleAutoSprint: () => {
        localState.autoSprint = !localState.autoSprint;
        if (localState.autoSprint) {
          localState.stance = 'stand';
          localState.ads = false;
        }
      },
      jump: triggerJump,
      setVirtualFire: (firing: boolean) => {
        virtualFiring = firing;
      },
      dragAimDelta: (dx: number, dy: number) => {
        const sens = localState.ads ? 0.0022 : 0.0044;
        localState.yaw -= dx * sens;
        localState.pitch = THREE.MathUtils.clamp(localState.pitch - dy * sens, -0.58, 0.7);
      },
      setJoystickVector: (nx: number, ny: number, sprintLock: boolean) => {
        joyVec = { x: nx, y: ny, sprintLock };
        if (sprintLock) {
          localState.stance = 'stand';
          localState.ads = false;
        }
      },
      togglePointerLock: () => {
        if (document.pointerLockElement === renderer.domElement) {
          document.exitPointerLock();
        } else {
          renderer.domElement.requestPointerLock?.();
        }
      },
      startMatchNow: () => ws?.send(JSON.stringify({ type: 'start_match' })),
      restartMatch: () => {
        if (mode === 'solo_warmup') {
          resetSoloRound(true);
          showStreakToast('MATCH RESTARTED!', `First to ${localState.roundsToWin} Rounds`);
        } else {
          localState.matchReported = false;
          ws?.send(JSON.stringify({ type: 'restart_match' }));
        }
      },
      toggleMute: () => {
        combatAudio.muted = !combatAudio.muted;
        setHudState((prev) => ({ ...prev, muted: combatAudio.muted }));
      },
    };

    // Free Fire Default Aim-Assist target helper
    function findAimAssistTarget(): { targetX: number; targetY: number; targetZ: number; dist: number } | null {
      camera.getWorldDirection(_rayDir);
      const targets: Array<{ x: number; y: number; z: number; alive: boolean; isCrouching?: boolean; isProne?: boolean }> =
        mode === 'solo_warmup'
          ? localBots
          : latestSnapshot.players.filter((p) => p.uid !== profile.uid);

      let bestDot = 0.9925; // ~7 degree Free Fire Default Aim cone
      let best: { targetX: number; targetY: number; targetZ: number; dist: number } | null = null;

      for (const t of targets) {
        if (!t.alive) continue;
        const aimY = t.y + (t.isProne ? 0.35 : t.isCrouching ? 0.95 : 1.38);
        _vec3.set(t.x - camera.position.x, aimY - camera.position.y, t.z - camera.position.z);
        const dist = _vec3.length();
        if (dist > 165 || dist < 1.5) continue;
        _vec3.divideScalar(dist);
        const dot = _vec3.dot(_rayDir);
        if (dot > bestDot) {
          bestDot = dot;
          best = { targetX: t.x, targetY: aimY, targetZ: t.z, dist };
        }
      }
      return best;
    }

    function attemptFireShot(nowMs: number) {
      if (!localState.alive || localState.roomStatus !== 'active' || localState.roundStatus !== 'fighting') {
        return;
      }
      if (nowMs < localState.reloadingUntil) return;

      const spec = WEAPONS[localState.weapon];
      if (nowMs - localState.lastShotAt < spec.fireRateMs) return;

      if (localState.weapon !== 'pan') {
        const currentAmmo = localState.ammoMap[localState.weapon];
        if (currentAmmo <= 0) {
          triggerReload();
          return;
        }
        localState.ammoMap[localState.weapon] = currentAmmo - 1;
        localRig.muzzleFlash.visible = true;
        setTimeout(() => {
          localRig.muzzleFlash.visible = false;
        }, 45);
      } else {
        localState.swingUntil = nowMs + 220;
      }

      // Cancel healing if firing (authentic Free Fire!)
      if (nowMs < localState.healingUntil) {
        localState.healingUntil = 0;
      }

      localState.lastShotAt = nowMs;
      localState.shakeIntensity = Math.min(
        0.32,
        localState.shakeIntensity + (localState.ads ? 0.045 : 0.085)
      );
      combatAudio.playShot(localState.weapon);

      // Compute ray from camera forward center crosshair + Free Fire Default Aim Assist
      camera.getWorldDirection(_rayDir);
      const assist = localState.weapon !== 'pan' ? findAimAssistTarget() : null;
      if (assist && !localState.ads) {
        _vec3.set(
          assist.targetX - camera.position.x,
          assist.targetY - camera.position.y,
          assist.targetZ - camera.position.z
        ).normalize();
        // Smooth magnetic pull so upward drag converts into a clean Headshot!
        _rayDir.lerp(_vec3, 0.55).normalize();
      }

      const spread = localState.ads ? spec.adsSpread : spec.spread;
      _rayDir.x += (Math.random() - 0.5) * spread;
      _rayDir.y += (Math.random() - 0.5) * spread;
      _rayDir.z += (Math.random() - 0.5) * spread;
      _rayDir.normalize();

      _rayOrig.copy(camera.position).addScaledVector(_rayDir, localState.weapon === 'pan' ? 1.0 : 2.2);

      if (mode === 'solo_warmup') {
        let bestDist = spec.range;
        const hitWallDist = rayHitsArenaColliders(
          _rayOrig.x,
          _rayOrig.y,
          _rayOrig.z,
          _rayDir.x,
          _rayDir.y,
          _rayDir.z,
          bestDist,
          ARENA_COLLIDERS
        );
        if (hitWallDist !== null && hitWallDist < bestDist) {
          bestDist = hitWallDist;
        }

        let hitBot: LocalBot | null = null;
        let headshot = false;

        // Check Gloo Wall occlusion in solo warm-up too!
        let hitGlooIdx = -1;
        for (let gi = 0; gi < latestSnapshot.glooWalls.length; gi++) {
          const gw = latestSnapshot.glooWalls[gi];
          if (gw.hp <= 0) continue;
          const toWall = _vec3.set(gw.x - _rayOrig.x, 1.25 - _rayOrig.y, gw.z - _rayOrig.z);
          const proj = toWall.dot(_rayDir);
          if (proj > 0.3 && proj < bestDist) {
            const perpSq = toWall.lengthSq() - proj * proj;
            if (perpSq < 2.2 * 2.2) {
              bestDist = proj;
              hitGlooIdx = gi;
            }
          }
        }

        for (const bot of localBots) {
          if (!bot.alive) continue;
          _vec3.set(bot.x, bot.y + 1.58, bot.z);
          const toHead = _vec3b.copy(_vec3).sub(_rayOrig);
          const proj = toHead.dot(_rayDir);
          if (proj > 0 && proj < bestDist) {
            const perpSq = toHead.lengthSq() - proj * proj;
            if (perpSq < 0.4 * 0.4) {
              bestDist = proj;
              hitBot = bot;
              headshot = true;
              hitGlooIdx = -1;
              continue;
            }
          }
          _vec3.set(bot.x, bot.y + 0.95, bot.z);
          const toBody = _vec3b.copy(_vec3).sub(_rayOrig);
          const projB = toBody.dot(_rayDir);
          if (projB > 0 && projB < bestDist) {
            const perpSq = toBody.lengthSq() - projB * projB;
            if (perpSq < 0.56 * 0.56) {
              bestDist = projB;
              hitBot = bot;
              headshot = false;
              hitGlooIdx = -1;
            }
          }
        }

        const endPt = _vec3.copy(_rayOrig).addScaledVector(_rayDir, bestDist);
        let dealt = 0;
        if (hitBot) {
          dealt = headshot ? Math.round(spec.damage * spec.headshotMultiplier) : spec.damage;
          hitBot.hp = Math.max(0, hitBot.hp - dealt);
          combatAudio.playHitConfirm(headshot);
          localState.hitmarkerUntil = nowMs + 220;
          localState.hitmarkerType = headshot ? 'head' : 'body';
          pushFloatingDamage(endPt.x, endPt.y, endPt.z, dealt, headshot);
          if (headshot) localState.hitstopUntil = nowMs + 45;

          if (hitBot.hp <= 0) {
            hitBot.alive = false;
            localState.kills += 1;
            showStreakToast(
              headshot ? 'HEADSHOT KILL!' : localState.kills === 1 ? 'FIRST BLOOD' : 'ELIMINATION!',
              hitBot.displayName
            );
            setKillFeed((prev) =>
              [
                {
                  id: `k_${nowMs}`,
                  killerName: profile.displayName,
                  victimName: hitBot!.displayName,
                  weapon: localState.weapon,
                  headshot,
                  timestamp: nowMs,
                },
                ...prev,
              ].slice(0, 5)
            );
            if (localBots.every((b) => !b.alive)) {
              finishSoloRound(true, profile.displayName);
            }
          }
        } else if (hitGlooIdx !== -1) {
          const gw = latestSnapshot.glooWalls[hitGlooIdx];
          gw.hp = Math.max(0, gw.hp - spec.damage);
          if (gw.hp <= 0) {
            latestSnapshot.glooWalls.splice(hitGlooIdx, 1);
          }
        }

        spawnShotTracer({
          shooterUid: profile.uid,
          weapon: localState.weapon,
          origin: [_rayOrig.x, _rayOrig.y, _rayOrig.z],
          end: [endPt.x, endPt.y, endPt.z],
          hitUid: hitBot ? hitBot.uid : null,
          headshot,
          damage: dealt,
        });
      } else {
        ws?.send(
          JSON.stringify({
            type: 'fire_shot',
            weapon: localState.weapon,
            ox: _rayOrig.x,
            oy: _rayOrig.y,
            oz: _rayOrig.z,
            dx: _rayDir.x,
            dy: _rayDir.y,
            dz: _rayDir.z,
          })
        );
      }

      if (
        localState.weapon !== 'pan' &&
        localState.ammoMap[localState.weapon] === 0 &&
        localState.reserveMap[localState.weapon] > 0
      ) {
        triggerReload();
      }
    }

    // --- Event Listeners ---
    const canvas = renderer.domElement;

    const onKeyDown = (e: KeyboardEvent) => {
      if (editingHudRef.current) {
        if (e.code === 'Escape') setEditingHud(false);
        return;
      }
      heldKeys[e.code] = true;
      if (e.code === 'Digit1') switchWeapon('ak47');
      if (e.code === 'Digit2') switchWeapon('mp40');
      if (e.code === 'Digit3') switchWeapon('awm');
      if (e.code === 'Digit4') switchWeapon('m1887');
      if (e.code === 'Digit5') switchWeapon('pan');
      if (e.code === 'KeyR') triggerReload();
      if (e.code === 'KeyG') {
        if (!e.repeat) {
          localState.glooPreviewActive = localState.glooWalls > 0;
        }
      }
      if (e.code === 'KeyV') triggerThrowGrenade();
      if (e.code === 'KeyH' || e.code === 'KeyE') triggerMedkit();
      if (e.code === 'KeyQ' && localState.weapon !== 'pan') localState.ads = !localState.ads;
      if (e.code === 'KeyC' && !e.repeat) toggleCrouch();
      if (e.code === 'KeyZ' && !e.repeat) toggleProne();
      if (e.code === 'KeyX' && !e.repeat) {
        localState.autoSprint = !localState.autoSprint;
        if (localState.autoSprint) localState.stance = 'stand';
      }
      if (e.code === 'KeyL' && !e.repeat) {
        if (document.pointerLockElement === canvas) {
          document.exitPointerLock();
        } else {
          canvas.requestPointerLock?.();
        }
      }
      if (e.code === 'Escape') {
        setShowPauseModal((p) => !p);
      }
      if (e.code === 'Space') triggerJump();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldKeys[e.code] = false;
      if (e.code === 'KeyG' && localState.glooPreviewActive) {
        triggerDeployGloo();
      }
    };

    const onBlur = () => {
      for (const k of Object.keys(heldKeys)) heldKeys[k] = false;
      mouseDownLeft = false;
      virtualFiring = false;
      lookPointerId = null;
      localState.ads = false;
      localState.glooPreviewActive = false;
    };

    const onCanvasPointerDown = (e: PointerEvent) => {
      if (editingHudRef.current) return;
      if (e.button === 2) {
        if (localState.weapon !== 'pan') localState.ads = true;
        return;
      }
      if (e.button === 0 || e.pointerType !== 'mouse') {
        if (localState.glooPreviewActive) {
          triggerDeployGloo();
          return;
        }
        if (isPointerLocked) {
          // FPS Aim Lock active: left-click shoots while mouse motion turns camera
          mouseDownLeft = true;
        } else {
          // Free-Look mode: dragging/swiping anywhere on screen rotates camera angle WITHOUT firing!
          lookPointerId = e.pointerId;
          lastPointerX = e.clientX;
          lastPointerY = e.clientY;
        }
      }
    };

    const onWindowPointerMove = (e: PointerEvent) => {
      if (editingHudRef.current) return;
      if (!isPointerLocked && lookPointerId === e.pointerId) {
        const dx = e.clientX - lastPointerX;
        const dy = e.clientY - lastPointerY;
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        const sens = localState.ads ? 0.0028 : 0.0052;
        localState.yaw -= dx * sens;
        localState.pitch = THREE.MathUtils.clamp(localState.pitch - dy * 0.004, -0.68, 0.78);
      }
    };

    const onWindowPointerUp = (e: PointerEvent) => {
      if (e.button === 2) {
        localState.ads = false;
      }
      if (lookPointerId === e.pointerId) {
        lookPointerId = null;
      }
      if (e.button === 0) {
        mouseDownLeft = false;
      }
    };

    const onLockedMouseMove = (e: MouseEvent) => {
      if (!isPointerLocked || editingHudRef.current) return;
      const sens = localState.ads ? 0.0014 : 0.0024;
      localState.yaw -= e.movementX * sens;
      localState.pitch = THREE.MathUtils.clamp(
        localState.pitch - e.movementY * sens,
        -0.68,
        0.78
      );
    };

    const onPointerLockChange = () => {
      isPointerLocked = document.pointerLockElement === canvas;
      if (!isPointerLocked) {
        mouseDownLeft = false;
      }
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onResize);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    canvas.addEventListener('pointerdown', onCanvasPointerDown);
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);
    window.addEventListener('mousemove', onLockedMouseMove);
    canvas.addEventListener('contextmenu', onContextMenu);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // --- Helper: Minimap Radar Drawing ---
    function drawMinimap() {
      const mc = minimapRef.current;
      if (!mc) return;
      const ctx = mc.getContext('2d');
      if (!ctx) return;

      const w = mc.width;
      const h = mc.height;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#0b0f14';
      ctx.fillRect(0, 0, w, h);

      const mapScale = w / 260;
      const toMiniX = (wx: number) => w / 2 + wx * mapScale;
      const toMiniY = (wz: number) => h / 2 + wz * mapScale;

      ctx.beginPath();
      ctx.arc(
        toMiniX(latestSnapshot.zone.centerX),
        toMiniY(latestSnapshot.zone.centerZ),
        latestSnapshot.zone.radius * mapScale,
        0,
        Math.PI * 2
      );
      ctx.strokeStyle = '#06b6d4';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (arenaPoints.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(toMiniX(arenaPoints[0].x), toMiniY(arenaPoints[0].z));
        for (let i = 1; i < arenaPoints.length; i++) {
          ctx.lineTo(toMiniX(arenaPoints[i].x), toMiniY(arenaPoints[i].z));
        }
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.7)';
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      // Draw enterable houses on tactical radar minimap
      ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
      for (const h of HOUSE_SPECS) {
        const hw = (h.rotated ? h.depth : h.width) * mapScale;
        const hd = (h.rotated ? h.width : h.depth) * mapScale;
        ctx.fillRect(toMiniX(h.x) - hw / 2, toMiniY(h.z) - hd / 2, hw, hd);
      }

      for (const l of latestSnapshot.lootItems) {
        if (!l.active) continue;
        ctx.fillStyle =
          l.kind === 'ammo'
            ? '#a3e635'
            : l.kind === 'ak47' || l.kind === 'mp40' || l.kind === 'awm' || l.kind === 'm1887'
              ? '#f59e0b'
              : l.kind === 'mushroom'
                ? '#facc15'
                : '#22d3ee';
        ctx.fillRect(toMiniX(l.x) - 2, toMiniY(l.z) - 2, 4, 4);
      }

      const enemyList: Array<{ x: number; z: number; alive: boolean }> =
        mode === 'solo_warmup'
          ? localBots
          : latestSnapshot.players.filter((p) => p.uid !== profile.uid);

      for (const op of enemyList) {
        if (!op.alive) continue;
        ctx.beginPath();
        ctx.arc(toMiniX(op.x), toMiniY(op.z), 4, 0, Math.PI * 2);
        ctx.fillStyle = '#ef4444';
        ctx.fill();
      }

      ctx.save();
      ctx.translate(toMiniX(localState.x), toMiniY(localState.z));
      ctx.rotate(-localState.yaw);
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4.5, 5);
      ctx.lineTo(-4.5, 5);
      ctx.closePath();
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.restore();
    }

    // --- Simulation Loop ---
    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;
    let lastNetSend = 0;
    let lastHudSync = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function stepSimulation(dt: number, nowMs: number) {
      if (nowMs < localState.hitstopUntil) return;

      // Finish reload (consumes reserve ammo!)
      if (localState.reloadingUntil > 0 && nowMs >= localState.reloadingUntil) {
        localState.reloadingUntil = 0;
        const w = localState.weapon;
        const spec = WEAPONS[w];
        const needed = Math.max(0, spec.magSize - localState.ammoMap[w]);
        const take = Math.min(needed, localState.reserveMap[w]);
        localState.ammoMap[w] += take;
        localState.reserveMap[w] -= take;
      }

      // Finish Medkit cast (1.4s)
      if (localState.healingUntil > 0 && nowMs >= localState.healingUntil) {
        localState.healingUntil = 0;
        if (localState.medkits > 0 && localState.hp < localState.maxHp && localState.alive) {
          if (mode === 'solo_warmup') {
            localState.medkits -= 1;
            localState.hp = Math.min(localState.maxHp, localState.hp + 75);
          } else {
            ws?.send(JSON.stringify({ type: 'use_medkit' }));
          }
        }
      }

      // Solo warm-up EP -> HP slow regen + loot respawns
      if (mode === 'solo_warmup') {
        for (const l of latestSnapshot.lootItems) {
          if (!l.active) {
            const resp = soloLootRespawn.get(l.id);
            if (resp && nowMs >= resp) {
              l.active = true;
              soloLootRespawn.delete(l.id);
            }
          }
        }
        if (localState.alive && nowMs - localState.lastEpTick > 600) {
          localState.lastEpTick = nowMs;
          if (localState.ep > 0 && localState.hp < localState.maxHp) {
            const heal = Math.min(2, localState.ep, localState.maxHp - localState.hp);
            localState.ep -= heal;
            localState.hp += heal;
          }
        }
      }

      // Movement (Keyboard + Virtual Joystick + Auto-Sprint)
      let moveForward = joyVec.y;
      let moveRight = joyVec.x;
      if (heldKeys['KeyW'] || heldKeys['ArrowUp']) moveForward += 1;
      if (heldKeys['KeyS'] || heldKeys['ArrowDown']) moveForward -= 1;
      if (heldKeys['KeyD'] || heldKeys['ArrowRight']) moveRight += 1;
      if (heldKeys['KeyA'] || heldKeys['ArrowLeft']) moveRight -= 1;

      if (localState.autoSprint && moveForward === 0 && moveRight === 0) {
        moveForward = 1;
      }
      if (heldKeys['KeyS'] || heldKeys['ArrowDown']) {
        localState.autoSprint = false;
      }

      const isCrouching = localState.stance === 'crouch';
      const isProne = localState.stance === 'prone';
      const isSprinting =
        (Boolean(heldKeys['ShiftLeft']) || localState.autoSprint || joyVec.sprintLock) &&
        !localState.ads &&
        !isCrouching &&
        !isProne;

      const panBoost = localState.weapon === 'pan' ? 1.18 : 1.0;
      const baseSpeed = (isProne ? 3.5 : isCrouching ? 5.6 : isSprinting ? 13.2 : 9.4) * panBoost;

      let isMoving = false;
      if (localState.alive && (Math.abs(moveForward) > 0.05 || Math.abs(moveRight) > 0.05)) {
        isMoving = true;
        // Cancel healing if moving fast
        if (nowMs < localState.healingUntil && isSprinting) {
          localState.healingUntil = 0;
        }
        const len = Math.hypot(moveForward, moveRight) || 1;
        const nf = moveForward / Math.max(1, len);
        const nr = moveRight / Math.max(1, len);

        const sinY = Math.sin(localState.yaw);
        const cosY = Math.cos(localState.yaw);
        const vx = (-sinY * nf + cosY * nr) * baseSpeed * dt;
        const vz = (-cosY * nf - sinY * nr) * baseSpeed * dt;

        const rawNx = THREE.MathUtils.clamp(localState.x + vx, -132, 132);
        const rawNz = THREE.MathUtils.clamp(localState.z + vz, -132, 132);

        // Collide cleanly with house walls, indoor dividers, crates, rocks & bunkers
        const resolved = resolveObstacleMovement(
          localState.x,
          localState.z,
          rawNx,
          rawNz,
          0.55,
          ARENA_COLLIDERS
        );
        let nx = resolved.x;
        let nz = resolved.z;

        // Collide with active Gloo Walls (solid cover!)
        for (const gw of latestSnapshot.glooWalls) {
          if (gw.hp <= 0) continue;
          if (Math.hypot(nx - gw.x, localState.z - gw.z) < 2.05) nx = localState.x;
          if (Math.hypot(localState.x - gw.x, nz - gw.z) < 2.05) nz = localState.z;
        }

        localState.x = nx;
        localState.z = nz;
        localState.walkCycle += dt * (isSprinting ? 14 : 9);
      }

      // Vertical jump gravity
      if (localState.y > 0 || localState.vy !== 0) {
        localState.vy -= 21 * dt;
        localState.y += localState.vy * dt;
        if (localState.y <= 0) {
          localState.y = 0;
          localState.vy = 0;
        }
      }

      // Auto/manual shooting (Mouse / Keyboard F / Virtual Fire Button)
      if (mouseDownLeft || virtualFiring || heldKeys['KeyF']) {
        attemptFireShot(nowMs);
      }

      // Check loot pickup proximity (Guns, Ammo Boxes, Medkits, Gloo, Armor, Grenades, Mushrooms)
      for (const item of latestSnapshot.lootItems) {
        if (!item.active) continue;
        if (Math.hypot(localState.x - item.x, localState.z - item.z) < 2.4) {
          const applyClientGunOrAmmo = () => {
            if (item.kind === 'ammo') {
              localState.reserveMap.ak47 += 45;
              localState.reserveMap.mp40 += 54;
              localState.reserveMap.awm += 8;
              localState.reserveMap.m1887 += 10;
              showStreakToast('AMMO RESUPPLY!', '+45 AR · +54 SMG · +8 AWM · +10 Shotgun');
            } else if (
              item.kind === 'ak47' ||
              item.kind === 'mp40' ||
              item.kind === 'awm' ||
              item.kind === 'm1887'
            ) {
              localState.ammoMap[item.kind] = WEAPONS[item.kind].magSize;
              localState.reserveMap[item.kind] += WEAPONS[item.kind].magSize * 2;
              switchWeapon(item.kind);
              showStreakToast(`EQUIPPED ${WEAPONS[item.kind].name.toUpperCase()}`, 'Bonus Reserve Ammo Loaded');
            }
          };

          if (mode === 'solo_warmup') {
            item.active = false;
            soloLootRespawn.set(item.id, nowMs + 26000);
            if (item.kind === 'medkit') localState.medkits = Math.min(6, localState.medkits + 1);
            if (item.kind === 'gloo') localState.glooWalls = Math.min(8, localState.glooWalls + 2);
            if (item.kind === 'grenade') localState.grenades = Math.min(5, localState.grenades + 1);
            if (item.kind === 'mushroom') localState.ep = Math.min(100, localState.ep + 50);
            if (item.kind === 'armor') localState.armor = Math.min(100, localState.armor + 50);
            applyClientGunOrAmmo();
            combatAudio.playHeal();
          } else {
            item.active = false;
            applyClientGunOrAmmo();
            ws?.send(JSON.stringify({ type: 'claim_loot', lootId: item.id }));
            combatAudio.playHeal();
          }
        }
      }

      // Update Holographic Gloo Preview Mesh
      if (localState.glooPreviewActive && localState.glooWalls > 0 && localState.alive) {
        const gp = getGlooPlacementCoords();
        glooGhost.visible = true;
        glooGhost.position.set(gp.x, 0, gp.z);
        glooGhost.rotation.y = gp.yaw;
      } else {
        glooGhost.visible = false;
      }

      // Update Local Rig Stance (Stand / Crouch / Prone + Pan Swing)
      localRig.group.visible = localState.alive;
      localRig.group.position.set(localState.x, localState.y, localState.z);
      localRig.group.rotation.y = localState.yaw;

      if (isProne) {
        localRig.bodyGroup.rotation.x = -Math.PI * 0.48;
        localRig.bodyGroup.position.y = 0.25;
        localRig.bodyGroup.scale.y = 1.0;
      } else {
        localRig.bodyGroup.rotation.x = 0;
        localRig.bodyGroup.position.y = 0;
        localRig.bodyGroup.scale.y = isCrouching ? 0.72 : 1.0;
      }

      const swing = isMoving && !isProne ? Math.sin(localState.walkCycle) * 0.55 : 0;
      localRig.leftLeg.rotation.x = swing;
      localRig.rightLeg.rotation.x = -swing;
      localRig.rightArm.rotation.x = nowMs < localState.swingUntil ? -0.95 : 0;

      // Update Active Thrown Grenades
      const nowEpoch = Date.now();
      for (let i = activeGrenades.length - 1; i >= 0; i--) {
        const g = activeGrenades[i];
        g.vy -= 18 * dt;
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        g.z += g.vz * dt;
        if (g.y < 0.16) {
          g.y = 0.16;
          g.vy = -g.vy * 0.42;
          g.vx *= 0.72;
          g.vz *= 0.72;
        }
        g.mesh.position.set(g.x, g.y, g.z);
        g.mesh.rotation.x += dt * 7;
        g.mesh.rotation.z += dt * 5;

        if (g.isLocalWarmup && nowEpoch >= g.explodeAt) {
          scene.remove(g.mesh);
          g.mesh.geometry.dispose();
          activeGrenades.splice(i, 1);
          spawnExplosionFx(g.x, g.y, g.z);

          // Damage Gloo Walls & Bots in solo warm-up
          for (const gw of latestSnapshot.glooWalls) {
            const d = Math.hypot(gw.x - g.x, gw.z - g.z);
            if (d < 8.5) gw.hp = Math.max(0, gw.hp - Math.round(220 * (1 - d / 9)));
          }
          latestSnapshot.glooWalls = latestSnapshot.glooWalls.filter((w) => w.hp > 0);

          for (const bot of localBots) {
            if (!bot.alive) continue;
            const d = Math.hypot(bot.x - g.x, bot.z - g.z);
            if (d < 8.2) {
              const dmg = Math.max(18, Math.round(125 * (1 - d / 8.8)));
              bot.hp = Math.max(0, bot.hp - dmg);
              pushFloatingDamage(bot.x, bot.y + 1.2, bot.z, dmg, false);
              combatAudio.playHitConfirm(false);
              if (bot.hp <= 0) {
                bot.alive = false;
                localState.kills += 1;
                showStreakToast('GRENADE KILL!', bot.displayName);
                setKillFeed((prev) =>
                  [
                    {
                      id: `kn_${nowMs}_${bot.uid}`,
                      killerName: profile.displayName,
                      victimName: bot.displayName,
                      weapon: 'grenade' as const,
                      headshot: false,
                      timestamp: nowMs,
                    },
                    ...prev,
                  ].slice(0, 5)
                );
                if (localBots.every((b) => !b.alive)) {
                  finishSoloRound(true, profile.displayName);
                }
              }
            }
          }
        }
      }

      // Solo Warm-up Multi-Round Break Timer
      if (
        mode === 'solo_warmup' &&
        localState.roomStatus === 'active' &&
        localState.roundStatus === 'round_break'
      ) {
        if (nowMs >= localState.roundBreakUntil) {
          resetSoloRound(false);
        }
      }

      // Update Smart Random AI Bots in solo_warmup (Patrol houses, check cover/wall occlusion, fight!)
      if (
        mode === 'solo_warmup' &&
        localState.roomStatus === 'active' &&
        localState.roundStatus === 'fighting'
      ) {
        if (latestSnapshot.zone.radius > 22) {
          latestSnapshot.zone.radius = Math.max(22, latestSnapshot.zone.radius - dt * 0.85);
        }
        for (const bot of localBots) {
          if (!bot.alive) continue;
          bot.strafePhase += dt * 1.45;
          const dx = localState.x - bot.x;
          const dz = localState.z - bot.z;
          const dist = Math.hypot(dx, dz) || 1;
          const wallBlocked =
            rayHitsArenaColliders(
              bot.x,
              1.4,
              bot.z,
              dx / dist,
              0,
              dz / dist,
              dist,
              ARENA_COLLIDERS
            ) !== null;

          let moveDx = 0;
          let moveDz = 0;
          if (!wallBlocked && dist < 58 && localState.alive) {
            bot.yaw = Math.atan2(-dx, -dz);
            const desired = dist > 26 ? 1 : dist < 11 ? -0.6 : 0;
            const strafe = Math.sin(bot.strafePhase) * 0.85;
            moveDx = -Math.sin(bot.yaw) * desired + Math.cos(bot.yaw) * strafe;
            moveDz = -Math.cos(bot.yaw) * desired - Math.sin(bot.yaw) * strafe;

            if (nowMs > bot.nextShotAt) {
              bot.nextShotAt = nowMs + 1050 + Math.random() * 850;
              const aimErr = (Math.random() - 0.5) * 0.25;
              const bDirX = -Math.sin(bot.yaw + aimErr);
              const bDirZ = -Math.cos(bot.yaw + aimErr);

              let blockedByGloo = false;
              for (const gw of latestSnapshot.glooWalls) {
                if (gw.hp <= 0) continue;
                const dToWall = Math.hypot(gw.x - bot.x, gw.z - bot.z);
                if (dToWall < dist) {
                  const dot =
                    ((gw.x - bot.x) * bDirX + (gw.z - bot.z) * bDirZ) / Math.max(1, dToWall);
                  if (dot > 0.92) {
                    blockedByGloo = true;
                    gw.hp = Math.max(0, gw.hp - 18);
                    break;
                  }
                }
              }
              latestSnapshot.glooWalls = latestSnapshot.glooWalls.filter((w) => w.hp > 0);

              const hitPlayer = !blockedByGloo && Math.abs(aimErr) < 0.085 && dist < 48;
              const endPtX = hitPlayer
                ? localState.x
                : bot.x + bDirX * (blockedByGloo ? dist * 0.5 : 42);
              const endPtZ = hitPlayer
                ? localState.z
                : bot.z + bDirZ * (blockedByGloo ? dist * 0.5 : 42);

              combatAudio.playShot(bot.weapon);
              spawnShotTracer({
                shooterUid: bot.uid,
                weapon: bot.weapon,
                origin: [bot.x, 1.4, bot.z],
                end: [endPtX, 1.3, endPtZ],
                hitUid: hitPlayer ? profile.uid : null,
                headshot: false,
                damage: hitPlayer ? 12 : 0,
              });
              if (hitPlayer) {
                localState.hp = Math.max(0, localState.hp - 12);
                localState.damageFlash = 0.7;
                localState.shakeIntensity = 0.16;
                if (localState.hp <= 0) {
                  localState.alive = false;
                  finishSoloRound(false, bot.displayName);
                }
              }
            }
          } else {
            // Patrol between houses & hiding points when out of line of sight
            const wp = SOLO_PATROL_PTS[bot.waypointIdx % SOLO_PATROL_PTS.length];
            const wx = wp.x - bot.x;
            const wz = wp.z - bot.z;
            const wDist = Math.hypot(wx, wz);
            if (wDist < 3 || nowMs > bot.nextDecisionAt) {
              bot.waypointIdx = Math.floor(Math.random() * SOLO_PATROL_PTS.length);
              bot.nextDecisionAt = nowMs + 5500 + Math.random() * 3500;
            } else {
              bot.yaw = Math.atan2(-wx, -wz);
              moveDx = wx / wDist;
              moveDz = wz / wDist;
            }
          }

          const mLen = Math.hypot(moveDx, moveDz);
          if (mLen > 0.05) {
            bot.isMoving = true;
            const rawX = THREE.MathUtils.clamp(bot.x + (moveDx / mLen) * 5.2 * dt, -125, 125);
            const rawZ = THREE.MathUtils.clamp(bot.z + (moveDz / mLen) * 5.2 * dt, -125, 125);
            const res = resolveObstacleMovement(bot.x, bot.z, rawX, rawZ, 0.55, ARENA_COLLIDERS);
            if (Math.hypot(res.x - bot.x, res.z - bot.z) < 0.01) {
              bot.waypointIdx = (bot.waypointIdx + 1) % SOLO_PATROL_PTS.length;
            }
            bot.x = res.x;
            bot.z = res.z;
          } else {
            bot.isMoving = false;
          }
        }
      }

      // Sync Remote & AI Player Rigs (Distinct cyan/purple outfit for AI bots vs crimson for real rivals)
      const activeRemoteUids = new Set<string>();
      const remoteList: Array<NetPlayerState | LocalBot> =
        mode === 'solo_warmup'
          ? localBots
          : latestSnapshot.players.filter((p) => p.uid !== profile.uid);

      for (const rp of remoteList) {
        activeRemoteUids.add(rp.uid);
        let entry = remoteRigs.get(rp.uid);
        if (!entry) {
          const isAiBot = mode === 'solo_warmup' || ('isBot' in rp && Boolean(rp.isBot));
          const rig = createOperatorMesh(isAiBot ? 0x38bdf8 : 0xef4444);
          scene.add(rig.group);
          entry = { rig, targetPos: new THREE.Vector3(rp.x, rp.y, rp.z), targetYaw: rp.yaw };
          remoteRigs.set(rp.uid, entry);
        }
        entry.targetPos.set(rp.x, rp.y, rp.z);
        entry.targetYaw = rp.yaw;
        entry.rig.group.visible = rp.alive;
        entry.rig.group.position.lerp(entry.targetPos, 1 - Math.exp(-16 * dt));
        entry.rig.group.rotation.y = THREE.MathUtils.damp(
          entry.rig.group.rotation.y,
          entry.targetYaw,
          14,
          dt
        );

        const rProne = 'isProne' in rp && rp.isProne;
        const rCrouch = 'isCrouching' in rp && rp.isCrouching;
        if (rProne) {
          entry.rig.bodyGroup.rotation.x = -Math.PI * 0.48;
          entry.rig.bodyGroup.position.y = 0.25;
          entry.rig.bodyGroup.scale.y = 1.0;
        } else {
          entry.rig.bodyGroup.rotation.x = 0;
          entry.rig.bodyGroup.position.y = 0;
          entry.rig.bodyGroup.scale.y = rCrouch ? 0.72 : 1.0;
        }

        styleWeaponMesh(entry.rig, rp.weapon);
        if ('isMoving' in rp && rp.isMoving && !rProne) {
          const t = nowMs * 0.011;
          entry.rig.leftLeg.rotation.x = Math.sin(t) * 0.5;
          entry.rig.rightLeg.rotation.x = -Math.sin(t) * 0.5;
        } else {
          entry.rig.leftLeg.rotation.x = 0;
          entry.rig.rightLeg.rotation.x = 0;
        }
      }
      for (const [uid, entry] of remoteRigs.entries()) {
        if (!activeRemoteUids.has(uid)) {
          scene.remove(entry.rig.group);
          remoteRigs.delete(uid);
        }
      }

      // Sync Curved Free Fire Gloo Walls
      const activeGlooIds = new Set<string>();
      for (const gw of latestSnapshot.glooWalls) {
        activeGlooIds.add(gw.id);
        let meshGrp = glooMeshes.get(gw.id);
        if (!meshGrp) {
          meshGrp = createGlooWallMesh(glooMat);
          scene.add(meshGrp);
          glooMeshes.set(gw.id, meshGrp);
        }
        meshGrp.position.set(gw.x, 0, gw.z);
        meshGrp.rotation.y = gw.yaw;
        const hpRatio = Math.max(0.45, gw.hp / Math.max(1, gw.maxHp));
        meshGrp.scale.y = hpRatio > 0.7 ? 1 : 0.75 + hpRatio * 0.25;
      }
      for (const [id, meshGrp] of glooMeshes.entries()) {
        if (!activeGlooIds.has(id)) {
          scene.remove(meshGrp);
          glooMeshes.delete(id);
        }
      }

      // Sync Scattered Guns, Ammo Boxes & Supplies Loot Pickups
      const activeLootIds = new Set<string>();
      for (const item of latestSnapshot.lootItems) {
        if (!item.active) continue;
        activeLootIds.add(item.id);
        let grp = lootMeshes.get(item.id);
        if (!grp) {
          grp = createLootItemMesh(item.kind);
          scene.add(grp);
          lootMeshes.set(item.id, grp);
        }
        grp.position.set(item.x, Math.sin(nowMs * 0.004) * 0.14, item.z);
        grp.rotation.y = nowMs * 0.0018;
      }
      for (const [id, grp] of lootMeshes.entries()) {
        if (!activeLootIds.has(id)) {
          scene.remove(grp);
          lootMeshes.delete(id);
        }
      }

      // Update Safe Zone Cylinder
      zoneRing.position.set(latestSnapshot.zone.centerX, 19, latestSnapshot.zone.centerZ);
      zoneRing.scale.set(latestSnapshot.zone.radius, 1, latestSnapshot.zone.radius);

      // Update Tracers & Particles
      for (let i = tracers.length - 1; i >= 0; i--) {
        tracers[i].life -= dt;
        if (tracers[i].life <= 0) {
          scene.remove(tracers[i].mesh);
          tracers[i].mesh.geometry.dispose();
          tracers.splice(i, 1);
        }
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        p.vy -= 14 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        if (p.life <= 0) {
          scene.remove(p.mesh);
          p.mesh.geometry.dispose();
          particles.splice(i, 1);
        }
      }

      // Third-person Over-the-Shoulder Camera with Exponential Damping & Free Fire Scope FOV
      const targetFov = localState.ads ? (localState.weapon === 'awm' ? 24 : 44) : 64;
      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 14, dt);
      camera.updateProjectionMatrix();

      const camDist = (localState.ads ? 1.85 : 4.35) * Math.max(0.75, Math.cos(localState.pitch * 0.45));
      const shoulderOffset = localState.ads ? 0.6 : 0.88;
      const baseCamH = isProne ? 0.92 : isCrouching ? 1.32 : 1.92;
      const camHeight = Math.max(0.45, baseCamH - Math.sin(localState.pitch) * 1.15);

      const sinY = Math.sin(localState.yaw);
      const cosY = Math.cos(localState.yaw);

      const shakeX = (Math.random() - 0.5) * localState.shakeIntensity;
      const shakeY = (Math.random() - 0.5) * localState.shakeIntensity;
      localState.shakeIntensity = THREE.MathUtils.damp(localState.shakeIntensity, 0, 14, dt);
      localState.damageFlash = THREE.MathUtils.damp(localState.damageFlash, 0, 8, dt);

      const desiredCamX = localState.x + sinY * camDist + cosY * shoulderOffset + shakeX;
      const desiredCamY = localState.y + camHeight + shakeY;
      const desiredCamZ = localState.z + cosY * camDist - sinY * shoulderOffset;

      // Prevent camera from clipping behind house walls when hiding inside buildings!
      const anchorY = localState.y + (isProne ? 0.6 : isCrouching ? 1.05 : 1.45);
      _vec3.set(desiredCamX - localState.x, desiredCamY - anchorY, desiredCamZ - localState.z);
      const rawCamSpan = _vec3.length() || 0.01;
      _vec3.divideScalar(rawCamSpan);
      const wallCamDist = rayHitsArenaColliders(
        localState.x,
        anchorY,
        localState.z,
        _vec3.x,
        _vec3.y,
        _vec3.z,
        rawCamSpan,
        ARENA_COLLIDERS
      );
      let finalCamX = desiredCamX;
      let finalCamY = desiredCamY;
      let finalCamZ = desiredCamZ;
      if (wallCamDist !== null && wallCamDist < rawCamSpan) {
        const pullDist = Math.max(0.45, wallCamDist - 0.35);
        finalCamX = localState.x + _vec3.x * pullDist;
        finalCamY = anchorY + _vec3.y * pullDist;
        finalCamZ = localState.z + _vec3.z * pullDist;
      }

      camera.position.x = THREE.MathUtils.damp(camera.position.x, finalCamX, 18, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, finalCamY, 18, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, finalCamZ, 18, dt);

      _vec3.set(
        localState.x - sinY * 18 + cosY * 0.4,
        localState.y + (isProne ? 0.65 : 1.55) + Math.sin(localState.pitch) * 16,
        localState.z - cosY * 18 - sinY * 0.4
      );
      camera.lookAt(_vec3);

      // Update Red-Dot Default Aim Target Lock Indicator
      localState.targetLocked = localState.weapon !== 'pan' && findAimAssistTarget() !== null;

      // Network Position Sync (~20Hz)
      if (mode !== 'solo_warmup' && ws?.readyState === WebSocket.OPEN && nowMs - lastNetSend > 50) {
        lastNetSend = nowMs;
        ws.send(
          JSON.stringify({
            type: 'player_state',
            x: localState.x,
            y: localState.y,
            z: localState.z,
            yaw: localState.yaw,
            pitch: localState.pitch,
            weapon: localState.weapon,
            isMoving,
            isCrouching,
            isProne,
            isHealing: nowMs < localState.healingUntil,
          })
        );
      }

      // Throttled React HUD Sync (~12Hz)
      if (nowMs - lastHudSync > 80) {
        lastHudSync = nowMs;
        drawMinimap();
        const distFromZone = Math.hypot(
          localState.x - latestSnapshot.zone.centerX,
          localState.z - latestSnapshot.zone.centerZ
        );
        const totalP =
          mode === 'solo_warmup' ? 1 + localBots.length : latestSnapshot.players.length;
        const aliveP =
          mode === 'solo_warmup'
            ? (localState.alive ? 1 : 0) + localBots.filter((b) => b.alive).length
            : latestSnapshot.players.filter((p) => p.alive).length;

        const healProg =
          nowMs < localState.healingUntil
            ? THREE.MathUtils.clamp((nowMs - localState.healingStartAt) / 1400, 0.05, 1)
            : 0;

        setDmgPopups((prev) => prev.filter((p) => nowMs - p.createdAt < 720));

        setHudState({
          hp: localState.hp,
          maxHp: localState.maxHp,
          ep: localState.ep,
          armor: localState.armor,
          weapon: localState.weapon,
          ammo: localState.ammoMap[localState.weapon],
          maxAmmo: WEAPONS[localState.weapon].magSize,
          reserveAmmo: localState.reserveMap[localState.weapon],
          reloading: nowMs < localState.reloadingUntil,
          glooWalls: localState.glooWalls,
          glooPreview: localState.glooPreviewActive,
          medkits: localState.medkits,
          healingProgress: healProg,
          grenades: localState.grenades,
          kills: localState.kills,
          aliveCount: Math.max(0, aliveP),
          totalPlayers: Math.max(1, totalP),
          zoneRadius: Math.round(latestSnapshot.zone.radius),
          zonePhase: latestSnapshot.zone.phase,
          outsideZone: distFromZone > latestSnapshot.zone.radius,
          roomStatus: localState.roomStatus,
          winnerName: localState.winnerName,
          currentRound: localState.currentRound,
          roundsToWin: localState.roundsToWin,
          myRounds: localState.myRoundWins,
          oppRounds: localState.oppRoundWins,
          roundStatus: localState.roundStatus,
          roundWinnerName: localState.roundWinnerName,
          pointerLocked: isPointerLocked,
          ads: localState.ads,
          stance: localState.stance,
          autoSprint: localState.autoSprint,
          targetLocked: localState.targetLocked,
          hitmarker: nowMs < localState.hitmarkerUntil ? localState.hitmarkerType : 'none',
          damageFlash: localState.damageFlash,
          muted: combatAudio.muted,
        });
      }
    }

    function tick() {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const nowMs = performance.now();
      stepSimulation(dt, nowMs);
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      canvas.removeEventListener('pointerdown', onCanvasPointerDown);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
      window.removeEventListener('mousemove', onLockedMouseMove);
      canvas.removeEventListener('contextmenu', onContextMenu);
      if (document.pointerLockElement === canvas) {
        document.exitPointerLock();
      }
      ws?.close();
      renderer.dispose();
    };
  }, [roomCode, mode, route.id, route.skyTheme, arenaPoints, roundsToWin, withAiBots, profile.uid, profile.displayName, profile.photoUrl]);

  // --- Virtual Joystick & Drag-to-Headshot Main Fire Handlers ---
  const joyOriginRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const fireDragOriginRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);

  const updateJoyFromClient = (clientX: number, clientY: number) => {
    const origin = joyOriginRef.current;
    if (!origin) return;
    const maxR = 44;
    const dx = clientX - origin.x;
    const dy = clientY - origin.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, dist);
    const angle = Math.atan2(dy, dx);
    const kx = dist > 0 ? Math.cos(angle) * clamped : 0;
    const ky = dist > 0 ? Math.sin(angle) * clamped : 0;
    const nx = kx / maxR;
    const ny = -ky / maxR; // screen up = forward (+1)
    const sprintLock = ny > 0.85 && dist >= maxR * 0.9;
    setJoyKnob({ x: kx, y: ky, active: true, sprintLock });
    actionsRef.current?.setJoystickVector(nx, ny, sprintLock);
  };

  const handleJoyPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    joyOriginRef.current = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      pointerId: e.pointerId,
    };
    updateJoyFromClient(e.clientX, e.clientY);
  };

  const handleJoyPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyOriginRef.current?.pointerId === e.pointerId) {
      e.stopPropagation();
      updateJoyFromClient(e.clientX, e.clientY);
    }
  };

  const handleJoyPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyOriginRef.current?.pointerId === e.pointerId) {
      e.stopPropagation();
      joyOriginRef.current = null;
      setJoyKnob({ x: 0, y: 0, active: false, sprintLock: false });
      actionsRef.current?.setJoystickVector(0, 0, false);
    }
  };

  const handleMainFireDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    fireDragOriginRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    actionsRef.current?.setVirtualFire(true);
  };

  const handleMainFireMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const prev = fireDragOriginRef.current;
    if (!prev || prev.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    fireDragOriginRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    actionsRef.current?.dragAimDelta(dx * 1.15, dy * 1.35);
  };

  const handleMainFireUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (fireDragOriginRef.current?.pointerId === e.pointerId) {
      e.stopPropagation();
      fireDragOriginRef.current = null;
      actionsRef.current?.setVirtualFire(false);
    }
  };

  // --- Custom HUD Drag Handler (Works for ALL 14 Free Fire Controls) ---
  const hudDragRef = useRef<{
    id: HudControlId;
    pointerId: number;
    startX: number;
    startY: number;
    origXPct: number;
    origYPct: number;
  } | null>(null);

  const openCustomHudEditor = () => {
    setShowPauseModal(false);
    setDraftLayout(
      (Object.keys(hudLayout) as HudControlId[]).reduce((acc, k) => {
        acc[k] = { ...hudLayout[k] };
        return acc;
      }, {} as HudLayoutMap)
    );
    setEditingHud(true);
  };

  const handleHudSlotPointerDown = (
    id: HudControlId,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (!editingHud) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelectedHudId(id);
    hudDragRef.current = {
      id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origXPct: draftLayout[id].xPct,
      origYPct: draftLayout[id].yPct,
    };
  };

  const handleHudSlotPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = hudDragRef.current;
    const root = rootRef.current;
    if (!editingHud || !drag || !root || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const rect = root.getBoundingClientRect();
    const dxPct = ((e.clientX - drag.startX) / Math.max(1, rect.width)) * 100;
    const dyPct = ((e.clientY - drag.startY) / Math.max(1, rect.height)) * 100;
    const nextX = Math.min(96, Math.max(4, drag.origXPct + dxPct));
    const nextY = Math.min(95, Math.max(5, drag.origYPct + dyPct));
    setDraftLayout((prev) => ({
      ...prev,
      [drag.id]: {
        ...prev[drag.id],
        xPct: Number(nextX.toFixed(1)),
        yPct: Number(nextY.toFixed(1)),
      },
    }));
  };

  const handleHudSlotPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (hudDragRef.current?.pointerId === e.pointerId) {
      hudDragRef.current = null;
    }
  };

  const activeLayout = editingHud ? draftLayout : hudLayout;
  const selectedHudItem = activeLayout[selectedHudId];
  const selectedHudLabel = HUD_CONTROL_LABELS[selectedHudId];

  const getSlotProps = (id: HudControlId) => {
    const cfg = activeLayout[id];
    const isSel = editingHud && selectedHudId === id;
    return {
      onPointerDown: editingHud ? (e: React.PointerEvent<HTMLDivElement>) => handleHudSlotPointerDown(id, e) : undefined,
      onPointerMove: editingHud ? handleHudSlotPointerMove : undefined,
      onPointerUp: editingHud ? handleHudSlotPointerUp : undefined,
      onPointerCancel: editingHud ? handleHudSlotPointerUp : undefined,
      style: {
        left: `${cfg.xPct}%`,
        top: `${cfg.yPct}%`,
        transform: `translate(-50%, -50%) scale(${cfg.scale})`,
        opacity: editingHud ? Math.max(0.42, cfg.opacity) : cfg.opacity,
      } as React.CSSProperties,
      className: `absolute z-20 ${
        editingHud
          ? `cursor-move touch-none rounded-xl ${
              isSel
                ? 'z-30 ring-2 ring-amber-400 ring-offset-2 ring-offset-[#0b0f14]'
                : 'hover:ring-1 hover:ring-white/50'
            }`
          : ''
      }`,
    };
  };

  return (
    <div ref={rootRef} className="relative h-screen w-screen overflow-hidden bg-[#0b0f14] select-none">
      {/* Isolated WebGL Container */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Alignment Grid while Editing Custom HUD */}
      {editingHud && (
        <div
          className="pointer-events-none absolute inset-0 z-10 bg-black/35"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.14) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
      )}

      {/* AWM 8x / Rifle Scope Vignette Overlay */}
      {!editingHud && hudState.ads && hudState.weapon === 'awm' && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="h-[74vh] w-[74vh] rounded-full border-4 border-black shadow-[0_0_0_9999px_rgba(0,0,0,0.88)]">
            <div className="relative h-full w-full">
              <div className="absolute top-1/2 left-0 right-0 h-px bg-black/90" />
              <div className="absolute top-0 bottom-0 left-1/2 w-px bg-black/90" />
              <div className="absolute top-1/2 left-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500" />
            </div>
          </div>
        </div>
      )}

      {/* Damage Screen Vignette */}
      {hudState.damageFlash > 0.05 && (
        <div
          className="pointer-events-none absolute inset-0 border-8 border-red-500/70"
          style={{ opacity: Math.min(0.8, hudState.damageFlash) }}
        />
      )}

      {/* Floating 3D-Projected Free Fire Damage Numbers */}
      <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
        {dmgPopups.map((p) => (
          <div
            key={p.id}
            className={`absolute -translate-x-1/2 -translate-y-1/2 font-display font-black tracking-tight drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] ${
              p.headshot ? 'text-2xl text-red-500' : 'text-lg text-amber-300'
            }`}
            style={{ left: `${p.xPct}%`, top: `${p.yPct}%` }}
          >
            {p.headshot ? `-${p.damage} HEADSHOT!` : `-${p.damage}`}
          </div>
        ))}
      </div>

      {/* Free Fire Kill Streak / First Blood Banner */}
      {streakBanner && !editingHud && (
        <div className="pointer-events-none absolute top-24 left-1/2 z-30 -translate-x-1/2 rounded-xl border border-amber-400/60 bg-gradient-to-r from-red-900/95 via-amber-700/95 to-red-900/95 px-6 py-2 text-center shadow-2xl">
          <div className="font-display text-xl font-black tracking-wider text-white">
            {streakBanner.text}
          </div>
          <div className="text-[11px] font-semibold text-amber-200">{streakBanner.sub}</div>
        </div>
      )}

      {/* Medkit Casting Bar */}
      {hudState.healingProgress > 0 && !editingHud && (
        <div className="pointer-events-none absolute bottom-32 left-1/2 z-20 w-52 -translate-x-1/2 rounded-xl border border-emerald-400/50 bg-[#0b0f14]/92 px-3 py-2 text-center">
          <div className="text-[11px] font-bold text-emerald-300">Using Medkit...</div>
          <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-emerald-400 transition-all duration-75"
              style={{ width: `${Math.round(hudState.healingProgress * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Center Free Fire Tactical Crosshair (Turns RED on Default Aim Target Lock!) */}
      {!editingHud && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="relative flex items-center justify-center">
            <div
              className={`h-7 w-7 rounded-full border-2 transition-transform duration-75 ${
                hudState.targetLocked
                  ? 'scale-90 border-red-500'
                  : hudState.ads
                    ? 'scale-75 border-amber-400'
                    : 'scale-100 border-white/80'
              }`}
            />
            <div
              className={`absolute h-1.5 w-1.5 rounded-full ${
                hudState.targetLocked ? 'bg-red-500' : 'bg-amber-400'
              }`}
            />
            {hudState.hitmarker !== 'none' && (
              <div
                className={`absolute h-8 w-8 rotate-45 border-2 ${
                  hudState.hitmarker === 'head' ? 'border-amber-400' : 'border-red-500'
                }`}
              />
            )}
          </div>
        </div>
      )}

      {/* Top-Center Free Fire Round Scoreboard (First to 3 or 4 Rounds) */}
      {!editingHud && hudState.roomStatus !== 'waiting' && (
        <div className="pointer-events-none absolute top-3 left-1/2 z-20 -translate-x-1/2 flex items-center gap-3 rounded-xl border border-amber-400/35 bg-[#0b0f14]/90 px-4 py-1.5 shadow-lg">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-cyan-300">YOU</span>
            <span className="font-mono-num rounded bg-cyan-500/20 px-2 py-0.5 text-sm font-black text-cyan-200">
              {hudState.myRounds}
            </span>
          </div>
          <div className="text-center">
            <div className="font-display text-xs font-bold text-amber-400">
              ROUND {hudState.currentRound}
            </div>
            <div className="text-[9px] text-slate-400">
              First to {hudState.roundsToWin}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-mono-num rounded bg-red-500/20 px-2 py-0.5 text-sm font-black text-red-200">
              {hudState.oppRounds}
            </span>
            <span className="text-[11px] font-bold text-red-300">OPP</span>
          </div>
        </div>
      )}

      {/* Round Break Transition Overlay */}
      {!editingHud && hudState.roundStatus === 'round_break' && hudState.roomStatus === 'active' && (
        <div className="pointer-events-none absolute inset-x-0 top-1/3 z-30 flex justify-center px-4">
          <div className="rounded-2xl border border-amber-400/60 bg-[#0b0f14]/92 px-8 py-4 text-center shadow-2xl">
            <div className="font-display text-2xl font-black text-amber-400">
              ROUND {hudState.currentRound} COMPLETE
            </div>
            <div className="mt-1 text-sm font-semibold text-white">
              Winner: {hudState.roundWinnerName || 'Operator'}
            </div>
            <div className="mt-1 text-xs text-cyan-300">
              Score {hudState.myRounds} - {hudState.oppRounds} · Preparing Round {hudState.currentRound + 1}...
            </div>
          </div>
        </div>
      )}

      {/* Top-Left Match, Zone & Minimap */}
      <div className="pointer-events-none absolute top-3 left-3 z-10 flex items-start gap-2.5">
        <div className="overflow-hidden rounded-lg border border-white/20 bg-[#0b0f14]/90 p-1">
          <canvas ref={minimapRef} width={114} height={114} className="block rounded" />
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-3 rounded-lg border border-white/15 bg-[#0b0f14]/90 px-3 py-2 text-xs">
            <div>
              <div className="font-display text-sm font-bold text-amber-400">{route.nameNp}</div>
              <div className="font-mono-num text-[11px] text-slate-300">
                Room {roomCode} · Alive {hudState.aliveCount}/{hudState.totalPlayers} · Kills {hudState.kills}
              </div>
            </div>
            <div className="h-7 w-px bg-white/15" />
            <div className="font-mono-num text-right">
              <div className="text-[11px] text-cyan-400">Zone P{hudState.zonePhase}</div>
              <div className="text-xs font-semibold text-white">{hudState.zoneRadius}m</div>
            </div>
          </div>

          {hudState.outsideZone && (
            <div className="rounded-md border border-red-500/50 bg-red-950/90 px-3 py-1 text-xs font-semibold text-red-200">
              Outside Safe Zone! Move toward Nepal Route center.
            </div>
          )}

          {hudState.glooPreview && (
            <div className="rounded-md border border-cyan-400/60 bg-cyan-950/90 px-3 py-1 text-xs font-semibold text-cyan-200">
              Gloo Wall Aiming Active — Release [G] or Click to Place Shield!
            </div>
          )}
        </div>
      </div>

      {/* Top-Right Compact Utility Controls (Custom HUD, FPS Aim Lock, Audio, Menu) + Kill Feed */}
      {!editingHud && (
        <div className="absolute top-3 right-3 z-20 flex flex-col items-end gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => actionsRef.current?.togglePointerLock()}
              className={`flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold ${
                hudState.pointerLocked
                  ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                  : 'border-white/15 bg-[#0b0f14]/90 text-slate-200 hover:border-amber-400'
              }`}
              title="Toggle FPS Mouse Look [L]"
            >
              {hudState.pointerLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">[L] Aim</span>
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={openCustomHudEditor}
              className="flex h-9 items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-[#0b0f14]/90 px-2.5 text-xs font-semibold text-cyan-300 hover:border-cyan-400"
              title="Customize & Drag Buttons Anywhere"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Custom HUD</span>
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => actionsRef.current?.toggleMute()}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-[#0b0f14]/90 text-slate-200 hover:border-amber-400"
              title={hudState.muted ? 'Unmute Audio' : 'Mute Audio'}
            >
              {hudState.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setShowPauseModal(true)}
              className="flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-[#0b0f14]/90 px-2.5 text-xs font-medium text-slate-200 hover:border-red-400"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Menu</span>
            </button>
          </div>

          <div className="pointer-events-none flex flex-col items-end gap-1">
            {killFeed.map((entry) => (
              <div
                key={entry.id}
                className="rounded border border-white/10 bg-[#0b0f14]/88 px-2.5 py-1 text-[11px] text-slate-200"
              >
                <span className="font-semibold text-amber-400">{entry.killerName}</span>
                <span className="mx-1.5 text-slate-400">
                  {entry.weapon === 'grenade'
                    ? 'Grenaded'
                    : entry.headshot
                      ? 'Headshot'
                      : 'Eliminated'}
                </span>
                <span className="font-semibold text-red-400">{entry.victimName}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Waiting Room Banner */}
      {hudState.roomStatus === 'waiting' && !editingHud && (
        <div className="absolute top-20 left-1/2 z-20 -translate-x-1/2 rounded-xl border border-amber-500/40 bg-[#0b0f14]/95 px-5 py-3 text-center shadow-2xl">
          <div className="font-display text-sm font-bold text-amber-400">
            {wsConnected
              ? `Waiting for Opponent · Room ${roomCode}`
              : 'Connecting to battle server...'}
          </div>
          <div className="mt-2 flex items-center justify-center gap-2">
            <span className="font-mono-num rounded-lg border border-white/15 bg-white/5 px-3 py-1 text-xs font-bold text-white">
              {roomCode}
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(roomCode);
                setCopiedCode(true);
                window.setTimeout(() => setCopiedCode(false), 1800);
              }}
              className="flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
            </button>
          </div>
          {hudState.totalPlayers >= 2 && (
            <button
              type="button"
              onClick={() => actionsRef.current?.startMatchNow()}
              className="mt-2.5 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
            >
              Start Match Now
            </button>
          )}
        </div>
      )}

      {/* ========================================================================
          14 INDIVIDUALLY CUSTOMIZABLE & DRAGGABLE FREE FIRE CONTROLS
          ======================================================================== */}

      {/* 1. Weapon Slots */}
      <div {...getSlotProps('weapons')}>
        <div className={`flex items-center gap-1 rounded-xl border border-white/15 bg-[#0b0f14]/90 p-1.5 ${editingHud ? 'pointer-events-none' : ''}`}>
          {(['ak47', 'mp40', 'awm', 'm1887', 'pan'] as WeaponId[]).map((wId, idx) => {
            const active = hudState.weapon === wId;
            const spec = WEAPONS[wId];
            return (
              <button
                key={wId}
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => actionsRef.current?.switchWeapon(wId)}
                className={`rounded-lg border px-2 py-1 text-left transition-colors ${
                  active
                    ? 'border-amber-400 bg-amber-500/20 text-white'
                    : 'border-transparent bg-white/5 text-slate-400 hover:text-white'
                }`}
              >
                <div className="text-[10px] font-bold text-amber-400">
                  [{idx + 1}] {spec.labelNp}
                </div>
                <div className="font-mono-num text-[11px] font-bold">
                  {wId === 'pan'
                    ? 'MELEE'
                    : active
                      ? hudState.reloading
                        ? 'RELOAD...'
                        : `${hudState.ammo}/${hudState.reserveAmmo}`
                      : spec.name.split(' ')[0]}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Virtual Movement Joystick */}
      <div {...getSlotProps('joystick')}>
        <div
          onPointerDown={editingHud ? undefined : handleJoyPointerDown}
          onPointerMove={editingHud ? undefined : handleJoyPointerMove}
          onPointerUp={editingHud ? undefined : handleJoyPointerUp}
          onPointerCancel={editingHud ? undefined : handleJoyPointerUp}
          className={`relative flex h-28 w-28 touch-none items-center justify-center rounded-full border-2 ${
            editingHud ? 'pointer-events-none' : ''
          } ${
            joyKnob.sprintLock || hudState.autoSprint
              ? 'border-amber-400 bg-amber-500/15'
              : 'border-white/25 bg-[#0b0f14]/75'
          }`}
          title="Drag to Move · Drag High to Auto-Sprint"
        >
          <div className="pointer-events-none absolute -top-2.5 rounded bg-[#0b0f14] px-1.5 text-[9px] font-bold text-amber-400">
            {joyKnob.sprintLock || hudState.autoSprint ? 'SPRINT' : 'MOVE'}
          </div>
          <div
            className="pointer-events-none h-11 w-11 rounded-full border-2 border-white/60 bg-white/25"
            style={{ transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)` }}
          />
        </div>
      </div>

      {/* 3. Left Fire Button */}
      <div {...getSlotProps('leftFire')}>
        <button
          type="button"
          onPointerDown={(e) => {
            if (editingHud) return;
            e.stopPropagation();
            actionsRef.current?.setVirtualFire(true);
          }}
          onPointerUp={(e) => {
            if (editingHud) return;
            e.stopPropagation();
            actionsRef.current?.setVirtualFire(false);
          }}
          onPointerLeave={() => {
            if (!editingHud) actionsRef.current?.setVirtualFire(false);
          }}
          className={`flex h-11 w-11 items-center justify-center rounded-full border-2 border-amber-400/70 bg-amber-500/20 text-amber-300 active:scale-95 active:bg-amber-500/40 ${
            editingHud ? 'pointer-events-none' : ''
          }`}
          title="Left Fire Button"
        >
          <Crosshair className="h-5 w-5" />
        </button>
      </div>

      {/* 4. Gloo Wall Button */}
      <div {...getSlotProps('gloo')}>
        <button
          type="button"
          onPointerDown={(e) => {
            if (editingHud) return;
            e.stopPropagation();
            actionsRef.current?.setGlooPreview(true);
          }}
          onPointerUp={(e) => {
            if (editingHud) return;
            e.stopPropagation();
            actionsRef.current?.deployGloo();
          }}
          className={`flex h-12 items-center gap-2 whitespace-nowrap rounded-xl border px-3 text-xs font-bold transition-colors ${
            editingHud ? 'pointer-events-none' : ''
          } ${
            hudState.glooPreview
              ? 'border-cyan-300 bg-cyan-500/35 text-white'
              : 'border-cyan-500/50 bg-[#0b0f14]/90 text-cyan-300 hover:bg-cyan-950/70'
          }`}
          title="Tap or Hold [G] to Aim & Place Gloo Wall"
        >
          <Zap className="h-4 w-4" />
          <span>[G] Gloo ({hudState.glooWalls})</span>
        </button>
      </div>

      {/* 5. Medkit Button */}
      <div {...getSlotProps('medkit')}>
        <button
          type="button"
          onPointerDown={(e) => {
            if (!editingHud) e.stopPropagation();
          }}
          onClick={() => !editingHud && actionsRef.current?.useMedkit()}
          className={`flex h-11 items-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-500/45 bg-[#0b0f14]/90 px-3 text-xs font-semibold text-emerald-300 hover:bg-emerald-950/70 ${
            editingHud ? 'pointer-events-none' : ''
          }`}
        >
          <Heart className="h-4 w-4" />
          <span>[H] {hudState.medkits}</span>
        </button>
      </div>

      {/* 6. Frag Grenade Button */}
      <div {...getSlotProps('grenade')}>
        <button
          type="button"
          onPointerDown={(e) => {
            if (!editingHud) e.stopPropagation();
          }}
          onClick={() => !editingHud && actionsRef.current?.throwGrenade()}
          className={`flex h-11 items-center gap-1.5 whitespace-nowrap rounded-xl border border-orange-500/45 bg-[#0b0f14]/90 px-3 text-xs font-semibold text-orange-300 hover:bg-orange-950/70 ${
            editingHud ? 'pointer-events-none' : ''
          }`}
          title="Throw Frag Grenade [V]"
        >
          <Flame className="h-4 w-4" />
          <span>[V] {hudState.grenades}</span>
        </button>
      </div>

      {/* 7. EP / HP / Vest Survival Bar */}
      <div {...getSlotProps('vitals')}>
        <div className={`w-64 rounded-xl border border-white/15 bg-[#0b0f14]/90 p-2.5 ${editingHud ? 'pointer-events-none' : ''}`}>
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-bold text-amber-400">EP {hudState.ep}/100</span>
            <span className="font-mono-num text-cyan-400">
              <Shield className="mr-1 inline h-3 w-3" />
              Vest {hudState.armor}/100
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-amber-400 transition-all duration-150"
              style={{ width: `${hudState.ep}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-xs">
            <span className="font-bold text-emerald-400">HP</span>
            <span className="font-mono-num font-bold text-white">
              {hudState.hp}/{hudState.maxHp}
            </span>
          </div>
          <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-emerald-500 transition-all duration-100"
              style={{ width: `${(hudState.hp / hudState.maxHp) * 100}%` }}
            />
          </div>
        </div>
      </div>

      {/* 8. Auto-Sprint Button */}
      <div {...getSlotProps('sprint')}>
        <button
          type="button"
          onPointerDown={(e) => {
            if (!editingHud) e.stopPropagation();
          }}
          onClick={() => !editingHud && actionsRef.current?.toggleAutoSprint()}
          className={`flex h-11 w-11 items-center justify-center rounded-full border text-[10px] font-bold ${
            editingHud ? 'pointer-events-none' : ''
          } ${
            hudState.autoSprint
              ? 'border-amber-400 bg-amber-500/30 text-amber-200'
              : 'border-white/20 bg-[#0b0f14]/88 text-slate-300'
          }`}
          title="Auto-Sprint [X]"
        >
          RUN
        </button>
      </div>

      {/* 9. Scope / ADS Button */}
      <div {...getSlotProps('scope')}>
        <button
          type="button"
          onPointerDown={(e) => {
            if (!editingHud) e.stopPropagation();
          }}
          onClick={() => !editingHud && actionsRef.current?.toggleAds()}
          className={`flex h-11 w-11 items-center justify-center rounded-full border text-[10px] font-bold ${
            editingHud ? 'pointer-events-none' : ''
          } ${
            hudState.ads
              ? 'border-amber-400 bg-amber-500/30 text-amber-200'
              : 'border-white/20 bg-[#0b0f14]/88 text-slate-300'
          }`}
          title="Scope / ADS [Right-Click / Q]"
        >
          SCOPE
        </button>
      </div>

      {/* 10. Crouch Button */}
      <div {...getSlotProps('crouch')}>
        <button
          type="button"
          onPointerDown={(e) => {
            if (!editingHud) e.stopPropagation();
          }}
          onClick={() => !editingHud && actionsRef.current?.toggleCrouch()}
          className={`flex h-11 w-11 items-center justify-center rounded-full border text-[10px] font-bold ${
            editingHud ? 'pointer-events-none' : ''
          } ${
            hudState.stance === 'crouch'
              ? 'border-cyan-400 bg-cyan-500/30 text-cyan-200'
              : 'border-white/20 bg-[#0b0f14]/88 text-slate-300'
          }`}
          title="Crouch / Sit-Up Gloo [C]"
        >
          <ArrowDown className="h-4 w-4" />
        </button>
      </div>

      {/* 11. Prone Button */}
      <div {...getSlotProps('prone')}>
        <button
          type="button"
          onPointerDown={(e) => {
            if (!editingHud) e.stopPropagation();
          }}
          onClick={() => !editingHud && actionsRef.current?.toggleProne()}
          className={`flex h-11 w-11 items-center justify-center rounded-full border text-[10px] font-bold ${
            editingHud ? 'pointer-events-none' : ''
          } ${
            hudState.stance === 'prone'
              ? 'border-cyan-400 bg-cyan-500/30 text-cyan-200'
              : 'border-white/20 bg-[#0b0f14]/88 text-slate-300'
          }`}
          title="Prone / Crawl [Z]"
        >
          PRONE
        </button>
      </div>

      {/* 12. Reload Button */}
      <div {...getSlotProps('reload')}>
        <button
          type="button"
          onPointerDown={(e) => {
            if (!editingHud) e.stopPropagation();
          }}
          onClick={() => !editingHud && actionsRef.current?.reload()}
          className={`flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-[#0b0f14]/88 text-slate-200 hover:border-amber-400 ${
            editingHud ? 'pointer-events-none' : ''
          }`}
          title="Reload [R]"
        >
          <RotateCw className="h-4 w-4" />
        </button>
      </div>

      {/* 13. Jump Button */}
      <div {...getSlotProps('jump')}>
        <button
          type="button"
          onPointerDown={(e) => {
            if (!editingHud) e.stopPropagation();
          }}
          onClick={() => !editingHud && actionsRef.current?.jump()}
          className={`flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-[#0b0f14]/88 text-slate-200 hover:border-amber-400 ${
            editingHud ? 'pointer-events-none' : ''
          }`}
          title="Jump [Space]"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      </div>

      {/* 14. Main Drag-Headshot Fire Button */}
      <div {...getSlotProps('mainFire')}>
        <button
          type="button"
          onPointerDown={editingHud ? undefined : handleMainFireDown}
          onPointerMove={editingHud ? undefined : handleMainFireMove}
          onPointerUp={editingHud ? undefined : handleMainFireUp}
          onPointerCancel={editingHud ? undefined : handleMainFireUp}
          className={`flex h-20 w-20 touch-none flex-col items-center justify-center rounded-full border-2 border-amber-300 bg-gradient-to-br from-amber-500 to-red-600 text-white shadow-xl shadow-red-900/40 active:scale-95 ${
            editingHud ? 'pointer-events-none' : ''
          }`}
          title="Hold to Fire · Drag Up for Headshot!"
        >
          <Crosshair className="h-7 w-7" />
          <span className="mt-0.5 text-[10px] font-black tracking-wide">FIRE</span>
        </button>
      </div>

      {/* Custom HUD Inspector Toolbar (Size, Opacity, Reset, Save) */}
      {editingHud && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className={`absolute left-1/2 z-40 flex w-[95vw] max-w-3xl -translate-x-1/2 flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/50 bg-[#121820]/95 px-4 py-3 shadow-2xl ${
            hudToolbarBottom ? 'bottom-4' : 'top-4'
          }`}
        >
          <div>
            <div className="font-display text-sm font-bold text-amber-400">
              Custom HUD: {selectedHudLabel.en} ({selectedHudLabel.np})
            </div>
            <div className="text-[11px] text-slate-400">
              Drag any button anywhere · Adjust Size & Opacity
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-200">
            <label className="flex items-center gap-2">
              <span>Size {Math.round(selectedHudItem.scale * 100)}%</span>
              <input
                type="range"
                min={0.65}
                max={1.65}
                step={0.05}
                value={selectedHudItem.scale}
                onChange={(e) =>
                  setDraftLayout((prev) => ({
                    ...prev,
                    [selectedHudId]: {
                      ...prev[selectedHudId],
                      scale: Number(e.target.value),
                    },
                  }))
                }
                className="w-24 accent-amber-400"
              />
            </label>
            <label className="flex items-center gap-2">
              <span>Opacity {Math.round(selectedHudItem.opacity * 100)}%</span>
              <input
                type="range"
                min={0.35}
                max={1.0}
                step={0.05}
                value={selectedHudItem.opacity}
                onChange={(e) =>
                  setDraftLayout((prev) => ({
                    ...prev,
                    [selectedHudId]: {
                      ...prev[selectedHudId],
                      opacity: Number(e.target.value),
                    },
                  }))
                }
                className="w-24 accent-cyan-400"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setHudToolbarBottom((b) => !b)}
              className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-slate-200 hover:border-amber-400"
              title="Move toolbar top/bottom"
            >
              <MoveVertical className="h-3.5 w-3.5" />
              <span>{hudToolbarBottom ? 'Top' : 'Bottom'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setDraftLayout((prev) => ({
                  ...prev,
                  [selectedHudId]: { ...DEFAULT_HUD_LAYOUT[selectedHudId] },
                }))
              }
              className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-slate-200 hover:border-cyan-400"
            >
              Reset 1
            </button>
            <button
              type="button"
              onClick={() => setDraftLayout(cloneDefaultHudLayout())}
              className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-slate-200 hover:border-red-400"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset All</span>
            </button>
            <button
              type="button"
              onClick={() => setEditingHud(false)}
              className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
              <span>Cancel</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setHudLayout(draftLayout);
                saveHudLayout(profile.uid, draftLayout);
                setEditingHud(false);
              }}
              className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save HUD</span>
            </button>
          </div>
        </div>
      )}

      {/* Pause / Leave Modal */}
      {showPauseModal && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#121820] p-6 text-center shadow-2xl">
            <Crosshair className="mx-auto h-9 w-9 text-amber-400" />
            <h2 className="mt-3 font-display text-xl font-bold text-white">Battle Paused</h2>
            <p className="mt-1 text-xs text-slate-400">
              {route.name} · Room {roomCode}
            </p>
            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => setShowPauseModal(false)}
                className="w-full rounded-xl bg-amber-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400"
              >
                Resume Game
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPauseModal(false);
                  actionsRef.current?.restartMatch();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500/15 py-2.5 text-sm font-semibold text-amber-200 hover:bg-amber-500/25"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Restart Series (Round 1)</span>
              </button>
              <button
                type="button"
                onClick={openCustomHudEditor}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/15 py-2.5 text-sm font-semibold text-cyan-200 hover:bg-cyan-500/25"
              >
                <SlidersHorizontal className="h-4 w-4" />
                <span>Customize HUD Buttons</span>
              </button>
              <button
                type="button"
                onClick={onExitArena}
                className="w-full rounded-xl border border-red-500/40 bg-red-950/50 py-2.5 text-sm font-semibold text-red-200 hover:bg-red-900/60"
              >
                Return to Lobby
              </button>
            </div>
            <p className="mt-4 text-[11px] text-slate-400">
              Drag screen anywhere = Camera Angle · FIRE / Left-Fire / [F] = Shoot · [L] = FPS Lock
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

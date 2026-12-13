import type { LootKind, NetLootItem, WeaponId } from '../types/game.ts';

export interface ArenaColliderBox {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  yMin: number;
  yMax: number;
  kind: 'wall' | 'sill' | 'crate' | 'rock' | 'bunker' | 'pagoda';
}

export interface HouseSpec {
  id: string;
  name: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  rotated: boolean;
  wallColor: number;
  roofColor: number;
}

export interface OutdoorCoverSpec {
  kind: 'pagoda' | 'bunker' | 'crate_stack' | 'boulder' | 'sandbag';
  x: number;
  z: number;
  rotY: number;
}

export const HOUSE_SPECS: HouseSpec[] = [
  {
    id: 'house_west_road',
    name: 'Swayambhu Stone House',
    x: -32,
    z: -8,
    width: 11.2,
    depth: 9.2,
    rotated: false,
    wallColor: 0xd6cfc2,
    roofColor: 0x991b1b,
  },
  {
    id: 'house_east_road',
    name: 'Thamel Brick Quarters',
    x: 32,
    z: 8,
    width: 11.2,
    depth: 9.2,
    rotated: false,
    wallColor: 0xc29b7c,
    roofColor: 0x1e3a8a,
  },
  {
    id: 'house_south_valley',
    name: 'Pokhara Lakeside Cottage',
    x: -14,
    z: 36,
    width: 11.2,
    depth: 9.2,
    rotated: true,
    wallColor: 0xe2e8f0,
    roofColor: 0x065f46,
  },
  {
    id: 'house_north_ridge',
    name: 'Nagarkot Ridge Teahouse',
    x: 14,
    z: -36,
    width: 11.2,
    depth: 9.2,
    rotated: true,
    wallColor: 0xd6bfa9,
    roofColor: 0x7c2d12,
  },
  {
    id: 'house_sw_compound',
    name: 'Basantapur Courtyard Home',
    x: -56,
    z: 34,
    width: 10.6,
    depth: 8.8,
    rotated: false,
    wallColor: 0xcbd5e1,
    roofColor: 0x92400e,
  },
  {
    id: 'house_ne_compound',
    name: 'Dhulikhel Watch House',
    x: 56,
    z: -34,
    width: 10.6,
    depth: 8.8,
    rotated: false,
    wallColor: 0xd1d5db,
    roofColor: 0x831843,
  },
];

export const OUTDOOR_COVERS: OutdoorCoverSpec[] = [
  // Pagoda Towers (Landmark Cover)
  { kind: 'pagoda', x: 0, z: -20, rotY: 0 },
  { kind: 'pagoda', x: -48, z: -20, rotY: 0 },
  { kind: 'pagoda', x: 48, z: 20, rotY: 0 },

  // Concrete Highway Bunkers
  { kind: 'bunker', x: -16, z: 12, rotY: 0 },
  { kind: 'bunker', x: 16, z: -12, rotY: 0 },
  { kind: 'bunker', x: -6, z: 14, rotY: Math.PI / 2 },
  { kind: 'bunker', x: 6, z: -4, rotY: Math.PI / 2 },
  { kind: 'bunker', x: -10, z: -50, rotY: 0 },
  { kind: 'bunker', x: 10, z: 50, rotY: 0 },
  { kind: 'bunker', x: -60, z: 6, rotY: Math.PI / 2 },
  { kind: 'bunker', x: 60, z: -6, rotY: Math.PI / 2 },

  // Wooden Supply Crate Stacks (Tight Hiding Corners)
  { kind: 'crate_stack', x: -21, z: -4, rotY: 0 },
  { kind: 'crate_stack', x: 21, z: 4, rotY: 0 },
  { kind: 'crate_stack', x: -28, z: 22, rotY: 0 },
  { kind: 'crate_stack', x: 28, z: -22, rotY: 0 },
  { kind: 'crate_stack', x: -42, z: 14, rotY: 0 },
  { kind: 'crate_stack', x: 42, z: -14, rotY: 0 },
  { kind: 'crate_stack', x: 0, z: 24, rotY: 0 },
  { kind: 'crate_stack', x: 0, z: -40, rotY: 0 },
  { kind: 'crate_stack', x: -38, z: -38, rotY: 0 },
  { kind: 'crate_stack', x: 38, z: 38, rotY: 0 },

  // Himalayan Boulder Clusters (Natural Ambush Rocks)
  { kind: 'boulder', x: -12, z: -28, rotY: 0.4 },
  { kind: 'boulder', x: 12, z: 28, rotY: 1.1 },
  { kind: 'boulder', x: -50, z: 50, rotY: 0.7 },
  { kind: 'boulder', x: 50, z: -50, rotY: 2.1 },
  { kind: 'boulder', x: -70, z: -6, rotY: 0.2 },
  { kind: 'boulder', x: 70, z: 6, rotY: 1.4 },
  { kind: 'boulder', x: -24, z: 56, rotY: 0.9 },
  { kind: 'boulder', x: 24, z: -56, rotY: 1.8 },

  // Roadside Sandbag Trenches
  { kind: 'sandbag', x: 2, z: 8, rotY: 0 },
  { kind: 'sandbag', x: -2, z: -8, rotY: 0 },
  { kind: 'sandbag', x: -34, z: 42, rotY: Math.PI / 2 },
  { kind: 'sandbag', x: 34, z: -42, rotY: Math.PI / 2 },
];

export function buildHouseWallColliders(h: HouseSpec): ArenaColliderBox[] {
  const boxes: ArenaColliderBox[] = [];
  const wallT = 0.48;
  const halfT = wallT / 2;
  const W = h.rotated ? h.depth : h.width;
  const D = h.rotated ? h.width : h.depth;
  const halfW = W / 2;
  const halfD = D / 2;
  const doorHalf = 1.45; // 2.9m wide doorways for smooth walk-in/walk-out
  const winHalf = 1.3; // 2.6m wide window openings

  const wallH = 3.55;

  // North & South walls (each split into Left/Right segments leaving wide center doorway)
  const frontBackSegW = Math.max(1.2, (W - doorHalf * 2) / 2);
  const segOffsetX = doorHalf + frontBackSegW / 2;

  for (const zSign of [-1, 1]) {
    for (const xSign of [-1, 1]) {
      boxes.push({
        x: h.x + xSign * segOffsetX,
        z: h.z + zSign * (halfD - halfT),
        halfW: frontBackSegW / 2,
        halfD: halfT,
        yMin: 0,
        yMax: wallH,
        kind: 'wall',
      });
    }
    // Doorway overhead lintel (allows walking underneath, blocks high rays)
    boxes.push({
      x: h.x,
      z: h.z + zSign * (halfD - halfT),
      halfW: doorHalf,
      halfD: halfT,
      yMin: 2.55,
      yMax: wallH,
      kind: 'wall',
    });
  }

  // West & East walls (each has solid corner piers + waist-high window sill!)
  const sidePierD = Math.max(1.0, (D - winHalf * 2) / 2);
  const sideOffsetZ = winHalf + sidePierD / 2;
  for (const xSign of [-1, 1]) {
    for (const zSign of [-1, 1]) {
      boxes.push({
        x: h.x + xSign * (halfW - halfT),
        z: h.z + zSign * sideOffsetZ,
        halfW: halfT,
        halfD: sidePierD / 2,
        yMin: 0,
        yMax: wallH,
        kind: 'wall',
      });
    }
    // Waist-high window sill (1.05m tall — crouch to hide completely behind it!)
    boxes.push({
      x: h.x + xSign * (halfW - halfT),
      z: h.z,
      halfW: halfT,
      halfD: winHalf,
      yMin: 0,
      yMax: 1.05,
      kind: 'sill',
    });
    // Window upper header
    boxes.push({
      x: h.x + xSign * (halfW - halfT),
      z: h.z,
      halfW: halfT,
      halfD: winHalf,
      yMin: 2.38,
      yMax: wallH,
      kind: 'wall',
    });
  }

  // Interior Partition Wall (Hiding spot INSIDE the house!)
  if (h.rotated) {
    boxes.push({
      x: h.x - 0.85,
      z: h.z,
      halfW: 0.24,
      halfD: halfD * 0.44,
      yMin: 0,
      yMax: 3.1,
      kind: 'wall',
    });
    // Interior Crate Cover inside opposite corner
    boxes.push({
      x: h.x + halfW * 0.44,
      z: h.z - halfD * 0.42,
      halfW: 0.72,
      halfD: 0.72,
      yMin: 0,
      yMax: 1.45,
      kind: 'crate',
    });
    boxes.push({
      x: h.x - halfW * 0.46,
      z: h.z + halfD * 0.44,
      halfW: 0.68,
      halfD: 0.68,
      yMin: 0,
      yMax: 1.3,
      kind: 'crate',
    });
  } else {
    boxes.push({
      x: h.x,
      z: h.z - 0.75,
      halfW: halfW * 0.44,
      halfD: 0.24,
      yMin: 0,
      yMax: 3.1,
      kind: 'wall',
    });
    // Interior Crate Covers inside room corners
    boxes.push({
      x: h.x - halfW * 0.45,
      z: h.z + halfD * 0.42,
      halfW: 0.72,
      halfD: 0.72,
      yMin: 0,
      yMax: 1.45,
      kind: 'crate',
    });
    boxes.push({
      x: h.x + halfW * 0.46,
      z: h.z - halfD * 0.44,
      halfW: 0.68,
      halfD: 0.68,
      yMin: 0,
      yMax: 1.3,
      kind: 'crate',
    });
  }

  return boxes;
}

export function buildOutdoorCoverCollider(c: OutdoorCoverSpec): ArenaColliderBox {
  const isRot = Math.abs(Math.sin(c.rotY)) > 0.7;
  if (c.kind === 'pagoda') {
    return { x: c.x, z: c.z, halfW: 3.55, halfD: 3.55, yMin: 0, yMax: 6.2, kind: 'pagoda' };
  }
  if (c.kind === 'bunker') {
    return {
      x: c.x,
      z: c.z,
      halfW: isRot ? 0.85 : 2.5,
      halfD: isRot ? 2.5 : 0.85,
      yMin: 0,
      yMax: 1.9,
      kind: 'bunker',
    };
  }
  if (c.kind === 'crate_stack') {
    return { x: c.x, z: c.z, halfW: 1.45, halfD: 1.35, yMin: 0, yMax: 2.05, kind: 'crate' };
  }
  if (c.kind === 'boulder') {
    return { x: c.x, z: c.z, halfW: 1.95, halfD: 1.85, yMin: 0, yMax: 2.2, kind: 'rock' };
  }
  return {
    x: c.x,
    z: c.z,
    halfW: isRot ? 0.65 : 2.15,
    halfD: isRot ? 2.15 : 0.65,
    yMin: 0,
    yMax: 1.15,
    kind: 'bunker',
  };
}

export const ARENA_COLLIDERS: ArenaColliderBox[] = [
  ...HOUSE_SPECS.flatMap(buildHouseWallColliders),
  ...OUTDOOR_COVERS.map(buildOutdoorCoverCollider),
];

export function rayHitsArenaColliders(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  colliders: ArenaColliderBox[] = ARENA_COLLIDERS
): number | null {
  let closest: number | null = null;
  for (const box of colliders) {
    const minX = box.x - box.halfW;
    const maxX = box.x + box.halfW;
    const minY = box.yMin;
    const maxY = box.yMax;
    const minZ = box.z - box.halfD;
    const maxZ = box.z + box.halfD;

    let tMin = 0;
    let tMax = closest !== null ? closest : maxDist;

    const axes: Array<[number, number, number, number]> = [
      [ox, dx, minX, maxX],
      [oy, dy, minY, maxY],
      [oz, dz, minZ, maxZ],
    ];
    let hit = true;
    for (const [o, d, bMin, bMax] of axes) {
      if (Math.abs(d) < 1e-6) {
        if (o < bMin || o > bMax) {
          hit = false;
          break;
        }
      } else {
        let t1 = (bMin - o) / d;
        let t2 = (bMax - o) / d;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) {
          hit = false;
          break;
        }
      }
    }
    if (hit && tMin > 0.08 && tMin <= (closest ?? maxDist)) {
      closest = tMin;
    }
  }
  return closest;
}

export function resolveObstacleMovement(
  prevX: number,
  prevZ: number,
  nextX: number,
  nextZ: number,
  radius = 0.55,
  colliders: ArenaColliderBox[] = ARENA_COLLIDERS
): { x: number; z: number } {
  let rx = nextX;
  let rz = nextZ;
  for (const ob of colliders) {
    // Overhead lintels / upper window headers (yMin > 1.9) do NOT block walking underneath!
    if (ob.yMin >= 1.9) continue;
    if (Math.abs(rx - ob.x) < ob.halfW + radius && Math.abs(prevZ - ob.z) < ob.halfD + radius) {
      rx = prevX;
    }
    if (Math.abs(prevX - ob.x) < ob.halfW + radius && Math.abs(rz - ob.z) < ob.halfD + radius) {
      rz = prevZ;
    }
  }
  return { x: rx, z: rz };
}

export function createArenaLoot(): NetLootItem[] {
  const spots: Array<{ kind: LootKind; x: number; z: number }> = [
    // Inside Houses: Guns, Ammo, Medkits & Gloo!
    { kind: 'ak47', x: -34.2, z: -10.1 },
    { kind: 'ammo', x: -29.8, z: -5.8 },
    { kind: 'medkit', x: -32.2, z: -5.4 },

    { kind: 'mp40', x: 29.8, z: 10.2 },
    { kind: 'ammo', x: 34.4, z: 5.8 },
    { kind: 'armor', x: 32.0, z: 5.4 },

    { kind: 'm1887', x: -11.8, z: 33.8 },
    { kind: 'ammo', x: -16.2, z: 38.2 },
    { kind: 'gloo', x: -11.5, z: 38.4 },

    { kind: 'awm', x: 16.2, z: -33.8 },
    { kind: 'ammo', x: 11.8, z: -38.2 },
    { kind: 'medkit', x: 11.6, z: -33.6 },

    { kind: 'mp40', x: -58.0, z: 36.2 },
    { kind: 'ammo', x: -54.0, z: 31.8 },
    { kind: 'grenade', x: -58.2, z: 31.8 },

    { kind: 'ak47', x: 58.0, z: -36.2 },
    { kind: 'ammo', x: 54.0, z: -31.8 },
    { kind: 'gloo', x: 58.2, z: -31.8 },

    // Scattered Guns, Ammo & Supplies along Route & Hiding Spots
    { kind: 'awm', x: 0, z: 0 },
    { kind: 'ammo', x: 3.5, z: -3.5 },
    { kind: 'm1887', x: -20, z: -1 },
    { kind: 'ammo', x: 20, z: 1 },
    { kind: 'mp40', x: -8, z: 46 },
    { kind: 'ak47', x: 8, z: -46 },
    { kind: 'ammo', x: -42, z: 10 },
    { kind: 'ammo', x: 42, z: -10 },
    { kind: 'ammo', x: -24, z: 24 },
    { kind: 'ammo', x: 24, z: -24 },
    { kind: 'medkit', x: -18, z: -28 },
    { kind: 'medkit', x: 18, z: 28 },
    { kind: 'gloo', x: -44, z: -12 },
    { kind: 'gloo', x: 44, z: 12 },
    { kind: 'armor', x: -30, z: 16 },
    { kind: 'armor', x: 30, z: -16 },
    { kind: 'grenade', x: -12, z: 18 },
    { kind: 'grenade', x: 12, z: -18 },
    { kind: 'mushroom', x: -14, z: -10 },
    { kind: 'mushroom', x: 14, z: 10 },
  ];

  return spots.map((s, i) => ({
    id: `loot_${i}`,
    kind: s.kind,
    x: s.x,
    z: s.z,
    active: true,
  }));
}

export const AI_BOT_CALLSIGNS = [
  'Gorkha Tiger (AI)',
  'Mustang Ghost (AI)',
  'Thamel Viper (AI)',
  'Everest Sniper (AI)',
  'Pokhara Falcon (AI)',
  'Annapurna Wolf (AI)',
  'Lukla Raider (AI)',
  'Bhaktapur Shadow (AI)',
  'Namche Hawk (AI)',
  'Chitwan Cobra (AI)',
];

export const AI_BOT_WEAPONS: WeaponId[] = ['ak47', 'mp40', 'm1887', 'awm'];

export function pickRandomAiProfiles(count: number): Array<{ uid: string; displayName: string; weapon: WeaponId }> {
  const pool = [...AI_BOT_CALLSIGNS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return Array.from({ length: count }, (_, idx) => ({
    uid: `ai_bot_${idx + 1}`,
    displayName: pool[idx % pool.length],
    weapon: AI_BOT_WEAPONS[Math.floor(Math.random() * AI_BOT_WEAPONS.length)],
  }));
}

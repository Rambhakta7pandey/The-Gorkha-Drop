import * as THREE from 'three';
import {
  buildHouseWallColliders,
  type ArenaColliderBox,
  type HouseSpec,
  type OutdoorCoverSpec,
} from '../data/arenaStructures';
import type { ArenaPoint, LootKind, WeaponId } from '../types/game';

export type ObstacleBox = ArenaColliderBox;

export interface OperatorRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  weaponGroup: THREE.Group;
  panGroup: THREE.Group;
  muzzleFlash: THREE.Mesh;
  visorMesh: THREE.Mesh;
  hitFlashTimer: number;
  bodyMaterials: THREE.MeshStandardMaterial[];
}

export function createAsphaltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#262b33';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const shade = 30 + Math.floor(Math.random() * 32);
    ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Center yellow dashed highway line
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(123, 18, 10, 86);
  ctx.fillRect(123, 146, 10, 86);

  // White shoulder stripes
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(10, 0, 5, 256);
  ctx.fillRect(241, 0, 5, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 24);
  return tex;
}

export function createTerrainTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#3f4d36';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 45 + Math.floor(Math.random() * 40);
    const g = 58 + Math.floor(Math.random() * 44);
    const b = 36 + Math.floor(Math.random() * 26);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, y, 3, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(18, 18);
  return tex;
}

export function createGlooTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#083344';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 3;
  for (let y = 0; y < 256; y += 32) {
    for (let x = 0; x < 256; x += 32) {
      ctx.strokeRect(x + 2, y + 2, 28, 28);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGlooWallMesh(glooMat: THREE.Material): THREE.Group {
  const grp = new THREE.Group();

  const centerPanel = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.55, 0.38), glooMat);
  centerPanel.position.set(0, 1.275, 0);
  centerPanel.castShadow = true;
  centerPanel.receiveShadow = true;

  const leftWing = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.35, 0.34), glooMat);
  leftWing.position.set(-1.62, 1.18, 0.24);
  leftWing.rotation.y = 0.42;
  leftWing.castShadow = true;
  leftWing.receiveShadow = true;

  const rightWing = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.35, 0.34), glooMat);
  rightWing.position.set(1.62, 1.18, 0.24);
  rightWing.rotation.y = -0.42;
  rightWing.castShadow = true;
  rightWing.receiveShadow = true;

  const crestMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
  const topCrest = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.44), crestMat);
  topCrest.position.set(0, 2.58, 0);

  grp.add(centerPanel, leftWing, rightWing, topCrest);
  return grp;
}

export function createGlooGhostMesh(): THREE.Group {
  const ghostMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.38,
    wireframe: false,
    depthWrite: false,
  });
  const grp = createGlooWallMesh(ghostMat);
  return grp;
}

export function createContactShadow(): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.65)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.025;
  return mesh;
}

export function createOperatorMesh(accentHex: number): OperatorRig {
  const group = new THREE.Group();
  const bodyMaterials: THREE.MeshStandardMaterial[] = [];

  const bootMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85, metalness: 0.1 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78, metalness: 0.05 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.55, metalness: 0.25 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.35, metalness: 0.45 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xd4a373, roughness: 0.7, metalness: 0.0 });
  const helmetMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.3, metalness: 0.6 });
  const visorMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.65,
    roughness: 0.15,
    metalness: 0.85,
  });
  const gunMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25, metalness: 0.85 });

  bodyMaterials.push(pantsMat, vestMat, accentMat, helmetMat);

  const bodyGroup = new THREE.Group();
  group.add(createContactShadow(), bodyGroup);

  // Legs (pivoted at hip y = 0.82)
  const makeLeg = (xOffset: number) => {
    const leg = new THREE.Group();
    leg.position.set(xOffset, 0.82, 0);
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.44, 0.24), pantsMat);
    thigh.position.y = -0.22;
    thigh.castShadow = true;
    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.34, 0.21), pantsMat);
    shin.position.y = -0.56;
    shin.castShadow = true;
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.14, 0.3), bootMat);
    boot.position.set(0, -0.75, -0.04);
    boot.castShadow = true;
    leg.add(thigh, shin, boot);
    return leg;
  };

  const leftLeg = makeLeg(-0.16);
  const rightLeg = makeLeg(0.16);
  bodyGroup.add(leftLeg, rightLeg);

  // Torso & Tactical Vest
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 0.34), vestMat);
  torso.position.y = 1.15;
  torso.castShadow = true;
  bodyGroup.add(torso);

  // Squad chest stripe & shoulder pads
  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.38), accentMat);
  chestPlate.position.set(0, 1.24, 0);
  bodyGroup.add(chestPlate);

  // Backpack
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.46, 0.22), pantsMat);
  pack.position.set(0, 1.18, 0.26);
  pack.castShadow = true;
  const packAccent = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, 0.24), accentMat);
  packAccent.position.set(0, 1.32, 0.26);
  bodyGroup.add(pack, packAccent);

  // Head & Helmet with glowing visor
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), skinMat);
  head.position.y = 1.62;
  head.castShadow = true;
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.23, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), helmetMat);
  helmet.position.y = 1.65;
  helmet.castShadow = true;
  const visorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.09, 0.14), visorMat);
  visorMesh.position.set(0, 1.63, -0.17);
  bodyGroup.add(head, helmet, visorMesh);

  // Arms
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.36, 1.38, 0);
  const lArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.16), pantsMat);
  lArmMesh.position.set(0, -0.18, -0.15);
  lArmMesh.rotation.x = Math.PI * 0.32;
  leftArm.add(lArmMesh);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.36, 1.38, 0);
  const rArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.16), pantsMat);
  rArmMesh.position.set(0, -0.18, -0.15);
  rArmMesh.rotation.x = Math.PI * 0.35;
  rightArm.add(rArmMesh);

  // Composite Multi-Part Weapon attached to rightArm
  const weaponGroup = new THREE.Group();
  weaponGroup.position.set(-0.14, -0.14, -0.42);
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.56), gunMat);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.42, 8), gunMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.03, -0.45);
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.22, 0.1), accentMat);
  mag.position.set(0, -0.14, -0.06);
  mag.rotation.x = 0.2;
  const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.18, 8), accentMat);
  scope.rotation.x = Math.PI / 2;
  scope.position.set(0, 0.1, -0.05);

  const muzzleFlash = new THREE.Mesh(
    new THREE.ConeGeometry(0.14, 0.35, 6),
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9 })
  );
  muzzleFlash.rotation.x = -Math.PI / 2;
  muzzleFlash.position.set(0, 0.03, -0.78);
  muzzleFlash.visible = false;

  weaponGroup.add(receiver, barrel, mag, scope, muzzleFlash);

  // Gorkha Pan Melee Weapon (Free Fire Sprint Pan!)
  const panGroup = new THREE.Group();
  panGroup.position.set(-0.08, -0.18, -0.38);
  const panHandle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.32), accentMat);
  panHandle.position.set(0, 0, 0.14);
  const panDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.05, 16), gunMat);
  panDisc.rotation.x = Math.PI / 2;
  panDisc.position.set(0, 0, -0.16);
  panGroup.add(panHandle, panDisc);
  panGroup.visible = false;

  rightArm.add(weaponGroup, panGroup);
  bodyGroup.add(leftArm, rightArm);

  return {
    group,
    bodyGroup,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    weaponGroup,
    panGroup,
    muzzleFlash,
    visorMesh,
    hitFlashTimer: 0,
    bodyMaterials,
  };
}

export function styleWeaponMesh(rig: OperatorRig, weapon: WeaponId) {
  if (weapon === 'pan') {
    rig.weaponGroup.visible = false;
    rig.panGroup.visible = true;
    return;
  }
  rig.weaponGroup.visible = true;
  rig.panGroup.visible = false;
  if (weapon === 'awm') {
    rig.weaponGroup.scale.set(1.05, 1.05, 1.38);
  } else if (weapon === 'mp40') {
    rig.weaponGroup.scale.set(0.92, 0.92, 0.72);
  } else if (weapon === 'm1887') {
    rig.weaponGroup.scale.set(1.22, 1.05, 0.88);
  } else {
    rig.weaponGroup.scale.set(1, 1, 1);
  }
}

export function createPagodaTower(x: number, z: number): { group: THREE.Group; collider: ObstacleBox } {
  const group = new THREE.Group();
  group.position.set(x, 0, z);

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.9, metalness: 0.05 });
  const timberMat = new THREE.MeshStandardMaterial({ color: 0x5c2c16, roughness: 0.72, metalness: 0.08 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.45, metalness: 0.2 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.2, metalness: 0.9 });

  // Plinth
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.2, 7.2), stoneMat);
  plinth.position.y = 0.6;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  // Core room
  const wall = new THREE.Mesh(new THREE.BoxGeometry(5.2, 3.6, 5.2), timberMat);
  wall.position.y = 3.0;
  wall.castShadow = true;
  wall.receiveShadow = true;
  group.add(wall);

  // Lower Pagoda Roof
  const roof1 = new THREE.Mesh(new THREE.ConeGeometry(5.4, 1.8, 4), roofMat);
  roof1.rotation.y = Math.PI / 4;
  roof1.position.y = 5.5;
  roof1.castShadow = true;
  group.add(roof1);

  // Upper tier
  const upperWall = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.4, 3.4), timberMat);
  upperWall.position.y = 7.0;
  upperWall.castShadow = true;
  group.add(upperWall);

  // Upper Pagoda Roof
  const roof2 = new THREE.Mesh(new THREE.ConeGeometry(3.9, 1.6, 4), roofMat);
  roof2.rotation.y = Math.PI / 4;
  roof2.position.y = 8.9;
  roof2.castShadow = true;
  group.add(roof2);

  // Golden Spire (Gajur)
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.7, 8), goldMat);
  spire.position.y = 10.4;
  group.add(spire);

  return {
    group,
    collider: { x, z, halfW: 3.55, halfD: 3.55, yMin: 0, yMax: 6.2, kind: 'pagoda' },
  };
}

export function createBunkerCover(x: number, z: number, rotY: number): { group: THREE.Group; collider: ObstacleBox } {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = rotY;

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85, metalness: 0.1 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5, metalness: 0.3 });

  const base = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.7, 1.4), concreteMat);
  base.position.y = 0.85;
  base.castShadow = true;
  base.receiveShadow = true;

  const cap = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.25, 1.6), concreteMat);
  cap.position.y = 1.75;
  cap.castShadow = true;

  const trim = new THREE.Mesh(new THREE.BoxGeometry(4.82, 0.2, 1.42), stripeMat);
  trim.position.y = 1.3;

  group.add(base, cap, trim);

  const isRotated = Math.abs(Math.sin(rotY)) > 0.7;
  return {
    group,
    collider: {
      x,
      z,
      halfW: isRotated ? 0.85 : 2.5,
      halfD: isRotated ? 2.5 : 0.85,
      yMin: 0,
      yMax: 1.9,
      kind: 'bunker',
    },
  };
}

export function createEnterableHouse(spec: HouseSpec): THREE.Group {
  const group = new THREE.Group();
  const W = spec.rotated ? spec.depth : spec.width;
  const D = spec.rotated ? spec.width : spec.depth;

  const floorMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.9, metalness: 0.05 });
  const wallMat = new THREE.MeshStandardMaterial({ color: spec.wallColor, roughness: 0.82, metalness: 0.04 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b3f1f, roughness: 0.78, metalness: 0.08 });
  const roofMat = new THREE.MeshStandardMaterial({ color: spec.roofColor, roughness: 0.52, metalness: 0.25 });

  // Stone foundation floor inside the house
  const floor = new THREE.Mesh(new THREE.BoxGeometry(W + 0.6, 0.14, D + 0.6), floorMat);
  floor.position.set(spec.x, 0.05, spec.z);
  floor.receiveShadow = true;
  group.add(floor);

  // Build every exterior wall, window sill, interior dividing wall & indoor hiding crate straight from shared colliders!
  const boxes = buildHouseWallColliders(spec);
  for (const b of boxes) {
    const h = b.yMax - b.yMin;
    const mat = b.kind === 'crate' ? woodMat : wallMat;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.halfW * 2, h, b.halfD * 2), mat);
    mesh.position.set(b.x, b.yMin + h / 2, b.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    if (b.kind === 'sill') {
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(b.halfW * 2 + 0.08, 0.12, b.halfD * 2 + 0.08),
        woodMat
      );
      trim.position.set(b.x, b.yMax + 0.04, b.z);
      group.add(trim);
    }
  }

  // Pitched Himalayan Roof (set high at y = 3.55m so indoor movement & visibility feel airy)
  const roofEave = new THREE.Mesh(new THREE.BoxGeometry(W + 1.2, 0.18, D + 1.2), woodMat);
  roofEave.position.set(spec.x, 3.62, spec.z);
  roofEave.castShadow = true;
  group.add(roofEave);

  const roofCone = new THREE.Mesh(
    new THREE.ConeGeometry(Math.max(W, D) * 0.78, 1.85, 4),
    roofMat
  );
  roofCone.rotation.y = Math.PI / 4;
  roofCone.position.set(spec.x, 4.62, spec.z);
  roofCone.castShadow = true;
  group.add(roofCone);

  return group;
}

export function createOutdoorCoverMesh(c: OutdoorCoverSpec): THREE.Group {
  if (c.kind === 'pagoda') return createPagodaTower(c.x, c.z).group;
  if (c.kind === 'bunker') return createBunkerCover(c.x, c.z, c.rotY).group;

  const group = new THREE.Group();
  group.position.set(c.x, 0, c.z);

  if (c.kind === 'crate_stack') {
    const woodA = new THREE.MeshStandardMaterial({ color: 0x854d0e, roughness: 0.82 });
    const woodB = new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.78 });
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.35, 1.35), woodA);
    c1.position.set(-0.68, 0.675, 0);
    c1.castShadow = true;
    c1.receiveShadow = true;
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.25, 1.35), woodB);
    c2.position.set(0.68, 0.625, 0.1);
    c2.castShadow = true;
    c2.receiveShadow = true;
    const topC = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.9, 1.1), woodA);
    topC.position.set(-0.2, 1.8, -0.05);
    topC.castShadow = true;
    group.add(c1, c2, topC);
    return group;
  }

  if (c.kind === 'boulder') {
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.94,
      flatShading: true,
    });
    const r1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.55, 0), rockMat);
    r1.position.set(-0.4, 1.05, 0);
    r1.scale.set(1.2, 0.95, 1.1);
    r1.rotation.y = c.rotY;
    r1.castShadow = true;
    r1.receiveShadow = true;
    const r2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 0), rockMat);
    r2.position.set(0.95, 0.75, 0.35);
    r2.rotation.y = c.rotY + 0.8;
    r2.castShadow = true;
    group.add(r1, r2);
    return group;
  }

  // Sandbag Trench Wall
  group.rotation.y = c.rotY;
  const bagMat = new THREE.MeshStandardMaterial({ color: 0xa89f81, roughness: 0.92 });
  for (let row = 0; row < 3; row++) {
    for (let col = -1; col <= 1; col++) {
      const bag = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.36, 1.05 - row * 0.1), bagMat);
      bag.position.set(col * 1.32, 0.18 + row * 0.36, 0);
      bag.castShadow = true;
      bag.receiveShadow = true;
      group.add(bag);
    }
  }
  return group;
}

export function createLootItemMesh(kind: LootKind): THREE.Group {
  const grp = new THREE.Group();
  const isGun = kind === 'ak47' || kind === 'mp40' || kind === 'awm' || kind === 'm1887';

  const colorHex =
    kind === 'medkit'
      ? 0x10b981
      : kind === 'gloo'
        ? 0x06b6d4
        : kind === 'awm'
          ? 0xef4444
          : kind === 'm1887'
            ? 0xf43f5e
            : kind === 'ak47'
              ? 0xf59e0b
              : kind === 'mp40'
                ? 0x38bdf8
                : kind === 'ammo'
                  ? 0xa3e635
                  : kind === 'grenade'
                    ? 0xf97316
                    : kind === 'mushroom'
                      ? 0xfacc15
                      : 0xe2e8f0;

  const ringMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.62, 18), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  grp.add(ring);

  if (isGun) {
    const gunMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: colorHex,
      emissiveIntensity: 0.35,
      roughness: 0.3,
      metalness: 0.75,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.65,
      roughness: 0.25,
    });
    const bodyLen = kind === 'awm' ? 1.55 : kind === 'mp40' ? 0.95 : kind === 'm1887' ? 1.15 : 1.25;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, bodyLen), gunMat);
    body.position.y = 0.65;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, bodyLen * 0.55, 8), accentMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.7, -bodyLen * 0.48);
    const clip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 0.14), accentMat);
    clip.position.set(0, 0.45, 0.05);
    grp.add(body, barrel, clip);
  } else if (kind === 'ammo') {
    const crateMat = new THREE.MeshStandardMaterial({
      color: 0x365314,
      emissive: 0x65a30d,
      emissiveIntensity: 0.35,
      roughness: 0.5,
    });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xfacc15,
      emissiveIntensity: 0.6,
    });
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.52, 0.58), crateMat);
    box.position.y = 0.52;
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.12, 0.61), stripeMat);
    band.position.y = 0.58;
    grp.add(box, band);
  } else {
    const box = new THREE.Mesh(
      kind === 'mushroom'
        ? new THREE.CylinderGeometry(0.42, 0.22, 0.55, 10)
        : new THREE.BoxGeometry(0.88, 0.6, 0.88),
      new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 0.45,
        roughness: 0.35,
      })
    );
    box.position.y = 0.55;
    grp.add(box);
  }

  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.08, 2.8, 8),
    new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.22 })
  );
  beacon.position.y = 1.6;
  grp.add(beacon);

  return grp;
}

export function createPrayerFlags(x1: number, z1: number, x2: number, z2: number): THREE.Group {
  const group = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.8 });

  const p1 = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7.5, 8), poleMat);
  p1.position.set(x1, 3.75, z1);
  p1.castShadow = true;

  const p2 = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7.5, 8), poleMat);
  p2.position.set(x2, 3.75, z2);
  p2.castShadow = true;

  group.add(p1, p2);

  const midX = (x1 + x2) / 2;
  const midZ = (z1 + z2) / 2;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(x1, 7.1, z1),
    new THREE.Vector3(midX, 5.7, midZ),
    new THREE.Vector3(x2, 7.1, z2),
  ]);
  const rope = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 18, 0.03, 5, false),
    new THREE.MeshBasicMaterial({ color: 0xe2e8f0 })
  );
  group.add(rope);

  const flagColors = [0x2563eb, 0xf8fafc, 0xdc2626, 0x16a34a, 0xeab308];
  const flagGeo = new THREE.PlaneGeometry(0.55, 0.7);
  const yaw = Math.atan2(x2 - x1, z2 - z1);

  for (let i = 1; i <= 14; i++) {
    const t = i / 15;
    const pt = curve.getPoint(t);
    const mat = new THREE.MeshStandardMaterial({
      color: flagColors[i % flagColors.length],
      side: THREE.DoubleSide,
      roughness: 0.7,
    });
    const flag = new THREE.Mesh(flagGeo, mat);
    flag.position.set(pt.x, pt.y - 0.38, pt.z);
    flag.rotation.y = yaw + Math.PI / 2;
    flag.rotation.z = (Math.random() - 0.5) * 0.2;
    group.add(flag);
  }

  return group;
}

export function buildNepalRouteRoad(points: ArenaPoint[]): THREE.Group {
  const group = new THREE.Group();
  if (points.length < 2) return group;

  const roadMat = new THREE.MeshStandardMaterial({
    map: createAsphaltTexture(),
    roughness: 0.85,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const roadWidth = 9.5;
  const curvePts = points.map((p) => new THREE.Vector3(p.x, 0.04, p.z));
  const curve = new THREE.CatmullRomCurve3(curvePts);
  const samples = curve.getSpacedPoints(120);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < samples.length; i++) {
    const curr = samples[i];
    const next = samples[Math.min(samples.length - 1, i + 1)];
    const prev = samples[Math.max(0, i - 1)];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;

    positions.push(curr.x - nx * (roadWidth / 2), 0.04, curr.z - nz * (roadWidth / 2));
    positions.push(curr.x + nx * (roadWidth / 2), 0.04, curr.z + nz * (roadWidth / 2));

    const v = i / (samples.length - 1);
    uvs.push(0, v * 12, 1, v * 12);

    if (i < samples.length - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const roadMesh = new THREE.Mesh(geo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Add checkpoint arches at start & finish of the Nepal route
  const startPt = samples[0];
  const endPt = samples[samples.length - 1];
  const startDir = Math.atan2(samples[2].x - startPt.x, samples[2].z - startPt.z);
  const endDir = Math.atan2(
    endPt.x - samples[samples.length - 3].x,
    endPt.z - samples[samples.length - 3].z
  );

  group.add(createPrayerFlags(
    startPt.x - Math.cos(startDir) * 6,
    startPt.z + Math.sin(startDir) * 6,
    startPt.x + Math.cos(startDir) * 6,
    startPt.z - Math.sin(startDir) * 6
  ));

  group.add(createPrayerFlags(
    endPt.x - Math.cos(endDir) * 6,
    endPt.z + Math.sin(endDir) * 6,
    endPt.x + Math.cos(endDir) * 6,
    endPt.z - Math.sin(endDir) * 6
  ));

  return group;
}

export function buildHimalayanPerimeterAndFoliage(scene: THREE.Scene, routePoints: ArenaPoint[]) {
  // Instanced pine trees around the valley perimeter (avoiding the route corridor)
  const treeCount = 130;
  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.38, 2.4, 7);
  trunkGeo.translate(0, 1.2, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.9 });

  const foliageGeo = new THREE.ConeGeometry(1.9, 5.2, 8);
  foliageGeo.translate(0, 4.4, 0);
  const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const canopies = new THREE.InstancedMesh(foliageGeo, foliageMat, treeCount);
  canopies.castShadow = true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let placed = 0;
  let attempts = 0;

  while (placed < treeCount && attempts < 1000) {
    attempts++;
    const angle = Math.random() * Math.PI * 2;
    const radius = 58 + Math.random() * 88;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    // Keep clear of Nepal road points
    let tooCloseToRoad = false;
    for (const rp of routePoints) {
      if (Math.hypot(x - rp.x, z - rp.z) < 11) {
        tooCloseToRoad = true;
        break;
      }
    }
    if (tooCloseToRoad) continue;

    const s = 0.85 + Math.random() * 0.45;
    dummy.position.set(x, 0, z);
    dummy.rotation.y = Math.random() * Math.PI * 2;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    trunks.setMatrixAt(placed, dummy.matrix);
    canopies.setMatrixAt(placed, dummy.matrix);

    color.setHSL(0.28 + Math.random() * 0.07, 0.38 + Math.random() * 0.15, 0.22 + Math.random() * 0.12);
    canopies.setColorAt(placed, color);
    placed++;
  }

  trunks.count = placed;
  canopies.count = placed;
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  canopies.computeBoundingSphere();
  scene.add(trunks, canopies);

  // Distant Snow-Capped Himalayan Mountain Ring (Natural Outdoor Perimeter)
  const peakCount = 26;
  const peakGeo = new THREE.ConeGeometry(28, 52, 6);
  peakGeo.translate(0, 26, 0);
  const peakMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.92,
    metalness: 0.05,
    flatShading: true,
  });
  const peaks = new THREE.InstancedMesh(peakGeo, peakMat, peakCount);

  const snowGeo = new THREE.ConeGeometry(12.5, 22, 6);
  snowGeo.translate(0, 41.2, 0);
  const snowMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.65,
    flatShading: true,
  });
  const snowCaps = new THREE.InstancedMesh(snowGeo, snowMat, peakCount);

  for (let i = 0; i < peakCount; i++) {
    const a = (i / peakCount) * Math.PI * 2;
    const dist = 178 + (i % 3) * 18;
    const hScale = 0.85 + ((i * 7) % 5) * 0.22;
    dummy.position.set(Math.cos(a) * dist, -2, Math.sin(a) * dist);
    dummy.rotation.y = a;
    dummy.scale.set(1.2, hScale, 1.2);
    dummy.updateMatrix();
    peaks.setMatrixAt(i, dummy.matrix);
    snowCaps.setMatrixAt(i, dummy.matrix);
  }
  peaks.computeBoundingSphere();
  snowCaps.computeBoundingSphere();
  scene.add(peaks, snowCaps);
}

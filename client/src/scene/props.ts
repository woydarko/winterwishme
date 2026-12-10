import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ItemId, Side } from '../game/types';
import { MaterialLibrary, mergeColoredParts, type ColoredPart } from './materials';
import {
  applyStylizedMaterials,
  normalizePropBounds,
  TABLE_LAYOUT,
  type LoadedAssetCatalog,
} from './assetCatalog';
import { createHeatHazeMaterial } from './shaders';
import { createImpactFx, type ImpactFx } from './impactFx';

export interface CannonRig {
  root: THREE.Group;
  turret: THREE.Group;
  barrelGroup: THREE.Group;
  muzzleAnchor: THREE.Object3D;
  hopperAnchor: THREE.Object3D;
  emberMesh: THREE.Mesh;
  emberMat: THREE.MeshBasicMaterial;
  sparksPoints: THREE.Points;
  barrelRestY: number;
  setFuseIntensity(intensity: number, dt: number): void;
}

export interface ParticleBurst {
  mesh: THREE.InstancedMesh;
  spawn(origin: THREE.Vector3, count: number, color: THREE.ColorRepresentation, speed?: number, gravity?: number): void;
  update(dt: number): void;
}

export interface PropsRig {
  group: THREE.Group;
  cannon: CannonRig;
  projectileGroup: THREE.Group;
  projectileSnow: THREE.Mesh;
  projectileRock: THREE.Mesh;
  burst: ParticleBurst;
  /** Snowball impact VFX (rock / snow hits). */
  impact: ImpactFx;
  heatHazeMesh: THREE.Mesh;
  heatHazeMat: THREE.ShaderMaterial;
  /** Goggles reveal halo (screen-facing ring, drawn through the cannon) tinted rock-red or snow-blue. */
  revealHalo: THREE.Sprite;
  musicNotesGroup: THREE.Group;
  setMusicNote(index: number, visible: boolean, pos: THREE.Vector3, scale: number, rotZ: number): void;
  reloadLineup: THREE.Group;
  setReloadBall(index: number, visible: boolean, pos: THREE.Vector3, scale: number, isRock: boolean): void;
  flushReloadInstances(): void;
  hideReloadLineup(): void;
  myselfPlaque: THREE.Mesh;
  myselfGroup: THREE.Group;
  chalkSlateMesh: THREE.Mesh;
  slotGroups: {
    player: THREE.Group[];
    santa: THREE.Group[];
  };
  slotHoverOffsets: {
    player: number[];
    santa: number[];
  };
  getSlotItemRoot(side: Side, slot: number): THREE.Object3D | null;
  setSlotSuppressed(side: Side, slot: number, suppressed: boolean): void;
  takeSlotItem(side: Side, slot: number, expectedItem: ItemId): THREE.Group | null;
  releaseChoreoSlot(side: Side, slot: number, consumed: boolean): void;
  syncItems(playerItems: ItemId[], santaItems: ItemId[]): void;
  updateSlate(remaining: number, remainingRocks: number): void;
  setItemHighlight(side: Side | null, slot: number): void;
  update(dt: number, elapsed: number, reducedMotion: boolean): void;
  dispose(): void;
}

function createBoxPart(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: THREE.ColorRepresentation,
  rx = 0,
  ry = 0,
  rz = 0,
): ColoredPart {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (rx) geo.rotateX(rx);
  if (ry) geo.rotateY(ry);
  if (rz) geo.rotateZ(rz);
  geo.translate(x, y, z);
  return { geo, color };
}

function createCylPart(
  rt: number,
  rb: number,
  h: number,
  seg: number,
  x: number,
  y: number,
  z: number,
  color: THREE.ColorRepresentation,
  rx = 0,
  ry = 0,
  rz = 0,
): ColoredPart {
  const geo = new THREE.CylinderGeometry(rt, rb, h, seg);
  if (rx) geo.rotateX(rx);
  if (ry) geo.rotateY(ry);
  if (rz) geo.rotateZ(rz);
  geo.translate(x, y, z);
  return { geo, color };
}

function createMusicNoteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = '#a8e6ff';
  ctx.strokeStyle = '#1f365c';
  ctx.lineWidth = 4;
  // Eighth note head + stem + flag
  ctx.beginPath();
  ctx.ellipse(24, 46, 11, 8, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(33, 44);
  ctx.lineTo(33, 14);
  ctx.quadraticCurveTo(48, 18, 46, 30);
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#a8e6ff';
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Instantiates one of the 6 item models from the Blender GLB catalog (with procedural fallback for Node tests).
 */
/** Unscaled length of the heat-haze plume cone; scale.y = distance / HEAT_HAZE_LENGTH stretches it to the target. */
export const HEAT_HAZE_LENGTH = 0.72;

/** Smooth-ish deterministic bumps over a direction (sum of sine lobes; seed shifts the phases). */
function bumps(d: THREE.Vector3, seed: number, freq: number): number {
  return (
    Math.sin(d.x * freq + seed * 1.7) * Math.sin(d.y * freq * 1.13 + seed * 2.3) * Math.sin(d.z * freq * 0.91 + seed * 0.7) +
    0.5 * Math.sin(d.x * freq * 2.1 + seed) * Math.sin(d.z * freq * 1.9 + seed * 3.1)
  );
}

/** Icosphere (non-indexed, so every face is flat) pushed in/out along each vertex direction. */
function displacedBall(radius: number, detail: number, shape: (d: THREE.Vector3) => number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const pos = g.getAttribute('position');
  const d = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    const r = radius * shape(d);
    pos.setXYZ(i, d.x * r, d.y * r, d.z * r);
  }
  g.computeVertexNormals();
  return g;
}

/** Hand-packed snowball: lumpy, two flattened palm presses, and a few loose clumps stuck to it. */
export function snowballGeometry(radius: number, seed: number): THREE.BufferGeometry {
  const ball = displacedBall(radius, 2, (d) => {
    let r = 1 + 0.055 * bumps(d, seed, 4.5);
    const press = Math.max(d.x * 0.8 + d.y * 0.6, -d.x * 0.7 + d.z * 0.7); // two pressed facets
    if (press > 0.72) r -= (press - 0.72) * 0.35;
    return r;
  });
  const parts = [ball];
  for (let i = 0; i < 4; i++) {
    const a = seed * 2.1 + i * 1.9, b = 0.4 + i * 0.55;
    const clump = new THREE.IcosahedronGeometry(radius * (0.2 + 0.05 * (i % 2)), 0);
    clump.translate(Math.cos(a) * Math.sin(b) * radius * 0.92, Math.cos(b) * radius * 0.92, Math.sin(a) * Math.sin(b) * radius * 0.92);
    parts.push(clump);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

/** Chunky river rock: irregular, a little flat, grey facets with darker cracks and a frost dusting on top. */
export function rockGeometry(radius: number, seed: number): THREE.BufferGeometry {
  const g = displacedBall(radius, 1, (d) => 1 + 0.22 * bumps(d, seed, 3.2) - 0.12 * Math.max(0, Math.abs(d.y) - 0.55));
  g.scale(1.08, 0.86, 1);
  g.computeVertexNormals();
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const colors = new Float32Array(pos.count * 3);
  const greys = [new THREE.Color(0x7c8591), new THREE.Color(0x5a616b), new THREE.Color(0x949ca7), new THREE.Color(0x40454d)];
  const frost = new THREE.Color(0xe8f2ff);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    const ny = nrm.getY(i);
    const h = Math.abs(Math.sin((pos.getX(i) + pos.getX(i + 1)) * 911.3 + pos.getZ(i + 2) * 517.9 + seed) * 43758.5453) % 1;
    c.copy(greys[Math.floor(h * greys.length)]);
    if (ny > 0.62) c.lerp(frost, Math.min(1, (ny - 0.62) * 3.2)); // snow dusting on the upward faces
    for (let k = 0; k < 3; k++) c.toArray(colors, (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

export function createItemMesh(
  itemId: ItemId,
  mats: MaterialLibrary,
  trackGeo: (g: THREE.BufferGeometry) => THREE.BufferGeometry,
  trackMat: <T extends THREE.Material>(m: T) => T,
  catalog?: LoadedAssetCatalog,
): THREE.Group {
  const root = new THREE.Group();
  root.userData.itemId = itemId;
  if (itemId === 0) return root;

  const template = catalog?.items[itemId];
  if (template) {
    const clone = template.scene.clone(true);
    applyStylizedMaterials(clone, mats, {
      castShadow: false,
      receiveShadow: true,
      rimStrength: 0.30,
      allowPhysical: itemId === 1 || itemId === 4 || itemId === 5,
    });
    // Ensure bright emissive accents on goggles lenses & carrot sparkles
    const lenses = clone.getObjectByName('Lenses') as THREE.Mesh | undefined;
    if (lenses?.isMesh) {
      const mat = lenses.material as THREE.MeshPhysicalMaterial;
      mat.emissive = new THREE.Color(0xff2222);
      mat.emissiveIntensity = 0.65;
    }
    const sparkles = clone.getObjectByName('MagicSparkles') as THREE.Mesh | undefined;
    if (sparkles?.isMesh) {
      sparkles.material = trackMat(
        mats.createUniqueToon({ color: 0xffe46b, emissive: 0xffc83d, emissiveIntensity: 0.95 }),
      );
    }
    clone.scale.setScalar(itemId === 6 ? 0.92 : 1.22); // the 1T weight model is 12 cm wide: ~11 cm in the tray
    root.add(clone);
    return root;
  }

  // Fallback for offline Node unit tests
  const parts: ColoredPart[] = [];
  switch (itemId) {
    case 1: {
      const strap = new THREE.TorusGeometry(0.072, 0.011, 6, 14);
      strap.rotateX(Math.PI / 2);
      strap.translate(0, 0.042, 0);
      parts.push({ geo: strap, color: 0x3b2416 });
      break;
    }
    case 2:
      parts.push(createCylPart(0.055, 0.055, 0.08, 8, 0, 0.04, 0, 0x6ec3f4));
      break;
    case 3:
      parts.push(createCylPart(0.01, 0.044, 0.19, 8, 0, 0.046, 0, 0xff7b1c, Math.PI / 2));
      break;
    case 4:
      parts.push(createCylPart(0.032, 0.036, 0.13, 10, 0, 0.085, 0.01, 0x37b6c4, Math.PI / 2));
      break;
    case 5:
      parts.push(createBoxPart(0.12, 0.068, 0.095, 0, 0.034, 0, 0x7b3b24));
      break;
    case 6:
      parts.push(createBoxPart(0.09, 0.06, 0.08, 0, 0.03, 0, 0x2a2a30));
      break;
  }
  if (parts.length > 0) {
    const mesh = new THREE.Mesh(trackGeo(mergeColoredParts(parts)), mats.vertexToon);
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  return root;
}

export function buildProps(
  mats: MaterialLibrary,
  slotPositions: { player: THREE.Vector3[]; santa: THREE.Vector3[] },
  catalog?: LoadedAssetCatalog,
): PropsRig {
  const group = new THREE.Group();
  group.name = 'Props';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // =========================================================================
  // 1. Snowball Cannon on Lazy-Susan Cake Stand (centered on wider table)
  // =========================================================================
  const cannonRoot = new THREE.Group();
  cannonRoot.position.copy(TABLE_LAYOUT.cannonPos);
  group.add(cannonRoot);

  let turret: THREE.Group;
  let barrelGroup: THREE.Group;
  let muzzleAnchor: THREE.Object3D;
  let hopperAnchor: THREE.Object3D;
  let fuseTipPos = new THREE.Vector3(0.02, 0.225, -0.33);
  let barrelRestY = 0.148;

  if (catalog?.cannon) {
    const cannonScene = catalog.cannon.scene.clone(true);
    applyStylizedMaterials(cannonScene, mats, {
      castShadow: true,
      receiveShadow: true,
      rimStrength: 0.25,
      allowPhysical: true,
    });
    cannonRoot.add(cannonScene);

    turret = (cannonScene.getObjectByName('Turret') as THREE.Group) ?? new THREE.Group();
    barrelGroup = (cannonScene.getObjectByName('Barrel') as THREE.Group) ?? new THREE.Group();
    barrelRestY = barrelGroup.position.y;
    muzzleAnchor = cannonScene.getObjectByName('MuzzleAnchor') ?? new THREE.Object3D();
    hopperAnchor = cannonScene.getObjectByName('HopperAnchor') ?? new THREE.Object3D();
    const fuseTipNode = cannonScene.getObjectByName('FuseTip');
    if (fuseTipNode) {
      fuseTipPos.copy(fuseTipNode.position);
    }
  } else {
    // Fallback for Node unit tests
    const pedGeo = trackGeo(mergeColoredParts([createCylPart(0.14, 0.17, 0.12, 12, 0, 0.06, 0, 0xe6edf7)]));
    cannonRoot.add(new THREE.Mesh(pedGeo, mats.vertexToon));
    turret = new THREE.Group();
    turret.position.set(0, 0.12, 0);
    cannonRoot.add(turret);
    barrelGroup = new THREE.Group();
    barrelGroup.position.set(0, barrelRestY, 0);
    turret.add(barrelGroup);
    const barGeo = trackGeo(mergeColoredParts([createCylPart(0.10, 0.11, 0.5, 12, 0, 0, 0, 0xd99e38, Math.PI / 2)]));
    barrelGroup.add(new THREE.Mesh(barGeo, mats.vertexToon));
    muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, 0, 0.34);
    barrelGroup.add(muzzleAnchor);
    hopperAnchor = new THREE.Object3D();
    hopperAnchor.position.set(0, 0.20, -0.06);
    barrelGroup.add(hopperAnchor);
  }

  const emberGeo = trackGeo(new THREE.SphereGeometry(0.02, 8, 6));
  const emberMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff7722, toneMapped: false }));
  const emberMesh = new THREE.Mesh(emberGeo, emberMat);
  emberMesh.position.copy(fuseTipPos);
  emberMesh.visible = false;
  barrelGroup.add(emberMesh);

  const sparkCount = 24;
  const sparkPos = new Float32Array(sparkCount * 3);
  const sparkVel = new Float32Array(sparkCount * 3);
  const sparkLife = new Float32Array(sparkCount);
  const sparkGeo = trackGeo(new THREE.BufferGeometry());
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkMat = trackMat(
    new THREE.PointsMaterial({ color: 0xffc14d, size: 0.042, transparent: true, opacity: 0.95, depthWrite: false }),
  );
  const sparksPoints = new THREE.Points(sparkGeo, sparkMat);
  sparksPoints.visible = false;
  sparksPoints.frustumCulled = false;
  barrelGroup.add(sparksPoints);

  let fuseIntensity = 0;
  const cannon: CannonRig = {
    root: cannonRoot,
    turret,
    barrelGroup,
    muzzleAnchor,
    hopperAnchor,
    emberMesh,
    emberMat,
    sparksPoints,
    barrelRestY,
    setFuseIntensity(intensity: number, dt: number) {
      fuseIntensity = intensity;
      emberMesh.visible = intensity > 0.02;
      sparksPoints.visible = intensity > 0.02;
      if (intensity <= 0.02) return;

      const pulse = 0.8 + 0.35 * Math.sin(performance.now() * 0.022);
      emberMat.color.setRGB(1.9 * pulse * intensity, 0.75 * pulse * intensity, 0.18);
      emberMesh.scale.setScalar(0.8 + 0.45 * intensity * pulse);

      const posAttr = sparkGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < sparkCount; i++) {
        sparkLife[i] -= dt * 2.4;
        if (sparkLife[i] <= 0) {
          sparkLife[i] = 0.35 + Math.random() * 0.45;
          sparkPos[i * 3] = emberMesh.position.x + (Math.random() - 0.5) * 0.02;
          sparkPos[i * 3 + 1] = emberMesh.position.y;
          sparkPos[i * 3 + 2] = emberMesh.position.z + (Math.random() - 0.5) * 0.02;
          sparkVel[i * 3] = (Math.random() - 0.5) * 0.45;
          sparkVel[i * 3 + 1] = 0.4 + Math.random() * 0.6;
          sparkVel[i * 3 + 2] = -0.15 + (Math.random() - 0.5) * 0.35;
        } else {
          sparkPos[i * 3] += sparkVel[i * 3] * dt;
          sparkPos[i * 3 + 1] += sparkVel[i * 3 + 1] * dt;
          sparkPos[i * 3 + 2] += sparkVel[i * 3 + 2] * dt;
          sparkVel[i * 3 + 1] -= 1.2 * dt;
        }
      }
      posAttr.needsUpdate = true;
    },
  };

  // =========================================================================
  // 2. Projectile, Burst Pool, Heat-Haze Plume, Musical Notes & Reload Lineup
  // =========================================================================
  const projectileGroup = new THREE.Group();
  projectileGroup.visible = false;
  group.add(projectileGroup);

  const snowProjGeo = trackGeo(snowballGeometry(0.085, 7));
  const projectileSnow = new THREE.Mesh(snowProjGeo, mats.snowMat);
  projectileGroup.add(projectileSnow);

  const rockProjGeo = trackGeo(rockGeometry(0.074, 3));
  const projectileRock = new THREE.Mesh(rockProjGeo, mats.vertexToon);
  projectileRock.visible = false;
  projectileGroup.add(projectileRock);

  // Heat-haze GLSL plume cone for Hair Dryer (base at nozzle, +Y toward the target)
  const heatHazeGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.03, HEAT_HAZE_LENGTH, 16, 8, true));
  heatHazeGeo.translate(0, HEAT_HAZE_LENGTH / 2, 0);
  const heatHazeMat = trackMat(createHeatHazeMaterial());
  const heatHazeMesh = new THREE.Mesh(heatHazeGeo, heatHazeMat);
  heatHazeMesh.visible = false;
  heatHazeMesh.frustumCulled = false;
  group.add(heatHazeMesh);

  // Goggles reveal halo: dark disc + bright ring, tinted per result, ignores depth so it reads "inside" the cannon
  const haloCanvas = document.createElement('canvas');
  haloCanvas.width = 64;
  haloCanvas.height = 64;
  const haloCtx = haloCanvas.getContext('2d')!;
  haloCtx.clearRect(0, 0, 64, 64);
  haloCtx.fillStyle = 'rgba(40,40,60,0.5)';
  haloCtx.beginPath();
  haloCtx.arc(32, 32, 27, 0, Math.PI * 2);
  haloCtx.fill();
  haloCtx.strokeStyle = '#ffffff';
  haloCtx.lineWidth = 5;
  haloCtx.beginPath();
  haloCtx.arc(32, 32, 28, 0, Math.PI * 2);
  haloCtx.stroke();
  const haloTex = new THREE.CanvasTexture(haloCanvas);
  haloTex.colorSpace = THREE.SRGBColorSpace;
  textures.push(haloTex);
  const revealHalo = new THREE.Sprite(
    trackMat(new THREE.SpriteMaterial({ map: haloTex, transparent: true, depthTest: false, depthWrite: false })),
  );
  revealHalo.renderOrder = 5;
  revealHalo.visible = false;
  group.add(revealHalo);

  // Musical notes sprite pool for Lullaby Music Box (6 sprites)
  const musicNotesGroup = new THREE.Group();
  musicNotesGroup.visible = false;
  group.add(musicNotesGroup);
  const noteTex = createMusicNoteTexture();
  textures.push(noteTex);
  const noteGeo = trackGeo(new THREE.PlaneGeometry(0.14, 0.14));
  const noteMat = trackMat(
    new THREE.MeshBasicMaterial({ map: noteTex, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
  );
  const noteMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const nm = new THREE.Mesh(noteGeo, noteMat);
    nm.visible = false;
    musicNotesGroup.add(nm);
    noteMeshes.push(nm);
  }

  function setMusicNote(index: number, visible: boolean, pos: THREE.Vector3, scale: number, rotZ: number): void {
    const nm = noteMeshes[index];
    if (!nm) return;
    nm.visible = visible;
    if (visible) {
      nm.position.copy(pos);
      nm.scale.setScalar(scale);
      nm.rotation.z = rotZ;
    }
  }

  // Pooled burst particles (InstancedMesh of 32 low-poly chunks)
  const burstMax = 32;
  const burstGeo = trackGeo(new THREE.DodecahedronGeometry(0.032, 0));
  const burstMat = trackMat(mats.createUniqueToon({ color: 0xffffff }));
  const burstMesh = new THREE.InstancedMesh(burstGeo, burstMat, burstMax);
  burstMesh.frustumCulled = false;
  group.add(burstMesh);

  const bPos = Array.from({ length: burstMax }, () => new THREE.Vector3());
  const bVel = Array.from({ length: burstMax }, () => new THREE.Vector3());
  const bRot = Array.from({ length: burstMax }, () => new THREE.Euler());
  const bLife = new Float32Array(burstMax);
  const bMaxLife = new Float32Array(burstMax);
  const bGravity = new Float32Array(burstMax);
  const bDummy = new THREE.Object3D();
  const bColorScratch = new THREE.Color();
  let burstCursor = 0;

  for (let i = 0; i < burstMax; i++) {
    bDummy.scale.setScalar(0);
    bDummy.updateMatrix();
    burstMesh.setMatrixAt(i, bDummy.matrix);
    burstMesh.setColorAt(i, bColorScratch.setHex(0xffffff));
  }
  burstMesh.instanceMatrix.needsUpdate = true;
  if (burstMesh.instanceColor) burstMesh.instanceColor.needsUpdate = true;

  const burst: ParticleBurst = {
    mesh: burstMesh,
    spawn(origin, count, color, speed = 2.4, gravity = 5.5) {
      bColorScratch.set(color);
      for (let k = 0; k < count; k++) {
        const idx = burstCursor % burstMax;
        burstCursor++;
        bPos[idx].copy(origin);
        const theta = Math.random() * Math.PI * 2;
        const up = 0.25 + Math.random() * 0.95;
        const spd = speed * (0.5 + Math.random() * 0.75);
        bVel[idx].set(Math.cos(theta) * spd, up * spd, Math.sin(theta) * spd);
        bRot[idx].set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        bLife[idx] = 0.45 + Math.random() * 0.45;
        bMaxLife[idx] = bLife[idx];
        bGravity[idx] = gravity;
        burstMesh.setColorAt(idx, bColorScratch);
      }
      if (burstMesh.instanceColor) burstMesh.instanceColor.needsUpdate = true;
    },
    update(dt) {
      let anyUpdated = false;
      for (let i = 0; i < burstMax; i++) {
        if (bLife[i] <= 0) continue;
        anyUpdated = true;
        bLife[i] -= dt;
        if (bLife[i] <= 0) {
          bDummy.scale.setScalar(0);
          bDummy.updateMatrix();
          burstMesh.setMatrixAt(i, bDummy.matrix);
          continue;
        }
        bVel[i].y -= bGravity[i] * dt;
        bPos[i].addScaledVector(bVel[i], dt);
        bRot[i].x += dt * 5;
        bRot[i].y += dt * 4;
        const s = Math.max(0.001, bLife[i] / bMaxLife[i]);
        bDummy.position.copy(bPos[i]);
        bDummy.rotation.copy(bRot[i]);
        bDummy.scale.setScalar(s);
        bDummy.updateMatrix();
        burstMesh.setMatrixAt(i, bDummy.matrix);
      }
      if (anyUpdated) {
        burstMesh.instanceMatrix.needsUpdate = true;
      }
    },
  };

  const impact = createImpactFx(group, mats);

  // Reload lineup balls (2 InstancedMeshes: snow + rock)
  const reloadLineup = new THREE.Group();
  reloadLineup.visible = false;
  group.add(reloadLineup);
  const reloadSnowGeo = trackGeo(snowballGeometry(0.068, 11));
  const reloadRockGeo = trackGeo(rockGeometry(0.058, 5));
  const reloadSnowInst = new THREE.InstancedMesh(reloadSnowGeo, mats.snowMat, 8);
  const reloadRockInst = new THREE.InstancedMesh(reloadRockGeo, mats.vertexToon, 8);
  reloadSnowInst.frustumCulled = false;
  reloadRockInst.frustumCulled = false;
  const reloadDummy = new THREE.Object3D();
  reloadDummy.scale.setScalar(0);
  reloadDummy.updateMatrix();
  for (let i = 0; i < 8; i++) {
    reloadSnowInst.setMatrixAt(i, reloadDummy.matrix);
    reloadRockInst.setMatrixAt(i, reloadDummy.matrix);
  }
  reloadSnowInst.instanceMatrix.needsUpdate = true;
  reloadRockInst.instanceMatrix.needsUpdate = true;
  reloadLineup.add(reloadSnowInst, reloadRockInst);

  function setReloadBall(index: number, visible: boolean, pos: THREE.Vector3, scale: number, isRock: boolean): void {
    if (index < 0 || index >= 8) return;
    if (!visible || scale <= 0.001) {
      reloadDummy.position.set(0, -10, 0);
      reloadDummy.scale.setScalar(0);
      reloadDummy.updateMatrix();
      reloadSnowInst.setMatrixAt(index, reloadDummy.matrix);
      reloadRockInst.setMatrixAt(index, reloadDummy.matrix);
      return;
    }
    reloadDummy.position.copy(pos);
    reloadDummy.rotation.set(0, 0, 0);
    reloadDummy.scale.setScalar(scale);
    reloadDummy.updateMatrix();
    reloadSnowInst.setMatrixAt(index, reloadDummy.matrix);

    if (isRock) {
      reloadDummy.position.set(pos.x + 0.015 * scale, pos.y + 0.025 * scale, pos.z + 0.02 * scale);
      reloadDummy.scale.setScalar(scale);
    } else {
      reloadDummy.position.set(0, -10, 0);
      reloadDummy.scale.setScalar(0);
    }
    reloadDummy.updateMatrix();
    reloadRockInst.setMatrixAt(index, reloadDummy.matrix);
  }

  function flushReloadInstances(): void {
    reloadSnowInst.instanceMatrix.needsUpdate = true;
    reloadRockInst.instanceMatrix.needsUpdate = true;
  }

  function hideReloadLineup(): void {
    reloadLineup.visible = false;
    reloadDummy.position.set(0, -10, 0);
    reloadDummy.scale.setScalar(0);
    reloadDummy.updateMatrix();
    for (let i = 0; i < 8; i++) {
      reloadSnowInst.setMatrixAt(i, reloadDummy.matrix);
      reloadRockInst.setMatrixAt(i, reloadDummy.matrix);
    }
    flushReloadInstances();
  }

  // =========================================================================
  // 3. Table Item Slot Groups (4 player + 4 santa) + Suppression for Pickup
  // =========================================================================
  const slotGroups = {
    player: slotPositions.player.map((p) => {
      const g = new THREE.Group();
      g.position.copy(p);
      group.add(g);
      return g;
    }),
    santa: slotPositions.santa.map((p) => {
      const g = new THREE.Group();
      g.position.copy(p);
      g.rotation.y = Math.PI;
      group.add(g);
      return g;
    }),
  };

  const slotHoverOffsets = { player: [0, 0, 0, 0], santa: [0, 0, 0, 0] };
  const slotSuppressed = {
    player: [false, false, false, false],
    santa: [false, false, false, false],
  };
  const activeChoreoSlot: Record<Side, { slot: number; item: ItemId } | null> = {
    player: null,
    santa: null,
  };

  const currentIds: { player: ItemId[]; santa: ItemId[] } = {
    player: [0, 0, 0, 0],
    santa: [0, 0, 0, 0],
  };
  const slotItemMeshes: { player: Array<THREE.Group | null>; santa: Array<THREE.Group | null> } = {
    player: [null, null, null, null],
    santa: [null, null, null, null],
  };

  let highlightedSide: Side | null = null;
  let highlightedSlot = -1;

  function clearHoverUniform(root: THREE.Object3D): void {
    root.traverse((child) => {
      const m = child as THREE.Mesh;
      if (!m.isMesh) return;
      const matList = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of matList) {
        const shader = mat?.userData?.rimShader as { uniforms?: { uHoverGlow?: { value: number } } } | undefined;
        if (shader?.uniforms?.uHoverGlow) {
          shader.uniforms.uHoverGlow.value = 0;
        }
      }
    });
  }

  function syncSideItems(side: Side, items: ItemId[]) {
    const active = activeChoreoSlot[side];
    for (let i = 0; i < 4; i++) {
      const nextId = items[i] ?? 0;

      // Never respawn or unhide a slot currently being animated in choreography
      if (active && active.slot === i) {
        if (nextId === 0 || nextId === active.item) {
          if (slotItemMeshes[side][i]) {
            slotItemMeshes[side][i]!.visible = false;
          }
          continue;
        }
      }

      if (currentIds[side][i] === nextId) {
        if (slotItemMeshes[side][i]) {
          slotItemMeshes[side][i]!.visible = !slotSuppressed[side][i];
        }
        continue;
      }
      currentIds[side][i] = nextId;

      const oldMesh = slotItemMeshes[side][i];
      if (oldMesh) {
        slotGroups[side][i].remove(oldMesh);
        slotItemMeshes[side][i] = null;
      }

      if (nextId !== 0) {
        const mesh = createItemMesh(nextId, mats, trackGeo, trackMat, catalog);
        mesh.visible = !slotSuppressed[side][i];
        slotGroups[side][i].add(mesh);
        slotItemMeshes[side][i] = mesh;
      }
    }
  }

  // =========================================================================
  // 4. Chalk Slate + Diegetic "MYSELF" Target Plaque
  // =========================================================================
  const slateGroup = new THREE.Group();
  slateGroup.position.copy(TABLE_LAYOUT.slatePos);
  slateGroup.rotation.y = 0.48;
  group.add(slateGroup);

  const slateFrameGeo = trackGeo(
    mergeColoredParts([
      createBoxPart(0.045, 0.23, 0.022, 0, 0.11, -0.078, 0x472c18, 0.42), // back stand: the sign picture is the board
    ]),
  );
  slateGroup.add(new THREE.Mesh(slateFrameGeo, mats.vertexToon));

  const slateFaceGeo = trackGeo(new THREE.PlaneGeometry(0.46, 0.2875)); // 512x320 canvas
  const chalkSlateMesh = new THREE.Mesh(slateFaceGeo, mats.slateMat);
  chalkSlateMesh.position.set(0, 0.15, 0.004);
  chalkSlateMesh.rotation.x = -0.24;
  slateGroup.add(chalkSlateMesh);

  const myselfGroup = new THREE.Group();
  myselfGroup.position.copy(TABLE_LAYOUT.myselfPos);
  myselfGroup.visible = false; // owner: no MYSELF plaque on the table (Shoot myself is the HUD button / M key)
  group.add(myselfGroup);

  const plaqueBaseGeo = trackGeo(mergeColoredParts([createBoxPart(0.25, 0.022, 0.095, 0, 0.011, 0, 0x4f321f)]));
  const plaqueBase = new THREE.Mesh(plaqueBaseGeo, mats.vertexToon);
  plaqueBase.receiveShadow = true;
  myselfGroup.add(plaqueBase);

  const plaqueFaceGeo = trackGeo(new THREE.PlaneGeometry(0.22, 0.078));
  plaqueFaceGeo.rotateX(-Math.PI / 2);
  const myselfPlaque = new THREE.Mesh(plaqueFaceGeo, mats.myselfMat);
  myselfPlaque.position.set(0, 0.025, 0);
  myselfGroup.add(myselfPlaque);

  // =========================================================================
  // 5. Background Props Behind Santa (Kenney CC0 Holiday Kit + North Pole Sign)
  // =========================================================================
  const addCc0Prop = (
    key: keyof LoadedAssetCatalog['cc0'],
    targetHeight: number,
    pos: [number, number, number],
    rot: [number, number, number],
    castShadow = false,
  ): THREE.Group | null => {
    const tpl = catalog?.cc0[key];
    if (!tpl) return null;
    const obj = tpl.scene.clone(true);
    applyStylizedMaterials(obj, mats, { castShadow, receiveShadow: true, rimStrength: 0.2 });
    const norm = normalizePropBounds(obj, targetHeight);
    norm.position.set(pos[0], pos[1], pos[2]);
    norm.rotation.set(rot[0], rot[1], rot[2]);
    group.add(norm);
    return norm;
  };

  // Decorated Christmas tree + glowing golden star topper
  const cc0Tree = addCc0Prop('treeDecorated', 3.9, [-2.9, 0, -5.2], [0, 0.35, 0], true);
  const starGeo = trackGeo(new THREE.OctahedronGeometry(0.22, 0));
  const starMat = trackMat(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.45, 0.45), toneMapped: false }));
  const starMesh = new THREE.Mesh(starGeo, starMat);
  starMesh.position.set(-2.9, 4.05, -5.2);
  starMesh.scale.set(1, 1.25, 0.5);
  group.add(starMesh);

  if (!cc0Tree) {
    const fallbackTreeGeo = trackGeo(
      mergeColoredParts([
        createCylPart(0.18, 0.24, 0.9, 8, 0, 0.45, 0, 0x4d301e),
        createCylPart(0, 1.35, 2.8, 8, 0, 2.2, 0, 0x1e5c35),
      ]),
    );
    const fallbackTree = new THREE.Mesh(fallbackTreeGeo, mats.vertexToon);
    fallbackTree.position.set(-2.9, 0, -5.2);
    fallbackTree.castShadow = true;
    group.add(fallbackTree);
  }

  // CC0 Presents pile around tree
  addCc0Prop('presentCube', 0.58, [-2.15, 0, -4.35], [0, 0.4, 0]);
  addCc0Prop('presentRect', 0.48, [-1.62, 0, -4.25], [0, -0.3, 0]);
  addCc0Prop('presentRound', 0.44, [-2.55, 0, -4.05], [0, 0.8, 0]);

  // CC0 Crooked Sleigh + Reindeer + Snow Pile + Snowman + Lantern + Candy Cane
  addCc0Prop('sledLong', 0.88, [3.0, 0.05, -5.3], [0.16, -0.58, -0.22], false);
  addCc0Prop('snowPile', 0.65, [3.1, 0, -5.4], [0, 0.2, 0]);
  addCc0Prop('reindeer', 1.35, [1.95, 0, -5.7], [0, -0.42, 0], false);
  addCc0Prop('snowman', 1.45, [-3.8, 0, -4.6], [0, 0.52, 0], false);
  addCc0Prop('lantern', 0.72, [-1.45, 0, -3.55], [0, 0.2, 0]);
  addCc0Prop('candyCane', 1.2, [1.45, 0, -4.0], [0.06, -0.25, -0.14]);

  // Table dressing clear of the trays, cannon and slate (table.glb bakes the mug, cookie plate and pine sprig)
  const top = TABLE_LAYOUT.tableTopY;
  addCc0Prop('snowman', 0.22, [0.86, top, -0.5], [0, -0.5, 0], true);
  addCc0Prop('candyCane', 0.36, [-0.82, top + 0.018, -0.42], [-Math.PI / 2, 0, 0.35]); // lying flat
  addCc0Prop('presentCube', 0.13, [-0.86, top, -1.02], [0, 0.5, 0], true);

  // Half-Buried "NORTH POLE 2 km" Wooden Sign at (+2.1, -0.06, -3.45)
  const signGroup = new THREE.Group();
  signGroup.position.set(2.1, -0.06, -3.45);
  signGroup.rotation.set(0.12, -0.34, 0.16);
  group.add(signGroup);

  const signPostGeo = trackGeo(
    mergeColoredParts([
      createCylPart(0.065, 0.075, 1.35, 8, 0, 0.65, 0, 0x5c3820),
      createBoxPart(0.92, 0.46, 0.06, 0, 1.05, 0.04, 0x6d4529),
      createBoxPart(0.94, 0.06, 0.09, 0, 1.29, 0.04, 0xe6f1ff),
    ]),
  );
  const signPostMesh = new THREE.Mesh(signPostGeo, mats.vertexToon);
  signGroup.add(signPostMesh);

  const signFaceGeo = trackGeo(new THREE.PlaneGeometry(0.86, 0.41));
  const signFace = new THREE.Mesh(signFaceGeo, mats.northPoleMat);
  signFace.position.set(0, 1.05, 0.075);
  signGroup.add(signFace);

  let lastRemaining = -1;
  let lastRocks = -1;

  return {
    group,
    cannon,
    projectileGroup,
    projectileSnow,
    projectileRock,
    burst,
    impact,
    heatHazeMesh,
    heatHazeMat,
    revealHalo,
    musicNotesGroup,
    setMusicNote,
    reloadLineup,
    setReloadBall,
    flushReloadInstances,
    hideReloadLineup,
    myselfPlaque,
    myselfGroup,
    chalkSlateMesh,
    slotGroups,
    slotHoverOffsets,
    getSlotItemRoot(side: Side, slot: number): THREE.Object3D | null {
      return slotItemMeshes[side][slot] ?? null;
    },
    setSlotSuppressed(side: Side, slot: number, suppressed: boolean): void {
      slotSuppressed[side][slot] = suppressed;
      const m = slotItemMeshes[side][slot];
      if (m) m.visible = !suppressed;
    },
    takeSlotItem(side: Side, slot: number, expectedItem: ItemId): THREE.Group | null {
      activeChoreoSlot[side] = { slot, item: expectedItem };
      const existing = slotItemMeshes[side][slot];
      if (!existing) return null;
      clearHoverUniform(existing);
      if (existing.userData.itemId === expectedItem) {
        slotGroups[side][slot].remove(existing);
        existing.position.set(0, 0, 0);
        existing.rotation.set(0, 0, 0);
        existing.scale.setScalar(1);
        existing.visible = true;
        slotItemMeshes[side][slot] = null;
        currentIds[side][slot] = 0;
        slotSuppressed[side][slot] = false;
        return existing;
      }
      // Sandbox preview clicked a mismatched item for this slot: hide tray item while clip runs
      slotSuppressed[side][slot] = true;
      existing.visible = false;
      return null;
    },
    releaseChoreoSlot(side: Side, slot: number, consumed: boolean): void {
      if (activeChoreoSlot[side]?.slot === slot) {
        activeChoreoSlot[side] = null;
      }
      if (slotSuppressed[side][slot]) {
        slotSuppressed[side][slot] = false;
        const m = slotItemMeshes[side][slot];
        if (m) m.visible = !consumed;
      }
    },
    syncItems: (playerItems, santaItems) => {
      syncSideItems('player', playerItems);
      syncSideItems('santa', santaItems);
    },
    updateSlate(remaining: number, remainingRocks: number) {
      if (remaining === lastRemaining && remainingRocks === lastRocks) return;
      lastRemaining = remaining;
      lastRocks = remainingRocks;
      mats.updateSlate(remaining, remainingRocks);
    },
    setItemHighlight(side: Side | null, slot: number) {
      highlightedSide = side;
      highlightedSlot = slot;
    },
    update(dt: number, elapsed: number, reducedMotion: boolean) {
      cannon.setFuseIntensity(fuseIntensity, dt);
      burst.update(dt);
      impact.update(dt);
      heatHazeMat.uniforms.uTime.value = elapsed;

      for (const side of ['player', 'santa'] as const) {
        const basePos = slotPositions[side];
        for (let i = 0; i < 4; i++) {
          const isHover = highlightedSide === side && highlightedSlot === i;
          const targetLift = isHover ? 0.038 : 0;
          slotHoverOffsets[side][i] += (targetLift - slotHoverOffsets[side][i]) * Math.min(1, dt * 14);
          slotGroups[side][i].position.y = basePos[i].y + slotHoverOffsets[side][i];

          const itemMesh = slotItemMeshes[side][i];
          if (!itemMesh || slotSuppressed[side][i]) continue;
          const id = currentIds[side][i];
          if (id === 3 && !reducedMotion) {
            const sp = itemMesh.getObjectByName('MagicSparkles');
            if (sp) {
              sp.rotation.y = elapsed * 1.8;
              sp.position.y = Math.sin(elapsed * 3.2 + i) * 0.012;
            }
          } else if (id === 5 && !reducedMotion) {
            const deer = itemMesh.getObjectByName('MusicReindeer');
            if (deer) {
              deer.rotation.y = elapsed * 1.4;
            }
          }
        }
      }

      if (!reducedMotion) {
        starMesh.rotation.y = elapsed * 0.6;
      }
    },
    dispose() {
      impact.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}

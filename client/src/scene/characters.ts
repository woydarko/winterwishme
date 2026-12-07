import * as THREE from 'three';
import type { ItemId } from '../game/types';
import { MaterialLibrary, mergeColoredParts, type ColoredPart } from './materials';
import { createItemMesh } from './props';
import { Spring } from './spring';

export interface BumpSlot {
  mesh: THREE.Mesh;
  spring: Spring;
  wobblePhase: number;
}

export interface SantaRig {
  root: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  hatTip: THREE.Group;
  eyelids: THREE.Mesh;
  swirlEyes: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  heldItemAnchor: THREE.Group;
  mugGroup: THREE.Group;
  eggnogSplash: THREE.Mesh;
  bumps: BumpSlot[];
  koStars: THREE.Group;
  snoreBubble: THREE.Mesh;
  zzzGroup: THREE.Group;
  snowFacePuff: THREE.Group;
  basePos: THREE.Vector3;
  setBumps(count: number, popLatest?: boolean): void;
  queueBumps(count: number): void;
  commitPendingBumps(popLatest?: boolean): void;
  setHeldItem(item: ItemId | 0): void;
  setKoVisual(ko: boolean): void;
  updateIdleBumps(dt: number, elapsed: number, reducedMotion: boolean): void;
  dispose(): void;
}

export interface PlayerHandsRig {
  root: THREE.Group;
  leftHand: THREE.Group;
  rightHand: THREE.Group;
  heldItemAnchor: THREE.Group;
  dizzyStars: THREE.Group;
  setHeldItem(item: ItemId | 0): void;
  setBumps(count: number): void;
  queueBumps(count: number): void;
  commitPendingBumps(): void;
  update(elapsed: number, reducedMotion: boolean): void;
  dispose(): void;
}

function boxPart(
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

function spherePart(
  r: number,
  wSeg: number,
  hSeg: number,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
  color: THREE.ColorRepresentation,
): ColoredPart {
  const geo = new THREE.SphereGeometry(r, wSeg, hSeg);
  geo.scale(sx, sy, sz);
  geo.translate(x, y, z);
  return { geo, color };
}

function createSwirlEyeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(64, 64, 60, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#1d2230';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < 65; i++) {
    const t = i / 12;
    const r = t * 8.5;
    const x = 64 + Math.cos(t * 2.2) * r;
    const y = 64 + Math.sin(t * 2.2) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createZzzTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = '#cbe7ff';
  ctx.strokeStyle = '#25395b';
  ctx.lineWidth = 6;
  ctx.font = 'bold 46px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeText('Z', 32, 34);
  ctx.fillText('Z', 32, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildSanta(mats: MaterialLibrary): SantaRig {
  const basePos = new THREE.Vector3(0, 0.44, -1.05);
  const root = new THREE.Group();
  root.position.copy(basePos);
  root.name = 'SantaRoot';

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

  // Boots tucked under bench
  const bootsGeo = trackGeo(
    mergeColoredParts([
      boxPart(0.18, 0.14, 0.28, -0.22, -0.35, 0.12, 0x1e2028),
      boxPart(0.18, 0.14, 0.28, 0.22, -0.35, 0.12, 0x1e2028),
      // Thighs sitting on bench
      boxPart(0.22, 0.20, 0.36, -0.21, 0.08, 0.10, 0xb8242e),
      boxPart(0.22, 0.20, 0.36, 0.21, 0.08, 0.10, 0xb8242e),
    ]),
  );
  const bootsMesh = new THREE.Mesh(bootsGeo, mats.vertexToon);
  bootsMesh.castShadow = true;
  root.add(bootsMesh);

  // Torso (big round jolly belly + fur trim + black belt & gold buckle)
  const torso = new THREE.Group();
  torso.position.set(0, 0.15, 0);
  root.add(torso);

  const bellyGeo = trackGeo(
    mergeColoredParts([
      spherePart(0.42, 14, 10, 1.08, 0.98, 1.02, 0, 0.34, 0.06, 0xc92531),
      // White plush fur trim bottom & vertical coat strip
      {
        geo: (() => {
          const g = new THREE.TorusGeometry(0.39, 0.055, 7, 16);
          g.rotateX(Math.PI / 2);
          g.translate(0, 0.06, 0.06);
          return g;
        })(),
        color: 0xf7f7fa,
      },
      boxPart(0.10, 0.42, 0.06, 0, 0.36, 0.44, 0xf7f7fa),
      // Leather belt & gold buckle
      {
        geo: (() => {
          const g = new THREE.CylinderGeometry(0.425, 0.435, 0.095, 16);
          g.translate(0, 0.24, 0.06);
          return g;
        })(),
        color: 0x1d1f26,
      },
      boxPart(0.15, 0.12, 0.04, 0, 0.24, 0.48, 0xf2c144),
      boxPart(0.08, 0.06, 0.05, 0, 0.24, 0.485, 0x1d1f26),
    ]),
  );
  const bellyMesh = new THREE.Mesh(bellyGeo, mats.vertexToon);
  bellyMesh.castShadow = true;
  bellyMesh.receiveShadow = true;
  torso.add(bellyMesh);

  // Head group (y = 0.87 above torso -> ~1.02 above seat)
  const head = new THREE.Group();
  head.position.set(0, 0.82, 0.04);
  torso.add(head);

  const headParts: ColoredPart[] = [
    // Plump head
    spherePart(0.27, 14, 10, 1.04, 0.96, 1.0, 0, 0.16, 0, 0xf7c5a6),
    // Rosy cheeks
    spherePart(0.055, 8, 6, 1.1, 0.85, 0.7, -0.14, 0.12, 0.21, 0xee857e),
    spherePart(0.055, 8, 6, 1.1, 0.85, 0.7, 0.14, 0.12, 0.21, 0xee857e),
    // Big bushy stylized beard + mustache
    spherePart(0.21, 10, 8, 1.12, 0.95, 0.78, 0, -0.02, 0.16, 0xf6f8fc),
    spherePart(0.14, 8, 6, 1.0, 1.1, 0.7, 0, -0.17, 0.18, 0xf6f8fc),
    spherePart(0.08, 8, 6, 1.25, 0.65, 0.75, -0.085, 0.075, 0.25, 0xffffff),
    spherePart(0.08, 8, 6, 1.25, 0.65, 0.75, 0.085, 0.075, 0.25, 0xffffff),
    // Bushy eyebrows
    boxPart(0.095, 0.032, 0.04, -0.095, 0.245, 0.24, 0xffffff, 0, 0, 0.14),
    boxPart(0.095, 0.032, 0.04, 0.095, 0.245, 0.24, 0xffffff, 0, 0, -0.14),
    // Eyes
    spherePart(0.028, 8, 6, 1, 1.15, 0.7, -0.092, 0.185, 0.242, 0x1b1e28),
    spherePart(0.028, 8, 6, 1, 1.15, 0.7, 0.092, 0.185, 0.242, 0x1b1e28),
    // Droopy Santa hat base & cone (merged into headMesh)
    {
      geo: (() => {
        const g = new THREE.TorusGeometry(0.255, 0.055, 7, 16);
        g.rotateX(Math.PI / 2);
        g.rotateZ(-0.14);
        g.translate(-0.02, 0.34, -0.01);
        return g;
      })(),
      color: 0xf7f8fc,
    },
    {
      geo: (() => {
        const g = new THREE.ConeGeometry(0.24, 0.36, 12);
        g.rotateZ(-0.26);
        g.translate(-0.07, 0.51, -0.04);
        return g;
      })(),
      color: 0xc92531,
    },
  ];
  const headMesh = new THREE.Mesh(trackGeo(mergeColoredParts(headParts)), mats.vertexToon);
  headMesh.castShadow = true;
  head.add(headMesh);

  // Iconic shiny rosy-red tipsy nose (separate toon mesh with bright color)
  const noseGeo = trackGeo(new THREE.SphereGeometry(0.056, 10, 8));
  const noseMat = trackMat(
    mats.createUniqueToon({ color: 0xe83137, emissive: 0x550808, emissiveIntensity: 0.45 }),
  );
  const noseMesh = new THREE.Mesh(noseGeo, noseMat);
  noseMesh.position.set(0, 0.135, 0.275);
  noseMesh.scale.set(1.12, 0.92, 1.0);
  head.add(noseMesh);

  // Half-lidded upper eyelids merged into 1 draw call (pivoted around eye height)
  const eyelidsGeo = trackGeo(
    mergeColoredParts([-0.092, 0.092].map((sx) => {
      const g = new THREE.SphereGeometry(0.034, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
      g.translate(sx, 0, 0);
      return { geo: g, color: 0xe8af8f };
    })),
  );
  const eyelids = new THREE.Mesh(eyelidsGeo, mats.vertexToon);
  eyelids.position.set(0, 0.187, 0.244);
  eyelids.rotation.x = 0.25; // half-lidded tipsy look by default
  head.add(eyelids);

  // KO swirl eye discs (hidden unless KO)
  const swirlTex = createSwirlEyeTexture();
  textures.push(swirlTex);
  const swirlMat = trackMat(new THREE.MeshBasicMaterial({ map: swirlTex }));
  const swirlGeo = trackGeo(new THREE.CircleGeometry(0.042, 12));
  const swirlEyes = new THREE.Group();
  swirlEyes.visible = false;
  const swirlL = new THREE.Mesh(swirlGeo, swirlMat);
  swirlL.position.set(-0.092, 0.185, 0.272);
  const swirlR = new THREE.Mesh(swirlGeo, swirlMat);
  swirlR.position.set(0.092, 0.185, 0.272);
  swirlEyes.add(swirlL, swirlR);
  head.add(swirlEyes);

  // Droopy floppy hat tip + fluffy pom-pom (pivots for bouncy wobble)
  const hatTip = new THREE.Group();
  hatTip.position.set(-0.14, 0.65, -0.06);
  head.add(hatTip);
  const tipGeo = trackGeo(
    mergeColoredParts([
      {
        geo: (() => {
          const g = new THREE.ConeGeometry(0.085, 0.25, 8);
          g.rotateZ(-1.35);
          g.translate(-0.11, -0.04, 0.02);
          return g;
        })(),
        color: 0xc92531,
      },
      spherePart(0.068, 8, 6, 1, 1, 1, -0.23, -0.09, 0.03, 0xf7f8fc),
    ]),
  );
  const tipMesh = new THREE.Mesh(tipGeo, mats.vertexToon);
  tipMesh.castShadow = true;
  hatTip.add(tipMesh);

  // 4 Cartoon Pink Bump Domes stacked on top of Santa's head (clear of droopy hat tip)
  const bumpGeo = trackGeo(new THREE.SphereGeometry(0.082, 12, 8));
  const bumpMat = trackMat(
    mats.createUniqueToon({ color: 0xff7b9c, emissive: 0x3b0c18, emissiveIntensity: 0.2 }),
  );
  const bumps: BumpSlot[] = [];
  for (let i = 0; i < 4; i++) {
    const bm = new THREE.Mesh(bumpGeo, bumpMat);
    bm.position.set(0.09 + (i % 2 === 0 ? -0.015 : 0.015), 0.44 + i * 0.115, 0.04);
    bm.scale.set(0, 0, 0);
    bm.visible = false;
    head.add(bm);
    bumps.push({
      mesh: bm,
      spring: new Spring(185, 10, 0),
      wobblePhase: i * 1.6,
    });
  }

  // Orbiting KO stars above Santa's head (merged into 1 draw call)
  const koStars = new THREE.Group();
  koStars.position.set(0, 0.62, 0.04);
  koStars.visible = false;
  const starMat = trackMat(
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.5, 0.35), toneMapped: false }),
  );
  const koStarParts: ColoredPart[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const g = new THREE.OctahedronGeometry(0.042, 0);
    g.scale(1, 1.25, 0.5);
    g.translate(Math.cos(a) * 0.34, Math.sin(a * 2) * 0.04, Math.sin(a) * 0.34);
    koStarParts.push({ geo: g, color: 0xffffff });
  }
  koStars.add(new THREE.Mesh(trackGeo(mergeColoredParts(koStarParts)), starMat));
  head.add(koStars);

  // Snore bubble & floating Zzz (for A06_santaAsleep)
  const snoreGeo = trackGeo(new THREE.SphereGeometry(0.075, 10, 8));
  const snoreMat = trackMat(
    new THREE.MeshToonMaterial({
      color: 0xc2e6ff,
      gradientMap: mats.gradientMap,
      transparent: true,
      opacity: 0.68,
    }),
  );
  const snoreBubble = new THREE.Mesh(snoreGeo, snoreMat);
  snoreBubble.position.set(0.03, 0.04, 0.31);
  snoreBubble.visible = false;
  head.add(snoreBubble);

  const zzzTex = createZzzTexture();
  textures.push(zzzTex);
  const zzzMat = trackMat(new THREE.MeshBasicMaterial({ map: zzzTex, transparent: true }));
  const zzzGeo = trackGeo(new THREE.PlaneGeometry(0.11, 0.11));
  const zzzGroup = new THREE.Group();
  zzzGroup.position.set(0.15, 0.28, 0.25);
  zzzGroup.visible = false;
  for (let i = 0; i < 3; i++) {
    const zm = new THREE.Mesh(zzzGeo, zzzMat);
    zm.position.set(i * 0.08, i * 0.11, 0);
    zm.scale.setScalar(0.75 + i * 0.15);
    zzzGroup.add(zm);
  }
  head.add(zzzGroup);

  // Snow face puffs (for A05_santaHitPlain)
  const snowFacePuff = new THREE.Group();
  snowFacePuff.visible = false;
  const puffGeo = trackGeo(
    mergeColoredParts([
      spherePart(0.095, 8, 6, 1.2, 0.9, 0.7, 0, 0.13, 0.29, 0xf2f8ff),
      spherePart(0.065, 8, 6, 1.1, 0.9, 0.7, -0.11, 0.19, 0.26, 0xe8f3ff),
      spherePart(0.065, 8, 6, 1.1, 0.9, 0.7, 0.11, 0.16, 0.26, 0xe8f3ff),
    ]),
  );
  snowFacePuff.add(new THREE.Mesh(puffGeo, mats.vertexToon));
  head.add(snowFacePuff);

  // Left Arm (with heldItemAnchor for A03_santaUseItem)
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.42, 0.56, 0.06);
  torso.add(leftArm);
  const leftArmGeo = trackGeo(
    mergeColoredParts([
      {
        geo: (() => {
          const g = new THREE.CapsuleGeometry(0.095, 0.28, 4, 8);
          g.translate(0, -0.16, 0.08);
          g.rotateX(-0.65);
          return g;
        })(),
        color: 0xc92531,
      },
      spherePart(0.095, 8, 6, 1, 0.9, 1.1, 0, -0.18, 0.22, 0xf7f7fa),
      spherePart(0.085, 8, 6, 0.95, 0.85, 1.15, 0, -0.22, 0.30, 0x2a2d36),
    ]),
  );
  const leftArmMesh = new THREE.Mesh(leftArmGeo, mats.vertexToon);
  leftArmMesh.castShadow = true;
  leftArm.add(leftArmMesh);

  const heldItemAnchor = new THREE.Group();
  heldItemAnchor.position.set(0.02, -0.22, 0.36);
  leftArm.add(heldItemAnchor);

  // Right Arm holding Eggnog Mug
  const rightArm = new THREE.Group();
  rightArm.position.set(0.42, 0.56, 0.06);
  torso.add(rightArm);
  const rightArmGeo = trackGeo(
    mergeColoredParts([
      {
        geo: (() => {
          const g = new THREE.CapsuleGeometry(0.095, 0.28, 4, 8);
          g.translate(0, -0.16, 0.08);
          g.rotateX(-0.75);
          return g;
        })(),
        color: 0xc92531,
      },
      spherePart(0.095, 8, 6, 1, 0.9, 1.1, 0, -0.16, 0.24, 0xf7f7fa),
      spherePart(0.085, 8, 6, 0.95, 0.85, 1.15, 0, -0.19, 0.32, 0x2a2d36),
    ]),
  );
  const rightArmMesh = new THREE.Mesh(rightArmGeo, mats.vertexToon);
  rightArmMesh.castShadow = true;
  rightArm.add(rightArmMesh);

  const mugGroup = new THREE.Group();
  mugGroup.position.set(-0.04, -0.16, 0.37);
  rightArm.add(mugGroup);

  const mugProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.068, 0),
    new THREE.Vector2(0.075, 0.12),
    new THREE.Vector2(0.062, 0.135),
    new THREE.Vector2(0.056, 0.115),
    new THREE.Vector2(0, 0.115),
  ];
  const mugHandle = new THREE.TorusGeometry(0.042, 0.012, 6, 10);
  mugHandle.translate(0.072, 0.065, 0);
  const mugGeo = trackGeo(
    mergeColoredParts([
      { geo: new THREE.LatheGeometry(mugProfile, 12), color: 0x2c6b47 },
      { geo: mugHandle, color: 0xf4ead5 },
      // Creamy eggnog foam + cinnamon stick
      {
        geo: (() => {
          const g = new THREE.CylinderGeometry(0.056, 0.056, 0.025, 10);
          g.translate(0, 0.122, 0);
          return g;
        })(),
        color: 0xfff3d1,
      },
      boxPart(0.014, 0.07, 0.014, 0.02, 0.145, 0.01, 0x8a4d24, 0, 0, -0.35),
    ]),
  );
  const mugMesh = new THREE.Mesh(mugGeo, mats.vertexToon);
  mugMesh.castShadow = true;
  mugGroup.add(mugMesh);

  const splashGeo = trackGeo(
    mergeColoredParts([
      spherePart(0.042, 6, 5, 1.2, 0.7, 1, 0.03, 0.18, 0.03, 0xfff3d1),
      spherePart(0.028, 6, 5, 1, 1, 1, -0.04, 0.22, -0.02, 0xfff3d1),
    ]),
  );
  const eggnogSplash = new THREE.Mesh(splashGeo, mats.vertexToon);
  eggnogSplash.visible = false;
  mugGroup.add(eggnogSplash);

  let currentBumpCount = 0;
  let pendingBumpCount: number | null = null;
  let pendingBumpTimer: ReturnType<typeof setTimeout> | null = null;
  let heldItemMesh: THREE.Group | null = null;
  let heldItemId: ItemId | 0 = 0;

  function applyBumps(count: number, popLatest = false) {
    const clamped = Math.max(0, Math.min(4, count));
    for (let i = 0; i < 4; i++) {
      const b = bumps[i];
      const active = i < clamped;
      b.spring.target = active ? 1 + i * 0.05 : 0;
      if (active) {
        b.mesh.visible = true;
        if (i >= currentBumpCount || (popLatest && i === clamped - 1)) {
          b.spring.position = 0.2;
          b.spring.impulse(9.5);
        }
      }
    }
    currentBumpCount = clamped;
  }

  return {
    root,
    torso,
    head,
    hatTip,
    eyelids,
    swirlEyes,
    leftArm,
    rightArm,
    heldItemAnchor,
    mugGroup,
    eggnogSplash,
    bumps,
    koStars,
    snoreBubble,
    zzzGroup,
    snowFacePuff,
    basePos,
    setBumps(count: number, popLatest = false) {
      if (pendingBumpTimer !== null) {
        clearTimeout(pendingBumpTimer);
        pendingBumpTimer = null;
      }
      pendingBumpCount = null;
      applyBumps(count, popLatest);
    },
    queueBumps(count: number) {
      const clamped = Math.max(0, Math.min(4, count));
      if (clamped <= currentBumpCount) {
        if (pendingBumpTimer !== null) {
          clearTimeout(pendingBumpTimer);
          pendingBumpTimer = null;
        }
        pendingBumpCount = null;
        applyBumps(clamped, false);
        return;
      }
      pendingBumpCount = clamped;
      if (pendingBumpTimer !== null) clearTimeout(pendingBumpTimer);
      // Fallback auto-commit for direct setTable calls without an A04_santaHitRock clip
      pendingBumpTimer = setTimeout(() => {
        pendingBumpTimer = null;
        if (pendingBumpCount !== null) {
          const next = pendingBumpCount;
          pendingBumpCount = null;
          applyBumps(next, true);
        }
      }, 150);
    },
    commitPendingBumps(popLatest = true) {
      if (pendingBumpTimer !== null) {
        clearTimeout(pendingBumpTimer);
        pendingBumpTimer = null;
      }
      if (pendingBumpCount !== null) {
        const next = pendingBumpCount;
        pendingBumpCount = null;
        applyBumps(next, popLatest);
        return;
      }
      if (popLatest) {
        for (let i = 0; i < currentBumpCount; i++) {
          bumps[i].spring.impulse(8.5);
        }
      }
    },
    setHeldItem(item: ItemId | 0) {
      if (heldItemId === item) return;
      heldItemId = item;
      if (heldItemMesh) {
        heldItemAnchor.remove(heldItemMesh);
        heldItemMesh = null;
      }
      if (item !== 0) {
        heldItemMesh = createItemMesh(item, mats, trackGeo, trackMat);
        heldItemMesh.scale.setScalar(1.15);
        heldItemAnchor.add(heldItemMesh);
      }
    },
    setKoVisual(ko: boolean) {
      swirlEyes.visible = ko;
      koStars.visible = ko;
      eyelids.visible = !ko;
    },
    updateIdleBumps(dt: number, elapsed: number, reducedMotion: boolean) {
      for (let i = 0; i < 4; i++) {
        const b = bumps[i];
        const s = Math.max(0, b.spring.update(dt));
        if (s < 0.02 && b.spring.target === 0) {
          b.mesh.visible = false;
        } else {
          b.mesh.visible = true;
          const wobble = reducedMotion ? 0 : Math.sin(elapsed * 4.2 + b.wobblePhase) * 0.06;
          b.mesh.scale.set(s * (1 + wobble), s * 0.78 * (1 - wobble * 0.7), s * (1 + wobble));
        }
      }
    },
    dispose() {
      if (pendingBumpTimer !== null) {
        clearTimeout(pendingBumpTimer);
        pendingBumpTimer = null;
      }
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}

export function buildPlayerHands(mats: MaterialLibrary): PlayerHandsRig {
  const root = new THREE.Group();
  root.name = 'PlayerHands';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  function makeMitten(mirrorX: number): THREE.Group {
    const g = new THREE.Group();
    const parts: ColoredPart[] = [
      // Forearm sleeve
      {
        geo: (() => {
          const c = new THREE.CylinderGeometry(0.052, 0.058, 0.22, 8);
          c.rotateX(Math.PI / 2);
          c.translate(0, -0.02, 0.14);
          return c;
        })(),
        color: 0x244675,
      },
      // Fluffy cream cuff
      {
        geo: (() => {
          const c = new THREE.CylinderGeometry(0.06, 0.062, 0.06, 10);
          c.rotateX(Math.PI / 2);
          c.translate(0, -0.01, 0.03);
          return c;
        })(),
        color: 0xf4ead5,
      },
      // Puffy mitten palm
      spherePart(0.068, 10, 8, 0.95, 0.58, 1.35, 0, 0, -0.06, 0xc92b37),
      // Thumb
      spherePart(0.032, 8, 6, 0.9, 0.65, 1.25, -0.058 * mirrorX, 0.01, -0.045, 0xc92b37),
    ];
    const mesh = new THREE.Mesh(trackGeo(mergeColoredParts(parts)), mats.vertexToon);
    g.add(mesh);
    return g;
  }

  const leftHand = makeMitten(-1);
  leftHand.position.set(-0.34, -0.26, -0.42);
  leftHand.rotation.set(0.18, 0.24, 0.08);
  root.add(leftHand);

  const rightHand = makeMitten(1);
  rightHand.position.set(0.34, -0.26, -0.42);
  rightHand.rotation.set(0.18, -0.24, -0.08);
  root.add(rightHand);

  const heldItemAnchor = new THREE.Group();
  heldItemAnchor.position.set(-0.04, 0.05, -0.10);
  rightHand.add(heldItemAnchor);

  // Dizzy stars ring around upper camera edge (merged into 1 draw call)
  const dizzyStars = new THREE.Group();
  dizzyStars.position.set(0, 0.20, -0.58);
  dizzyStars.visible = false;
  const starMat = trackMat(
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.75, 1.45, 0.35), toneMapped: false }),
  );
  const dizzyParts: ColoredPart[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const g = new THREE.OctahedronGeometry(0.025, 0);
    g.scale(1, 1.25, 0.5);
    g.translate(Math.cos(a) * 0.32, Math.sin(a) * 0.06, Math.sin(a) * 0.12);
    dizzyParts.push({ geo: g, color: 0xffffff });
  }
  dizzyStars.add(new THREE.Mesh(trackGeo(mergeColoredParts(dizzyParts)), starMat));
  root.add(dizzyStars);

  let heldMesh: THREE.Group | null = null;
  let heldId: ItemId | 0 = 0;
  let bumps = 0;
  let pendingBumps: number | null = null;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;

  return {
    root,
    leftHand,
    rightHand,
    heldItemAnchor,
    dizzyStars,
    setHeldItem(item: ItemId | 0) {
      if (heldId === item) return;
      heldId = item;
      if (heldMesh) {
        heldItemAnchor.remove(heldMesh);
        heldMesh = null;
      }
      if (item !== 0) {
        heldMesh = createItemMesh(item, mats, trackGeo, trackMat);
        heldMesh.scale.setScalar(1.0);
        heldItemAnchor.add(heldMesh);
      }
    },
    setBumps(count: number) {
      if (pendingTimer !== null) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
      pendingBumps = null;
      bumps = Math.max(0, Math.min(4, count));
      dizzyStars.visible = bumps >= 2;
    },
    queueBumps(count: number) {
      const clamped = Math.max(0, Math.min(4, count));
      if (clamped <= bumps) {
        if (pendingTimer !== null) {
          clearTimeout(pendingTimer);
          pendingTimer = null;
        }
        pendingBumps = null;
        bumps = clamped;
        dizzyStars.visible = bumps >= 2;
        return;
      }
      pendingBumps = clamped;
      if (pendingTimer !== null) clearTimeout(pendingTimer);
      pendingTimer = setTimeout(() => {
        pendingTimer = null;
        if (pendingBumps !== null) {
          bumps = pendingBumps;
          pendingBumps = null;
          dizzyStars.visible = bumps >= 2;
        }
      }, 150);
    },
    commitPendingBumps() {
      if (pendingTimer !== null) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
      if (pendingBumps !== null) {
        bumps = pendingBumps;
        pendingBumps = null;
        dizzyStars.visible = bumps >= 2;
      }
    },
    update(elapsed: number, reducedMotion: boolean) {
      if (dizzyStars.visible) {
        dizzyStars.rotation.z = reducedMotion ? 0 : Math.sin(elapsed * 2.2) * 0.08 * (bumps / 4);
        dizzyStars.rotation.y = reducedMotion ? 0 : elapsed * 2.6;
      }
    },
    dispose() {
      if (pendingTimer !== null) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

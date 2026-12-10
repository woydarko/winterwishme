import * as THREE from 'three';
import type { ItemId } from '../game/types';
import { MaterialLibrary, mergeColoredParts, type ColoredPart } from './materials';
import { createItemMesh } from './props';
import { Spring } from './spring';
import { applyStylizedMaterials, TABLE_LAYOUT, type LoadedAssetCatalog } from './assetCatalog';

const X_AXIS = new THREE.Vector3(1, 0, 0);

export interface BumpSlot {
  mesh: THREE.Mesh;
  spring: Spring;
  wobblePhase: number;
}

export type SantaActionName =
  | 'Idle'
  | 'SipMug'
  | 'Hiccup'
  | 'Laugh'
  | 'Thinking'
  | 'HitStagger'
  | 'FallKO'
  | 'Doze'
  | 'ItemReach';

export interface SantaRig {
  root: THREE.Group;
  torso: THREE.Object3D;
  bellyBone: THREE.Object3D;
  head: THREE.Object3D;
  beardUpperBone: THREE.Object3D;
  beardLowerBone: THREE.Object3D;
  hatTip: THREE.Object3D;
  eyelids: THREE.Object3D;
  swirlEyes: THREE.Group;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  /** Knuckle-line bones (Meshy body): local rotation.x curls the fingers. Groups on the procedural fallback. */
  fingersL: THREE.Object3D;
  fingersR: THREE.Object3D;
  heldItemAnchor: THREE.Group;
  mugGroup: THREE.Object3D;
  eggnogSplash: THREE.Mesh;
  bumps: BumpSlot[];
  koStars: THREE.Group;
  snoreBubble: THREE.Mesh;
  zzzGroup: THREE.Group;
  snowFacePuff: THREE.Group;
  basePos: THREE.Vector3;
  hasSkeletalRig: boolean;
  playAction(name: SantaActionName, opts?: { loop?: boolean; fadeSec?: number; timeScale?: number }): void;
  stopAction(name: SantaActionName, fadeSec?: number): void;
  updateMixer(dt: number, reducedMotion?: boolean): void;
  setBumps(count: number, popLatest?: boolean): void;
  queueBumps(count: number): void;
  commitPendingBumps(popLatest?: boolean): void;
  shrinkTopBump(): void;
  setHeldItem(item: ItemId | 0): void;
  setKoVisual(ko: boolean): void;
  impulseSecondary(bellyKick: number, beardKick: number, hatKick: number): void;
  updateIdleBumps(dt: number, elapsed: number, reducedMotion: boolean): void;
  dispose(): void;
}

export interface PlayerHandsRig {
  root: THREE.Group;
  leftHand: THREE.Group;
  rightHand: THREE.Group;
  heldItemAnchor: THREE.Group;
  leftHeldItemAnchor: THREE.Group;
  dizzyStars: THREE.Group;
  setHeldItem(item: ItemId | 0): void;
  setLeftHeldItem(item: ItemId | 0): void;
  setBumps(count: number): void;
  queueBumps(count: number): void;
  commitPendingBumps(): void;
  calmDizzyStars(): void;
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
): ColoredPart {
  const geo = new THREE.BoxGeometry(w, h, d);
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

export function buildSanta(mats: MaterialLibrary, catalog?: LoadedAssetCatalog): SantaRig {
  const basePos = TABLE_LAYOUT.santaBasePos.clone();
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

  let torso: THREE.Object3D;
  let bellyBone: THREE.Object3D;
  let head: THREE.Object3D;
  let beardUpperBone: THREE.Object3D;
  let beardLowerBone: THREE.Object3D;
  let hatTip: THREE.Object3D;
  let leftArm: THREE.Object3D;
  let rightArm: THREE.Object3D;
  let mugGroup: THREE.Object3D;
  let fingersL: THREE.Object3D = new THREE.Group();
  let fingersR: THREE.Object3D = new THREE.Group();
  let headAttach: THREE.Group;
  let heldItemAnchor: THREE.Group;
  let mixer: THREE.AnimationMixer | null = null;
  const actions = new Map<SantaActionName, THREE.AnimationAction>();
  let isMeshySanta = false; // its face has its own eyes: no procedural eyelids
  let additiveBreathAction: THREE.AnimationAction | null = null;
  let activeBaseAction: SantaActionName | null = null;
  let hasSkeletalRig = false;
  /** Last mixer-written rotation of each procedurally layered bone (see updateMixer). */
  const mixerPose: { bone: THREE.Object3D; q: THREE.Quaternion }[] = [];
  let fingerClock = 0;
  const fingerQ = new THREE.Quaternion();

  if (catalog?.santa) {
    hasSkeletalRig = true;
    const santaScene = catalog.santa.scene;
    applyStylizedMaterials(santaScene, mats, {
      castShadow: true,
      receiveShadow: true,
      rimStrength: 0.30,
      allowPhysical: false,
    });
    // Keep rosy nose bright & glossy
    const noseObj = santaScene.getObjectByName('SantaHead');
    if (noseObj) {
      noseObj.castShadow = true;
    }
    // Hide baked single-side Eyelids mesh from GLB so symmetric procedural eyelids animate cleanly
    const glbLids = santaScene.getObjectByName('Eyelids');
    if (glbLids) glbLids.visible = false;

    root.add(santaScene);

    torso = santaScene.getObjectByName('Chest') ?? santaScene;
    bellyBone = santaScene.getObjectByName('Belly') ?? torso;
    head = santaScene.getObjectByName('Head') ?? santaScene;
    beardUpperBone = santaScene.getObjectByName('BeardUpper') ?? head;
    beardLowerBone = santaScene.getObjectByName('BeardLower') ?? beardUpperBone;
    hatTip = santaScene.getObjectByName('HatTip') ?? head;
    leftArm = santaScene.getObjectByName('UpperArm_L') ?? torso;
    rightArm = santaScene.getObjectByName('UpperArm_R') ?? torso;
    mugGroup = santaScene.getObjectByName('EggnogAnchor_R') ?? rightArm;
    // The Meshy body on the original rig (art/blender/santa_meshy.py) has its own eyes.
    isMeshySanta = !!santaScene.getObjectByName('SantaMeshyBody');

    headAttach = new THREE.Group();
    head.add(headAttach);

    heldItemAnchor = new THREE.Group();
    const handL = santaScene.getObjectByName('Hand_L') ?? leftArm;
    fingersL = santaScene.getObjectByName('Fingers_L') ?? fingersL;
    fingersR = santaScene.getObjectByName('Fingers_R') ?? fingersR;
    heldItemAnchor.position.set(0, 0.08, 0.04);
    handL.add(heldItemAnchor);

    mixer = new THREE.AnimationMixer(santaScene);
    const clipNames: SantaActionName[] = [
      'Idle',
      'SipMug',
      'Hiccup',
      'Laugh',
      'Thinking',
      'HitStagger',
      'FallKO',
      'Doze',
      'ItemReach',
    ];
    for (const name of clipNames) {
      const clip = THREE.AnimationClip.findByName(catalog.santa.animations, name);
      if (clip) {
        const act = mixer.clipAction(clip);
        actions.set(name, act);
      }
    }
    const idleAct = actions.get('Idle');
    if (idleAct) {
      idleAct.loop = THREE.LoopRepeat;
      idleAct.play();
      activeBaseAction = 'Idle';
      // Additive breathing layer on top of Idle / Thinking / Doze
      const idleClip = THREE.AnimationClip.findByName(catalog.santa.animations, 'Idle');
      if (idleClip) {
        const additiveClip = THREE.AnimationUtils.makeClipAdditive(idleClip.clone(), 0, idleClip);
        additiveBreathAction = mixer.clipAction(additiveClip);
        additiveBreathAction.blendMode = THREE.AdditiveAnimationBlendMode;
        additiveBreathAction.loop = THREE.LoopRepeat;
        additiveBreathAction.setEffectiveWeight(0.32);
        additiveBreathAction.play();
      }
    }
    for (const bone of new Set([torso, bellyBone, head, beardUpperBone, beardLowerBone, hatTip, leftArm, rightArm])) {
      mixerPose.push({ bone, q: bone.quaternion.clone() });
    }
  } else {
    // Minimal procedural fallback for Node unit tests
    torso = new THREE.Group();
    torso.position.set(0, 0.15, 0);
    root.add(torso);
    bellyBone = new THREE.Group();
    torso.add(bellyBone);
    const bellyGeo = trackGeo(mergeColoredParts([spherePart(0.46, 10, 8, 1.05, 0.98, 1.05, 0, 0.34, 0.05, 0xc92531)]));
    const bellyMesh = new THREE.Mesh(bellyGeo, mats.vertexToon);
    bellyMesh.castShadow = true;
    torso.add(bellyMesh);

    head = new THREE.Group();
    head.position.set(0, 0.88, 0.06);
    torso.add(head);
    const headGeo = trackGeo(mergeColoredParts([spherePart(0.26, 10, 8, 1, 0.96, 1, 0, 0.16, 0, 0xf7c5a6)]));
    head.add(new THREE.Mesh(headGeo, mats.vertexToon));
    headAttach = new THREE.Group();
    head.add(headAttach);
    beardUpperBone = new THREE.Group();
    beardLowerBone = new THREE.Group();
    head.add(beardUpperBone);
    beardUpperBone.add(beardLowerBone);

    hatTip = new THREE.Group();
    head.add(hatTip);
    leftArm = new THREE.Group();
    leftArm.position.set(-0.42, 0.56, 0.06);
    torso.add(leftArm);
    rightArm = new THREE.Group();
    rightArm.position.set(0.42, 0.56, 0.06);
    torso.add(rightArm);
    mugGroup = new THREE.Group();
    rightArm.add(mugGroup);
    heldItemAnchor = new THREE.Group();
    heldItemAnchor.position.set(0.02, -0.22, 0.36);
    leftArm.add(heldItemAnchor);
  }

  const fingersRest = [fingersL.quaternion.clone(), fingersR.quaternion.clone()];

  // Symmetric animated upper eyelids attached to Head bone (closed geometry, FrontSide safe)
  const eyelidsGeo = trackGeo(
    mergeColoredParts(
      [-0.090, 0.090].map((sx) => {
        const g = new THREE.SphereGeometry(0.032, 8, 6);
        g.scale(1.05, 0.72, 0.92);
        g.translate(sx, 0.02, 0); // upper lid: rests over the top of the eye, rotation.x swings it down to blink
        return { geo: g, color: 0xe8af8f };
      }),
    ),
  );
  const eyelids = new THREE.Mesh(eyelidsGeo, mats.vertexToon);
  eyelids.position.set(0, 0.194, 0.224);
  eyelids.rotation.x = 0.25;
  eyelids.visible = !isMeshySanta;
  headAttach.add(eyelids);

  // The Meshy face paints its eyes in the texture: skin lids with a lash curve drop over them from the brow line.
  // How far they close follows eyelids.rotation.x, which the animator already drives (blink, squint, asleep).
  let meshyLids: THREE.Mesh | null = null;
  let meshyLash: THREE.Mesh | null = null;
  let eyeFace: THREE.SkinnedMesh | null = null;
  const eyeVerts: number[] = [];
  const eyeRest = new THREE.Vector3();
  const eyeNow = new THREE.Vector3();
  const eyeTmp = new THREE.Vector3();
  /** Mean skinned position of the eye vertices, in headAttach space (world matrices must be current). */
  const eyeCentre = (out: THREE.Vector3) => {
    out.set(0, 0, 0);
    for (const i of eyeVerts) out.add(eyeFace!.getVertexPosition(i, eyeTmp).applyMatrix4(eyeFace!.matrixWorld));
    return headAttach.worldToLocal(out.divideScalar(eyeVerts.length));
  };
  if (isMeshySanta) {
    const parts: ColoredPart[] = [];
    const lashParts: ColoredPart[] = [];
    for (const sx of [-0.045, 0.055]) {
      const lid = new THREE.SphereGeometry(0.03, 12, 8);
      lid.scale(1.2, 0.76, 0.55);
      lid.translate(sx, -0.0228, 0); // top edge at the group origin, so scale.y closes it downwards
      parts.push({ geo: lid, color: 0xd48d77 });
      const lash = new THREE.TorusGeometry(0.026, 0.0034, 4, 12, Math.PI);
      lash.rotateZ(Math.PI); // a closed-eye "u"
      lash.translate(sx, -0.016, 0.012);
      lashParts.push({ geo: lash, color: 0x4a2a22 });
    }
    meshyLids = new THREE.Mesh(trackGeo(mergeColoredParts(parts)), mats.vertexToon);
    meshyLids.position.set(0, 0.247, 0.205);
    meshyLids.visible = false;
    headAttach.add(meshyLids);
    // the closed-eye curve only once the lid is nearly down: a half lid (squint) keeps the pupils showing
    meshyLash = new THREE.Mesh(trackGeo(mergeColoredParts(lashParts)), mats.vertexToon);
    meshyLids.add(meshyLash);
    // The face is not rigid on the Head bone (mixed weights drift ~3 cm in a deep nod), so the lids follow a few
    // skinned eye vertices, picked nearest to the eye centres while the rig is still in its rest pose.
    const face = catalog?.santa?.scene.getObjectByName('SantaMeshyBody');
    if (face instanceof THREE.SkinnedMesh) {
      root.updateMatrixWorld(true);
      const pos = face.geometry.getAttribute('position');
      const v = new THREE.Vector3();
      for (const sx of [-0.045, 0.055]) {
        const eye = face.worldToLocal(headAttach.localToWorld(new THREE.Vector3(sx, 0.222, 0.207)));
        const near: { i: number; d: number }[] = [];
        for (let i = 0; i < pos.count; i++) near.push({ i, d: v.fromBufferAttribute(pos, i).distanceToSquared(eye) });
        near.sort((a, b) => a.d - b.d);
        eyeVerts.push(...near.slice(0, 3).map((n) => n.i));
      }
      eyeFace = face;
      eyeCentre(eyeRest);
    }
  }

  // KO swirl eye discs
  const swirlTex = createSwirlEyeTexture();
  textures.push(swirlTex);
  const swirlMat = trackMat(new THREE.MeshBasicMaterial({ map: swirlTex }));
  const swirlGeo = trackGeo(new THREE.CircleGeometry(0.042, 12));
  const swirlEyes = new THREE.Group();
  swirlEyes.visible = false;
  const swirlL = new THREE.Mesh(swirlGeo, swirlMat);
  swirlL.position.set(-0.090, 0.192, 0.258);
  const swirlR = new THREE.Mesh(swirlGeo, swirlMat);
  swirlR.position.set(0.090, 0.192, 0.258);
  swirlEyes.add(swirlL, swirlR);
  headAttach.add(swirlEyes);
  if (isMeshySanta) {
    // over the Meshy face's painted eyes (the procedural ones sat lower and wider)
    swirlL.position.set(-0.045, 0.222, 0.222);
    swirlR.position.set(0.055, 0.222, 0.222);
    swirlL.scale.setScalar(0.78);
    swirlR.scale.setScalar(0.78);
  }

  // 4 Cartoon Pink Bump Domes stacked on top of Santa's Head bone
  const bumpGeo = trackGeo(new THREE.SphereGeometry(0.082, 12, 8));
  const bumpMat = trackMat(
    mats.createUniqueToon({ color: 0xff7b9c, emissive: 0x3b0c18, emissiveIntensity: 0.2 }),
  );
  const bumps: BumpSlot[] = [];
  for (let i = 0; i < 4; i++) {
    const bm = new THREE.Mesh(bumpGeo, bumpMat);
    bm.position.set(0.08 + (i % 2 === 0 ? -0.015 : 0.015), 0.48 + i * 0.105, 0.02);
    bm.scale.set(0, 0, 0);
    bm.visible = false;
    headAttach.add(bm);
    bumps.push({
      mesh: bm,
      spring: new Spring(185, 10, 0),
      wobblePhase: i * 1.6,
    });
  }

  // Orbiting KO stars above Santa's head
  const koStars = new THREE.Group();
  koStars.position.set(0, 0.70, 0.04);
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
  headAttach.add(koStars);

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
  snoreBubble.position.set(0.03, 0.04, 0.29);
  snoreBubble.visible = false;
  headAttach.add(snoreBubble);

  const zzzTex = createZzzTexture();
  textures.push(zzzTex);
  const zzzMat = trackMat(new THREE.MeshBasicMaterial({ map: zzzTex, transparent: true }));
  const zzzGeo = trackGeo(new THREE.PlaneGeometry(0.11, 0.11));
  const zzzGroup = new THREE.Group();
  zzzGroup.position.set(0.16, 0.28, 0.24);
  zzzGroup.visible = false;
  for (let i = 0; i < 3; i++) {
    const zm = new THREE.Mesh(zzzGeo, zzzMat);
    zm.position.set(i * 0.08, i * 0.11, 0);
    zm.scale.setScalar(0.75 + i * 0.15);
    zzzGroup.add(zm);
  }
  headAttach.add(zzzGroup);

  // Snow face puffs (for A05_santaHitPlain)
  const snowFacePuff = new THREE.Group();
  snowFacePuff.visible = false;
  const puffGeo = trackGeo(
    mergeColoredParts([
      spherePart(0.095, 8, 6, 1.2, 0.9, 0.7, 0, 0.12, 0.27, 0xf2f8ff),
      spherePart(0.065, 8, 6, 1.1, 0.9, 0.7, -0.11, 0.18, 0.24, 0xe8f3ff),
      spherePart(0.065, 8, 6, 1.1, 0.9, 0.7, 0.11, 0.15, 0.24, 0xe8f3ff),
    ]),
  );
  snowFacePuff.add(new THREE.Mesh(puffGeo, mats.vertexToon));
  headAttach.add(snowFacePuff);

  // Eggnog splash attached to right hand / mug
  const splashGeo = trackGeo(
    mergeColoredParts([
      spherePart(0.042, 6, 5, 1.2, 0.7, 1, 0.03, 0.14, 0.03, 0xfff3d1),
      spherePart(0.028, 6, 5, 1, 1, 1, -0.04, 0.18, -0.02, 0xfff3d1),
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

  const bellySpring = new Spring(140, 9, 0);
  const beardSpring = new Spring(125, 8, 0);
  const hatSpring = new Spring(110, 7, 0);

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
    bellyBone,
    head,
    beardUpperBone,
    beardLowerBone,
    hatTip,
    eyelids,
    swirlEyes,
    leftArm,
    rightArm,
    fingersL,
    fingersR,
    heldItemAnchor,
    mugGroup,
    eggnogSplash,
    bumps,
    koStars,
    snoreBubble,
    zzzGroup,
    snowFacePuff,
    basePos,
    hasSkeletalRig,
    playAction(name, opts = {}) {
      const act = actions.get(name);
      if (!act) return;
      const loop = opts.loop ?? (name === 'Idle' || name === 'Thinking' || name === 'Doze');
      const fadeSec = opts.fadeSec ?? 0.18;
      act.reset();
      act.loop = loop ? THREE.LoopRepeat : THREE.LoopOnce;
      act.clampWhenFinished = !loop;
      act.timeScale = opts.timeScale ?? 1;
      act.enabled = true;
      act.setEffectiveWeight(1);
      if (activeBaseAction && activeBaseAction !== name) {
        const prev = actions.get(activeBaseAction);
        if (prev && prev.isRunning()) {
          prev.crossFadeTo(act, fadeSec, false);
        } else {
          act.fadeIn(fadeSec);
        }
      } else {
        act.fadeIn(fadeSec);
      }
      act.play();
      activeBaseAction = name;
    },
    stopAction(name, fadeSec = 0.2) {
      const act = actions.get(name);
      if (!act || !act.isRunning()) return;
      act.fadeOut(fadeSec);
      if (activeBaseAction === name) {
        const idle = actions.get('Idle');
        if (idle) {
          idle.reset().fadeIn(fadeSec).play();
          activeBaseAction = 'Idle';
        } else {
          activeBaseAction = null;
        }
      }
    },
    updateMixer(dt, reducedMotion = false) {
      if (additiveBreathAction) {
        additiveBreathAction.setEffectiveWeight(reducedMotion ? 0 : 0.32);
      }
      // PropertyMixer only writes a bone when its mixed value changed since last frame, so on a static pose (a
      // clamped LoopOnce clip) the procedural `rotation +=` layers would pile up every frame and spin the arms.
      // Restore the last mixer pose first: procedural offsets stay per-frame.
      for (const p of mixerPose) p.bone.quaternion.copy(p.q);
      mixer?.update(dt);
      for (const p of mixerPose) p.q.copy(p.bone.quaternion);
      // No clip keys the fingers: set them absolutely each frame (loops may add a curl on top afterwards).
      fingerClock += reducedMotion ? 0 : dt;
      const t = fingerClock;
      // left hand: slow relaxed breathing curl, with a short fidget now and then
      const fidget = Math.max(0, Math.sin(t * 0.45)) ** 4 * Math.sin(t * 6.2);
      fingersL.quaternion.copy(fingersRest[0]).multiply(
        fingerQ.setFromAxisAngle(X_AXIS, 0.18 + 0.12 * Math.sin(t * 1.3) + 0.12 * fidget),
      );
      // mug hand: three light taps on the mug every ~5 s
      const cycle = t % 5.2;
      const tap = cycle < 0.9 ? Math.max(0, Math.sin(cycle * Math.PI * (3 / 0.9))) : 0;
      fingersR.quaternion.copy(fingersRest[1]).multiply(fingerQ.setFromAxisAngle(X_AXIS, 0.22 * tap + 0.03 * Math.sin(t * 1.1)));
    },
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
    shrinkTopBump() {
      // Visually shrinks the topmost active bump during Snow Compress animation
      const topIdx = currentBumpCount - 1;
      if (topIdx >= 0 && bumps[topIdx]) {
        bumps[topIdx].spring.target = 0;
        bumps[topIdx].spring.impulse(-4.0);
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
        heldItemMesh = createItemMesh(item, mats, trackGeo, trackMat, catalog);
        heldItemMesh.scale.setScalar(1.05);
        heldItemAnchor.add(heldItemMesh);
      }
    },
    setKoVisual(ko: boolean) {
      swirlEyes.visible = ko;
      koStars.visible = ko;
      eyelids.visible = !ko && !isMeshySanta;
    },
    impulseSecondary(bellyKick: number, beardKick: number, hatKick: number) {
      bellySpring.impulse(bellyKick);
      beardSpring.impulse(beardKick);
      hatSpring.impulse(hatKick);
    },
    updateIdleBumps(dt: number, elapsed: number, reducedMotion: boolean) {
      const bellyVal = reducedMotion ? 0 : bellySpring.update(dt);
      const beardVal = reducedMotion ? 0 : beardSpring.update(dt);
      const hatVal = reducedMotion ? 0 : hatSpring.update(dt);

      if (meshyLids) {
        const shut = THREE.MathUtils.clamp((eyelids.rotation.x - 0.25) / 1.1, 0, 1); // 0.25 open .. 1.35 shut
        meshyLids.visible = shut > 0.04 && !swirlEyes.visible;
        meshyLids.scale.y = shut;
        meshyLash!.visible = shut > 0.8;
        if ((meshyLids.visible || swirlEyes.visible) && eyeFace) {
          root.updateMatrixWorld(true); // this frame's pose: the renderer only updates matrices after this
          swirlEyes.position.copy(eyeCentre(eyeNow)).sub(eyeRest);
          meshyLids.position.set(0, 0.247, 0.205).add(swirlEyes.position);
        }
      }

      if (!reducedMotion && hasSkeletalRig) {
        const idleBreath = Math.sin(elapsed * 2.0) * 0.028;
        bellyBone.rotation.x += idleBreath + bellyVal * 0.18;
        beardUpperBone.rotation.x += beardVal * 0.22 + Math.sin(elapsed * 2.0 - 0.4) * 0.015;
        beardLowerBone.rotation.x -= beardVal * 0.14;
        hatTip.rotation.y += hatVal * 0.24;
      }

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
      mixer?.stopAllAction();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}

export function buildPlayerHands(mats: MaterialLibrary, catalog?: LoadedAssetCatalog): PlayerHandsRig {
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

  let leftHand: THREE.Group;
  let rightHand: THREE.Group;
  let heldItemAnchor: THREE.Group;
  let leftHeldItemAnchor: THREE.Group;

  if (catalog?.mittens) {
    const mScene = catalog.mittens.scene.clone(true);
    applyStylizedMaterials(mScene, mats, {
      castShadow: false,
      receiveShadow: true,
      rimStrength: 0.25,
    });
    const mL = mScene.getObjectByName('Mitten_L') as THREE.Group | undefined;
    const mR = mScene.getObjectByName('Mitten_R') as THREE.Group | undefined;
    leftHand = mL ?? new THREE.Group();
    rightHand = mR ?? new THREE.Group();
    leftHand.position.set(-0.34, -0.21, -0.48);
    leftHand.rotation.set(0.18, 0.24, 0.08);
    rightHand.position.set(0.34, -0.21, -0.48);
    rightHand.rotation.set(0.18, -0.24, -0.08);
    root.add(leftHand, rightHand);

    leftHeldItemAnchor = (leftHand.getObjectByName('HeldItemAnchor_L') as THREE.Group) ?? new THREE.Group();
    if (!leftHeldItemAnchor.parent) leftHand.add(leftHeldItemAnchor);

    heldItemAnchor = (rightHand.getObjectByName('HeldItemAnchor_R') as THREE.Group) ?? new THREE.Group();
    if (!heldItemAnchor.parent) rightHand.add(heldItemAnchor);
  } else {
    function makeFallbackMitten(mirrorX: number): THREE.Group {
      const g = new THREE.Group();
      const parts: ColoredPart[] = [
        spherePart(0.068, 10, 8, 0.95, 0.58, 1.35, 0, 0, -0.06, 0xc92b37),
        spherePart(0.032, 8, 6, 0.9, 0.65, 1.25, -0.058 * mirrorX, 0.01, -0.045, 0xc92b37),
      ];
      g.add(new THREE.Mesh(trackGeo(mergeColoredParts(parts)), mats.vertexToon));
      return g;
    }
    leftHand = makeFallbackMitten(-1);
    leftHand.position.set(-0.34, -0.21, -0.48);
    leftHand.rotation.set(0.18, 0.24, 0.08);
    root.add(leftHand);

    rightHand = makeFallbackMitten(1);
    rightHand.position.set(0.34, -0.21, -0.48);
    rightHand.rotation.set(0.18, -0.24, -0.08);
    root.add(rightHand);

    leftHeldItemAnchor = new THREE.Group();
    leftHeldItemAnchor.position.set(0.03, 0.05, -0.08);
    leftHand.add(leftHeldItemAnchor);

    heldItemAnchor = new THREE.Group();
    heldItemAnchor.position.set(-0.04, 0.05, -0.10);
    rightHand.add(heldItemAnchor);
  }

  // Dizzy stars ring around upper camera edge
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
  let leftHeldMesh: THREE.Group | null = null;
  let leftHeldId: ItemId | 0 = 0;
  let bumps = 0;
  let pendingBumps: number | null = null;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;
  let dizzyScaleTarget = 1;

  return {
    root,
    leftHand,
    rightHand,
    heldItemAnchor,
    leftHeldItemAnchor,
    dizzyStars,
    setHeldItem(item: ItemId | 0) {
      if (heldId === item) return;
      heldId = item;
      if (heldMesh) {
        heldItemAnchor.remove(heldMesh);
        heldMesh = null;
      }
      if (item !== 0) {
        heldMesh = createItemMesh(item, mats, trackGeo, trackMat, catalog);
        heldMesh.scale.setScalar(1.0);
        heldItemAnchor.add(heldMesh);
      }
    },
    setLeftHeldItem(item: ItemId | 0) {
      if (leftHeldId === item) return;
      leftHeldId = item;
      if (leftHeldMesh) {
        leftHeldItemAnchor.remove(leftHeldMesh);
        leftHeldMesh = null;
      }
      if (item !== 0) {
        leftHeldMesh = createItemMesh(item, mats, trackGeo, trackMat, catalog);
        leftHeldMesh.scale.setScalar(1.0);
        leftHeldItemAnchor.add(leftHeldMesh);
      }
    },
    setBumps(count: number) {
      if (pendingTimer !== null) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
      pendingBumps = null;
      bumps = Math.max(0, Math.min(4, count));
      dizzyScaleTarget = 1;
      dizzyStars.scale.setScalar(1);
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
    calmDizzyStars() {
      dizzyScaleTarget = 0.01;
    },
    update(elapsed: number, reducedMotion: boolean) {
      if (dizzyStars.visible) {
        dizzyStars.rotation.z = reducedMotion ? 0 : Math.sin(elapsed * 2.2) * 0.08 * (bumps / 4);
        dizzyStars.rotation.y = reducedMotion ? 0 : elapsed * 2.6;
        const cur = dizzyStars.scale.x;
        const next = cur + (dizzyScaleTarget - cur) * 0.1;
        dizzyStars.scale.setScalar(next);
        if (dizzyScaleTarget < 0.05 && next < 0.05) {
          dizzyStars.visible = false;
        }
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

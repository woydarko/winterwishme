import * as THREE from 'three';
import type { ItemId, Side } from '../game/types';
import { MaterialLibrary } from './materials';
import { createItemMesh, HEAT_HAZE_LENGTH, type PropsRig } from './props';
import type { PlayerHandsRig, SantaRig } from './characters';
import { TABLE_LAYOUT, type LoadedAssetCatalog } from './assetCatalog';
import type { CameraMotionOffsets } from './animation';
import { Spring } from './spring';

export const ITEM_USE_DURATIONS: Record<Exclude<ItemId, 0>, number> = {
  1: 3.0, // Rudolph Goggles
  2: 3.1, // Snow Compress
  3: 3.5, // Magic Carrot
  4: 3.3, // Hair Dryer
  5: 3.9, // Lullaby Music Box
  6: 3.2, // One-Ton Weight
};

/** Player goggles: 0 -> 1 as they settle on the eyes (choreography action phase midT). Gates every lens overlay. */
export const GOGGLES_ON_MID = 0.6;
export function gogglesOnAmount(midT: number): number {
  return easeInOutCubic(THREE.MathUtils.clamp((midT - GOGGLES_ON_MID) / 0.12, 0, 1));
}

export function getItemUseDuration(item: ItemId): number {
  if (item === 0) return 2.6;
  return ITEM_USE_DURATIONS[item] ?? 3.1;
}

function easeOutCubic(t: number): number {
  const x = 1 - THREE.MathUtils.clamp(t, 0, 1);
  return 1 - x * x * x;
}

function easeInOutCubic(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutBack(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function easeInBack(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return c3 * x * x * x - c1 * x * x;
}

/** Builds a smooth CatmullRomCurve3 pickup trajectory from tray slot to hand. */
export function buildPickupCurve(start: THREE.Vector3, end: THREE.Vector3, arcHeight = 0.24): THREE.CatmullRomCurve3 {
  const mid1 = new THREE.Vector3().lerpVectors(start, end, 0.35);
  mid1.y += arcHeight;
  const mid2 = new THREE.Vector3().lerpVectors(start, end, 0.72);
  mid2.y += arcHeight * 0.65;
  return new THREE.CatmullRomCurve3([start.clone(), mid1, mid2, end.clone()]);
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Stretches the heat-haze cone (base at origin, +Y axis) from `from` to `to` so the plume always
 * leaves the dryer nozzle and ends on the target. Shared by the use clip and the C08 waiting loop.
 */
export function aimHeatHaze(mesh: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, scratch: THREE.Vector3): void {
  scratch.subVectors(to, from);
  const len = Math.max(0.05, scratch.length());
  mesh.position.copy(from);
  mesh.quaternion.setFromUnitVectors(UP, scratch.divideScalar(len));
  mesh.scale.set(0.7, len / HEAT_HAZE_LENGTH, 0.7);
}

// Player items are posed in camera space (x right, y up, -z forward). Every pose stays >= 0.3 m in
// front of the camera so nothing crosses the 0.08 m near plane or fills the screen.
const P_HOLD = new THREE.Vector3(0.2, -0.17, -0.64);
/** Right mitten origin relative to the item it holds (mitten body trails back toward the camera). */
const P_HAND_OFF = new THREE.Vector3(0.05, -0.08, 0.1);
const P_LEFT_REST = new THREE.Vector3(-0.34, -0.21, -0.48);
const P_RIGHT_REST = new THREE.Vector3(0.34, -0.21, -0.48);
const P_ITEM_SCALE = 0.9;
/** Santa's items sit in front of his belly (the beard ends around z -1.0) and are scaled to his big hands. */
const S_HOLD = new THREE.Vector3(-0.34, 1.08, -0.96);
const S_ITEM_SCALE = 1.7;
/** One-Ton Weight (camera space): dragged in low, heaved up to chest height, then let go toward the hopper. */
const W_LOW = new THREE.Vector3(0.0, -0.3, -0.6);
const W_HIGH = new THREE.Vector3(0.0, -0.02, -0.68);
/** Action phase (midT) at which the weight hits the hopper; cues.ts places 'item.weight.drop' on it. */
export const WEIGHT_IMPACT = 0.8;
const WEIGHT_IMPACT_T = 0.30 + 0.58 * WEIGHT_IMPACT;
/** Bigger than other held items so it reads as heavy in first person. */
const W_PLAYER_SCALE = 1.25;

export interface ItemChoreographyState {
  side: Side;
  item: ItemId;
  slot: number;
  pickupCurve: THREE.CatmullRomCurve3;
  carrotSwirlCurve: THREE.CatmullRomCurve3;
  pickupWobbleFired: boolean;
  biteDone: boolean;
  swirlBuilt: boolean;
  compressPuffed: boolean;
  weightDropped: boolean;
  dryerPuffed: boolean;
  dozeTriggered: boolean;
  followThroughFired: boolean;
  lastSparkleBucket: number;
}

/**
 * Choreographs anticipation -> curved pickup -> bespoke action -> follow-through -> settle/consume
 * (2.5-4.0 s) for all 6 items on both Player (first-person mittens) and Santa sides.
 * Every directional effect is aimed with lookAt / direction vectors at the live world targets
 * (cannon hopper anchor, Santa's face, the player's camera). Item GLBs face local +Z
 * (dryer nozzle, carrot tip, goggles lenses), which is what Object3D.lookAt aims at the target.
 */
export class ItemChoreographyRunner {
  private readonly mats: MaterialLibrary;
  private readonly activeRoot = new THREE.Group();
  private readonly packedBall: THREE.Mesh;
  private readonly choreoGeos: THREE.BufferGeometry[] = [];
  private readonly choreoMats: THREE.Material[] = [];
  private readonly itemWobble = new Spring(165, 10, 0);
  private itemMesh: THREE.Group | null = null;
  private activeSlot: { side: Side; slot: number } | null = null;
  /** Santa's root was shifted by the weight stumble and must go back to basePos on finish. */
  private santaShifted = false;

  // Scratch objects (zero per-frame allocations)
  private readonly vecA = new THREE.Vector3();
  private readonly vecB = new THREE.Vector3();
  private readonly vecC = new THREE.Vector3();
  private readonly vecD = new THREE.Vector3();
  private readonly local = new THREE.Vector3();
  private readonly hopper = new THREE.Vector3();
  private readonly quatA = new THREE.Quaternion();
  private readonly flipY = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI);

  constructor(
    private readonly props: PropsRig,
    private readonly santa: SantaRig,
    private readonly hands: PlayerHandsRig,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly fxUniforms: Record<string, THREE.IUniform<unknown>>,
    private readonly cameraOffsets: CameraMotionOffsets,
    private readonly catalog?: LoadedAssetCatalog,
  ) {
    this.mats = new MaterialLibrary();
    this.activeRoot.name = 'ChoreographyActiveItem';
    this.activeRoot.visible = false;
    this.props.group.add(this.activeRoot);

    const ballGeo = new THREE.IcosahedronGeometry(0.075, 2);
    this.choreoGeos.push(ballGeo);
    this.packedBall = new THREE.Mesh(ballGeo, this.mats.snowMat);
    this.packedBall.visible = false;
    this.props.group.add(this.packedBall);
  }

  /** Camera-space point -> world. */
  private camPoint(local: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(local).applyQuaternion(this.camera.quaternion).add(this.camera.position);
  }

  /** Point in Santa's head frame (head bone axes are world-aligned; +Z faces the player). */
  private santaHeadPoint(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    this.santa.head.updateWorldMatrix(true, false);
    return this.santa.head.localToWorld(out.set(x, y, z));
  }

  private updateHopper(): THREE.Vector3 {
    this.props.cannon.hopperAnchor.updateWorldMatrix(true, false);
    return this.props.cannon.hopperAnchor.getWorldPosition(this.hopper);
  }

  /** Places the item at a camera-space point, with the right mitten gripping it. */
  private placePlayerItem(local: THREE.Vector3, withHand = true): void {
    this.camPoint(local, this.activeRoot.position);
    if (withHand) this.hands.rightHand.position.copy(local).add(P_HAND_OFF);
  }

  start(side: Side, item: ItemId, slot: number): ItemChoreographyState {
    const safeSlot = THREE.MathUtils.clamp(slot, 0, 3);
    this.cleanupItem();

    if (side === 'player') {
      this.hands.setHeldItem(0);
    } else {
      this.santa.setHeldItem(0);
    }

    this.activeSlot = { side, slot: safeSlot };
    const taken = item !== 0 ? this.props.takeSlotItem(side, safeSlot, item) : null;

    if (item !== 0) {
      if (taken) {
        this.itemMesh = taken;
      } else {
        this.itemMesh = createItemMesh(
          item,
          this.mats,
          (g) => {
            this.choreoGeos.push(g);
            return g;
          },
          (m) => {
            this.choreoMats.push(m);
            return m;
          },
          this.catalog,
        );
      }
      this.activeRoot.add(this.itemMesh);
    }

    const trayPos = this.props.slotGroups[side][safeSlot].position;
    this.activeRoot.position.copy(trayPos);
    this.activeRoot.visible = item !== 0;
    this.activeRoot.scale.setScalar(1);
    this.activeRoot.rotation.set(0, side === 'santa' ? Math.PI : 0, 0);

    this.itemWobble.position = 0;
    this.itemWobble.velocity = 0;
    this.itemWobble.target = 0;

    const heavy = item === 6; // the weight is dragged in low, not swung up
    const handPos = side === 'player' ? this.camPoint(heavy ? W_LOW : P_HOLD, new THREE.Vector3()) : S_HOLD.clone();
    if (heavy && side === 'santa') handPos.y -= 0.1;
    const pickupCurve = buildPickupCurve(trayPos, handPos, heavy ? 0.03 : side === 'player' ? 0.16 : 0.26);

    if (side === 'santa') {
      this.santa.playAction('ItemReach', { loop: false, fadeSec: 0.16 });
      this.santa.impulseSecondary(0.18, 0.15, 0.22);
    }

    return {
      side,
      item,
      slot: safeSlot,
      pickupCurve,
      // Rebuilt from the carrot tip to the hopper when the wave starts
      carrotSwirlCurve: new THREE.CatmullRomCurve3([handPos.clone(), this.updateHopper().clone()]),
      pickupWobbleFired: false,
      biteDone: false,
      swirlBuilt: false,
      compressPuffed: false,
      weightDropped: false,
      dryerPuffed: false,
      dozeTriggered: false,
      followThroughFired: false,
      lastSparkleBucket: -1,
    };
  }

  apply(s: ItemChoreographyState, t: number, dt: number, reducedMotion: boolean): void {
    const item = s.item;
    if (item === 0) return;

    // Reset transient effects each frame while clip runs
    this.props.heatHazeMesh.visible = false;
    this.props.musicNotesGroup.visible = false;
    this.packedBall.visible = false;
    this.updateHopper();

    const wobble = reducedMotion ? 0 : this.itemWobble.update(dt);

    const antEnd = 0.12;
    const pickupEnd = 0.30;
    const actionEnd = 0.76;
    const followEnd = 0.88;
    const heldScale = s.side === 'player' ? (item === 6 ? W_PLAYER_SCALE : P_ITEM_SCALE) : S_ITEM_SCALE;

    // -----------------------------------------------------------------------
    // Beat 1: Anticipation (t in [0, 0.12])
    // -----------------------------------------------------------------------
    if (t < antEnd) {
      const a = easeInOutCubic(t / antEnd);
      const trayPos = this.props.slotGroups[s.side][s.slot].position;
      const squash = 1 - Math.sin(a * Math.PI) * 0.12;
      this.activeRoot.position.copy(trayPos);
      this.activeRoot.position.y += Math.sin(a * Math.PI) * 0.025;
      this.activeRoot.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
      this.activeRoot.rotation.set(0, s.side === 'santa' ? Math.PI : 0, 0);

      if (s.side === 'player') {
        this.vecA.copy(trayPos).sub(this.camera.position);
        this.vecB.set(0.34, -0.21, -0.48).lerp(this.vecC.set(this.vecA.x * 0.35, -0.27, -0.56), a);
        this.hands.rightHand.position.copy(this.vecB);
        this.hands.rightHand.rotation.set(0.18 + 0.22 * a, -0.24, 0.06 * a);
        if (!reducedMotion) {
          this.cameraOffsets.rotOffset.x -= 0.022 * a;
          this.cameraOffsets.rotOffset.y -= Math.sign(this.vecA.x) * 0.025 * a;
        }
      }
      return;
    }

    // -----------------------------------------------------------------------
    // Beat 2: Curved Pickup from Tray to Hand (t in [0.12, 0.30])
    // -----------------------------------------------------------------------
    if (t < pickupEnd) {
      if (!s.pickupWobbleFired) {
        s.pickupWobbleFired = true;
        this.itemWobble.impulse(4.2);
      }
      const k = easeInOutCubic((t - antEnd) / (pickupEnd - antEnd));
      s.pickupCurve.getPoint(k, this.activeRoot.position);
      this.activeRoot.scale.setScalar(THREE.MathUtils.lerp(1.0, heldScale, easeOutCubic(k)));
      // Santa's tray items face him (yaw PI); turn them to face the table while lifting
      this.activeRoot.rotation.set(
        wobble * 0.08,
        (s.side === 'santa' ? Math.PI * (1 - k) : 0) + Math.sin(k * Math.PI) * 0.28,
        wobble * 0.12,
      );

      if (s.side === 'player') {
        const trayPos = this.props.slotGroups.player[s.slot].position;
        this.vecA.copy(trayPos).sub(this.camera.position);
        this.vecB.set(this.vecA.x * 0.35, -0.27, -0.56).lerp(this.vecC.copy(P_HOLD).add(P_HAND_OFF), k);
        this.hands.rightHand.position.copy(this.vecB);
        this.hands.rightHand.rotation.set(0.40 - 0.18 * k, -0.24, 0.08);
        if (s.item === 6) this.placeWeightHands(this.activeRoot.position, 0, k);
        if (!reducedMotion) {
          this.cameraOffsets.rotOffset.x -= 0.022 * (1 - k);
        }
      }
      return;
    }

    // -----------------------------------------------------------------------
    // Beat 3 & 4: Action (0.30..0.76) -> Follow-through (0.76..0.88) -> Consume & Settle (0.88..1.00)
    // -----------------------------------------------------------------------
    if (t >= actionEnd && !s.followThroughFired) {
      s.followThroughFired = true;
      this.itemWobble.impulse(-2.8);
    }

    const consumeT = t > followEnd ? (t - followEnd) / (1 - followEnd) : 0;
    const consumeScale = t > followEnd ? Math.max(0.001, 1 - easeInBack(consumeT)) : 1;
    const actionT = THREE.MathUtils.clamp((t - pickupEnd) / (followEnd - pickupEnd), 0, 1);

    if (s.side === 'player') {
      this.applyPlayerItem(s, actionT, t, dt, consumeScale, wobble, reducedMotion);
    } else {
      this.applySantaItem(s, actionT, t, dt, consumeScale, wobble, reducedMotion);
    }

    // Smoothly settle hands back to rest during final consume beat
    if (s.side === 'player' && t > followEnd) {
      const settleK = easeInOutCubic(consumeT);
      this.hands.leftHand.position.lerp(P_LEFT_REST, settleK);
      this.hands.rightHand.position.lerp(P_RIGHT_REST, settleK);
    }
  }

  private spawnCarrotSparkles(s: ItemChoreographyState, waveT: number): void {
    if (!s.swirlBuilt) {
      s.swirlBuilt = true;
      const tip = this.itemMesh?.getObjectByName('CarrotTipBite');
      if (tip) tip.getWorldPosition(this.vecB);
      else this.vecB.copy(this.activeRoot.position);
      const from = this.vecB;
      const to = this.hopper;
      s.carrotSwirlCurve = new THREE.CatmullRomCurve3([
        from.clone(),
        from.clone().lerp(to, 0.35).add(new THREE.Vector3(0.16, 0.18, 0)),
        from.clone().lerp(to, 0.7).add(new THREE.Vector3(-0.14, 0.14, 0)),
        to.clone().add(new THREE.Vector3(0, 0.1, 0)),
        to.clone(),
      ]);
    }
    const bucket = Math.floor(waveT * 7);
    if (bucket !== s.lastSparkleBucket) {
      s.lastSparkleBucket = bucket;
      s.carrotSwirlCurve.getPoint(Math.min(1, waveT), this.vecB);
      this.props.burst.spawn(this.vecB, 4, 0xffe46b, 0.35, 0.4);
    }
  }

  private applyPlayerItem(
    s: ItemChoreographyState,
    midT: number,
    t: number,
    dt: number,
    consumeScale: number,
    wobble: number,
    reducedMotion: boolean,
  ): void {
    const L = this.local;
    this.activeRoot.scale.setScalar(P_ITEM_SCALE * consumeScale);
    this.hands.rightHand.rotation.set(0.22, -0.2, -0.04);

    switch (s.item) {
      case 1: {
        // Rudolph Goggles: inspect at arm's length (lenses facing out) -> lift up over the head -> pull down onto
        // the eyes. Only once they sit on the eyes does the mesh hide and the lens overlay fade in (gogglesOnAmount).
        const lift = easeInOutCubic(THREE.MathUtils.clamp((midT - 0.18) / 0.3, 0, 1));
        const onEyes = easeInOutCubic(THREE.MathUtils.clamp((midT - 0.46) / 0.16, 0, 1));
        L.set(0, -0.15, -0.62).lerp(this.vecA.set(0, 0.3, -0.42), lift).lerp(this.vecA.set(0, 0.0, -0.17), onEyes);
        this.camPoint(L, this.activeRoot.position);
        this.activeRoot.quaternion.copy(this.camera.quaternion).multiply(this.flipY);
        this.activeRoot.rotateX(-0.5 * lift * (1 - onEyes));
        this.activeRoot.rotateZ(wobble * 0.06);
        this.activeRoot.visible = onEyes < 0.98;

        // Both mittens grip the strap ends and follow the goggles up, then let go and drop back to rest as
        // the goggles come down (hands near the lens would fill the view)
        const letGo = easeInOutCubic(THREE.MathUtils.clamp((midT - 0.44) / 0.12, 0, 1));
        this.hands.leftHand.position.set(L.x - 0.16, L.y - 0.08, L.z + 0.12).lerp(P_LEFT_REST, letGo);
        this.hands.rightHand.position.set(L.x + 0.16, L.y - 0.08, L.z + 0.12).lerp(P_RIGHT_REST, letGo);
        this.hands.leftHand.rotation.set(0.22 + 0.6 * lift * (1 - letGo), 0.3, 0.1);
        this.hands.rightHand.rotation.set(0.22 + 0.6 * lift * (1 - letGo), -0.3, -0.1);

        const vigIn = gogglesOnAmount(midT);
        const vigOut = midT > 0.86 ? 1 - easeInOutCubic((midT - 0.86) / 0.14) : 1;
        // max: a running C07_gogglesFog loop (peek pending) keeps the lenses on past the use clip
        this.fxUniforms.uGoggles.value = Math.max(Number(this.fxUniforms.uGoggles.value), vigIn * vigOut);
        this.fxUniforms.uGogglesWipe.value = easeInOutCubic(THREE.MathUtils.clamp((midT - 0.7) / 0.28, 0, 1));
        if (!reducedMotion) {
          this.cameraOffsets.fovOffset -= 1.5 * vigIn * vigOut;
        }
        break;
      }

      case 2: {
        // Snow Compress: raise the cold pack to the forehead bump (top edge of view), press twice -> steam + calm stars
        const raise = easeInOutCubic(Math.min(1, midT / 0.3));
        const pat = midT > 0.3 ? Math.abs(Math.sin(((midT - 0.3) / 0.7) * Math.PI * 2)) : 0;
        L.copy(P_HOLD).lerp(this.vecA.set(0.03, 0.16, -0.46), raise);
        L.y += pat * 0.04;
        L.z += pat * 0.04;
        this.placePlayerItem(L, false);
        this.activeRoot.quaternion.copy(this.camera.quaternion);
        this.activeRoot.rotateX(-1.1 * raise); // flat bottom of the bag turns toward the forehead
        this.activeRoot.rotateZ(wobble * 0.08);
        // Mitten stays low at the right edge, reaching up (pointing it upward would fill the view)
        this.hands.rightHand.position.set(0.2 - 0.04 * raise, -0.2 + 0.06 * raise, -0.56);
        this.hands.rightHand.rotation.set(0.22 + 0.35 * raise, -0.35, -0.2);

        if (!reducedMotion) {
          this.cameraOffsets.rotOffset.x += pat * 0.018;
        }

        if (midT > 0.45 && !s.compressPuffed) {
          s.compressPuffed = true;
          this.itemWobble.impulse(3.5);
          this.hands.calmDizzyStars();
          this.camPoint(this.vecB.set(0.03, 0.13, -0.5), this.vecB);
          this.props.burst.spawn(this.vecB, 10, 0xe8f6ff, 0.6, -0.9);
        }
        break;
      }

      case 3: {
        // Magic Carrot: tip toward the mouth -> CHOMP (tip vanishes + crumbs) -> point the carrot at the hopper and wave
        if (midT < 0.44) {
          const biteT = easeInOutCubic(midT / 0.44);
          const toMouth = Math.sin(biteT * Math.PI);
          L.copy(P_HOLD).lerp(this.vecA.set(0.02, -0.15, -0.36), toMouth);
          this.placePlayerItem(L);
          // Local +Z (the tip) points back at the viewer's mouth
          this.activeRoot.quaternion.copy(this.camera.quaternion);
          this.activeRoot.rotateX(0.2);
          this.activeRoot.rotateY(-0.25 * (1 - toMouth));

          if (biteT > 0.5 && !s.biteDone) {
            s.biteDone = true;
            this.itemWobble.impulse(6.5);
            const tip = this.itemMesh?.getObjectByName('CarrotTipBite');
            if (tip) {
              tip.getWorldPosition(this.vecB);
              tip.visible = false;
            } else {
              this.vecB.copy(this.activeRoot.position);
            }
            this.props.burst.spawn(this.vecB, 10, 0xff8c24, 0.7, 2.5);
          }
          if (s.biteDone && !reducedMotion) {
            const kickDecay = Math.max(0, 1 - Math.min(1, (midT - 0.26) / 0.18));
            this.cameraOffsets.rotOffset.x -= 0.03 * kickDecay;
          }
        } else {
          const waveT = easeInOutCubic((midT - 0.44) / 0.56);
          const wave = Math.sin(waveT * Math.PI * 2);
          L.set(0.2 + wave * 0.05, -0.12 + Math.abs(wave) * 0.03, -0.66);
          this.placePlayerItem(L);
          this.activeRoot.lookAt(this.hopper); // tip (+Z) points at the cannon hopper
          this.activeRoot.rotateY(wave * 0.18);
          this.activeRoot.rotateZ(wobble * 0.08);
          this.spawnCarrotSparkles(s, waveT);
        }
        break;
      }

      case 4: {
        // Hair Dryer: nozzle (+Z) aimed at the hopper, heat-haze plume from nozzle to hopper, steam puff at the cannon
        const aimK = easeOutBack(Math.min(1, midT * 2.5));
        L.copy(P_HOLD).lerp(this.vecA.set(0.22, -0.15, -0.66), aimK);
        if (!reducedMotion) {
          L.x += Math.sin(t * 58) * 0.004 * aimK;
          L.y += Math.cos(t * 51) * 0.003 * aimK;
          this.cameraOffsets.posOffset.z += Math.sin(midT * Math.PI) * 0.01;
        }
        this.placePlayerItem(L);
        this.activeRoot.lookAt(this.hopper);
        this.activeRoot.updateMatrixWorld(true);

        const nozzle = this.itemMesh?.getObjectByName('NozzleAnchor');
        if (nozzle) nozzle.getWorldPosition(this.vecB);
        else this.vecB.copy(this.activeRoot.position);
        this.props.heatHazeMesh.visible = midT > 0.12 && t < 0.88;
        aimHeatHaze(this.props.heatHazeMesh, this.vecB, this.hopper, this.vecC);
        this.props.heatHazeMat.uniforms.uIntensity.value = Math.sin(easeInOutCubic(midT) * Math.PI) * 0.95;

        if (midT > 0.45 && !s.dryerPuffed) {
          s.dryerPuffed = true;
          this.itemWobble.impulse(4.0);
          this.props.burst.spawn(this.hopper, 10, 0xbfe6ff, 0.9, -1.2);
        }
        break;
      }

      case 5: {
        // Lullaby Music Box: cradle in left mitten -> wind the key -> lid opens -> notes drift across to Santa
        L.set(-0.12, -0.17, -0.64);
        this.placePlayerItem(L, false);
        this.activeRoot.quaternion.copy(this.camera.quaternion);
        this.activeRoot.rotateY(-0.4); // wind key (+X) turns toward the right mitten
        this.activeRoot.rotateX(0.15);
        this.activeRoot.updateMatrixWorld(true);
        this.hands.leftHand.position.set(L.x - 0.04, L.y - 0.09, L.z + 0.1);
        this.hands.leftHand.rotation.set(0.28, 0.3, 0.12);

        const windKey = this.itemMesh?.getObjectByName('WindKey');
        const boxLid = this.itemMesh?.getObjectByName('BoxLid');
        const reindeer = this.itemMesh?.getObjectByName('MusicReindeer');

        if (midT < 0.36) {
          const wT = easeInOutCubic(midT / 0.36);
          const turn = wT * Math.PI * 6;
          this.hands.rightHand.position.set(L.x + 0.16, L.y - 0.07 + Math.sin(turn) * 0.015, L.z + 0.08 + Math.cos(turn) * 0.015);
          if (windKey) windKey.rotation.x = turn;
        } else {
          this.hands.rightHand.position.lerp(P_RIGHT_REST, 0.15);
          const openK = easeOutBack(Math.min(1, (midT - 0.36) / 0.24));
          if (boxLid) boxLid.rotation.x = -1.2 * openK;
          if (reindeer) {
            reindeer.position.y = 0.030 + 0.05 * openK;
            reindeer.rotation.y += dt * 4.5;
          }

          // Notes leave the open lid and land on Santa's face
          this.vecA.set(0, 0.09, 0);
          this.activeRoot.localToWorld(this.vecA);
          this.santaHeadPoint(0, 0.19, 0.3, this.vecC);
          this.updateMusicNotes(midT, t, this.vecA, this.vecC, 0.35, 1.3);

          if (midT > 0.60 && !s.dozeTriggered) {
            s.dozeTriggered = true;
            this.santa.playAction('Doze', { loop: false, fadeSec: 0.28 });
            this.santa.impulseSecondary(0.10, 0.14, 0.18);
          }
        }
        break;
      }

      case 6: {
        // One-Ton Weight: both mittens heave it up (slow, slipping, trembling; the camera dips with the effort),
        // hold it out, let go: it drops fast into the hopper with a THUD and the cannon + cake stand squash and bounce.
        const liftEnd = 0.45;
        const holdEnd = 0.66;
        const shake = reducedMotion ? 0 : 1;
        this.activeRoot.scale.setScalar(W_PLAYER_SCALE * consumeScale);
        if (midT < holdEnd) {
          const k = Math.min(1, midT / liftEnd);
          const rise = Math.max(0, easeInOutCubic(k) - 0.07 * Math.sin(k * Math.PI * 3) ** 2 * (1 - k)); // up, slip, up
          const hold = midT > liftEnd ? easeInOutCubic((midT - liftEnd) / (holdEnd - liftEnd)) : 0;
          const strain = midT < liftEnd ? 0.5 + 0.5 * Math.sin(k * Math.PI) : 0.7;
          L.copy(W_LOW).lerp(W_HIGH, rise);
          L.z -= 0.06 * hold; // pushed out toward the cannon
          L.x += Math.sin(t * 71) * 0.005 * strain * shake;
          L.y += Math.sin(t * 59) * 0.004 * strain * shake;
          this.camPoint(L, this.activeRoot.position);
          this.activeRoot.quaternion.copy(this.camera.quaternion); // "1T" (+Z) faces the viewer
          this.activeRoot.rotateX(0.12 - 0.1 * rise);
          this.activeRoot.rotateZ(Math.sin(t * 23) * 0.05 * strain * shake + wobble * 0.04);
          this.placeWeightHands(this.activeRoot.position, strain * shake, 1);
          if (!reducedMotion) {
            this.cameraOffsets.posOffset.y -= 0.025 * strain;
            this.cameraOffsets.rotOffset.x -= 0.02 * strain;
            this.cameraOffsets.rotOffset.z += Math.sin(t * 47) * 0.004 * strain;
          }
        } else {
          this.weightDrop(s, midT, t, holdEnd, this.camPoint(this.vecA.copy(W_HIGH).setZ(W_HIGH.z - 0.06), this.vecA), reducedMotion);
          this.activeRoot.quaternion.copy(this.camera.quaternion);
          this.activeRoot.rotateX(0.02 + 0.5 * THREE.MathUtils.clamp((midT - holdEnd) / (WEIGHT_IMPACT - holdEnd), 0, 1));
          // Let go: both mittens flick up and apart, then drift back to rest
          const rel = easeOutCubic(Math.min(1, (midT - holdEnd) / 0.12));
          this.hands.leftHand.position.set(-0.14 - 0.06 * rel, -0.13 + 0.03 * rel, -0.6);
          this.hands.rightHand.position.set(0.14 + 0.06 * rel, -0.13 + 0.03 * rel, -0.6);
          this.hands.leftHand.rotation.set(0.3 - 0.4 * rel, 0.5, 0.35);
          this.hands.rightHand.rotation.set(0.3 - 0.4 * rel, -0.5, -0.35);
        }
        break;
      }
    }
  }

  /** Six notes drift from `from` to `to` on staggered timers; scale lerps from `s0` to `s1` (perspective-aware). */
  private updateMusicNotes(midT: number, t: number, from: THREE.Vector3, to: THREE.Vector3, s0: number, s1: number): void {
    this.props.musicNotesGroup.visible = true;
    for (let i = 0; i < 6; i++) {
      const noteT = THREE.MathUtils.clamp((midT - 0.38 - i * 0.055) / 0.48, 0, 1);
      if (noteT <= 0 || noteT >= 1) {
        this.props.setMusicNote(i, false, this.vecB, 0, 0);
        continue;
      }
      this.vecB.lerpVectors(from, to, easeInOutCubic(noteT));
      this.vecB.y += Math.sin(noteT * Math.PI) * 0.22 + Math.sin(noteT * 9 + i) * 0.03;
      this.vecB.x += Math.cos(noteT * 7 + i * 1.4) * 0.08 * Math.sin(noteT * Math.PI);
      const fade = Math.min(1, Math.sin(noteT * Math.PI) * 2.5);
      this.props.setMusicNote(i, true, this.vecB, THREE.MathUtils.lerp(s0, s1, noteT) * fade, Math.sin(t * 5 + i) * 0.25);
    }
  }

  private applySantaItem(
    s: ItemChoreographyState,
    midT: number,
    t: number,
    dt: number,
    consumeScale: number,
    wobble: number,
    reducedMotion: boolean,
  ): void {
    const pos = this.activeRoot.position;
    this.activeRoot.rotation.set(0, 0, 0);
    this.activeRoot.scale.setScalar(S_ITEM_SCALE * consumeScale);

    switch (s.item) {
      case 1: {
        // Santa lifts the goggles onto his eyes (lenses facing the table) and squints at the cannon
        const lift = easeOutBack(Math.min(1, midT * 1.8));
        this.santaHeadPoint(0, 0.16, 0.3, this.vecA);
        pos.lerpVectors(S_HOLD, this.vecA, lift);
        this.activeRoot.rotation.set(0.12 * lift, 0, reducedMotion ? 0 : wobble * 0.06 + Math.sin(t * 9) * 0.04 * lift);
        this.activeRoot.scale.setScalar(S_ITEM_SCALE * 1.15 * consumeScale);
        break;
      }

      case 2: {
        // Santa pats the Snow Compress onto the bump on top of his head -> bump shrinks + steam + bounce
        const raise = easeInOutCubic(Math.min(1, midT / 0.3));
        const pat = midT > 0.3 ? Math.abs(Math.sin(((midT - 0.3) / 0.7) * Math.PI * 2)) : 0;
        this.santaHeadPoint(0, 0.16, 0.3, this.vecA).add(this.vecC.set(0.06, 0.2 + pat * 0.05, -0.04)); // eyes -> hat-brim bump (world offset: head bone is scaled)
        pos.lerpVectors(S_HOLD, this.vecA, raise);
        this.activeRoot.rotation.set(0, 0, wobble * 0.08);
        if (midT > 0.45 && !s.compressPuffed) {
          s.compressPuffed = true;
          this.itemWobble.impulse(4.0);
          this.santa.shrinkTopBump();
          this.santa.impulseSecondary(0.16, 0.20, 0.28);
          this.props.burst.spawn(pos, 12, 0xe8f6ff, 0.8, -1.2);
        }
        break;
      }

      case 3: {
        // Santa bites the carrot (tip toward his mouth), hiccups, then points it at the hopper and waves sparkles in
        if (midT < 0.44) {
          const biteT = easeInOutCubic(midT / 0.44);
          const toMouth = Math.sin(biteT * Math.PI);
          this.santaHeadPoint(0, 0.08, 0.36, this.vecA); // mouth, just in front of the beard
          this.vecC.copy(this.vecA).add(this.vecD.set(0.12, -0.04, 0.26));
          pos.lerpVectors(S_HOLD, this.vecC, toMouth);
          this.activeRoot.lookAt(this.vecA);
          if (biteT > 0.5 && !s.biteDone) {
            s.biteDone = true;
            this.itemWobble.impulse(6.0);
            const tip = this.itemMesh?.getObjectByName('CarrotTipBite');
            if (tip) tip.visible = false;
            this.props.burst.spawn(this.vecA, 12, 0xff8c24, 1.0, 3.5);
            this.santa.playAction('Hiccup', { loop: false, fadeSec: 0.1 });
            this.santa.impulseSecondary(0.35, 0.30, 0.38);
          }
        } else {
          const waveT = easeInOutCubic((midT - 0.44) / 0.56);
          const wave = Math.sin(waveT * Math.PI * 2);
          pos.copy(S_HOLD).add(this.vecA.set(wave * 0.08, 0.14 + Math.abs(wave) * 0.05, 0.06));
          this.activeRoot.lookAt(this.hopper);
          this.activeRoot.rotateY(wave * 0.2);
          this.activeRoot.updateMatrixWorld(true);
          this.spawnCarrotSparkles(s, waveT);
        }
        break;
      }

      case 4: {
        // Santa aims the dryer nozzle at the hopper; plume runs nozzle -> hopper
        const aimK = easeOutBack(Math.min(1, midT * 2.5));
        pos.lerpVectors(S_HOLD, this.vecA.set(-0.34, 1.26, -0.84), aimK);
        if (!reducedMotion) {
          pos.x += Math.sin(t * 55) * 0.006 * aimK;
          pos.y += Math.cos(t * 47) * 0.005 * aimK;
          if (Math.floor(midT * 10) !== Math.floor((midT - dt) * 10)) {
            this.santa.impulseSecondary(0.04, 0.12, 0.16);
          }
        }
        this.activeRoot.lookAt(this.hopper);
        this.activeRoot.updateMatrixWorld(true);
        const nozzle = this.itemMesh?.getObjectByName('NozzleAnchor');
        if (nozzle) nozzle.getWorldPosition(this.vecB);
        else this.vecB.copy(pos);
        this.props.heatHazeMesh.visible = midT > 0.12 && t < 0.88;
        aimHeatHaze(this.props.heatHazeMesh, this.vecB, this.hopper, this.vecC);
        this.props.heatHazeMat.uniforms.uIntensity.value = Math.sin(easeInOutCubic(midT) * Math.PI) * 0.95;
        if (midT > 0.5 && !s.dryerPuffed) {
          s.dryerPuffed = true;
          this.itemWobble.impulse(4.0);
          this.props.burst.spawn(this.hopper, 10, 0xbfe6ff, 0.9, -1.2);
        }
        break;
      }

      case 5: {
        // Santa winds the Music Box, lid opens, reindeer spins, notes drift across the table to the player
        pos.copy(S_HOLD).add(this.vecA.set(0.62, 0.02, 0.02));
        this.activeRoot.rotation.set(0.1, 0.35, 0);
        this.activeRoot.updateMatrixWorld(true);

        const windKey = this.itemMesh?.getObjectByName('WindKey');
        const boxLid = this.itemMesh?.getObjectByName('BoxLid');
        const reindeer = this.itemMesh?.getObjectByName('MusicReindeer');

        if (midT < 0.36) {
          if (windKey) windKey.rotation.x = easeInOutCubic(midT / 0.36) * Math.PI * 6;
        } else {
          const openK = easeOutBack(Math.min(1, (midT - 0.36) / 0.24));
          if (boxLid) boxLid.rotation.x = -1.2 * openK;
          if (reindeer) {
            reindeer.position.y = 0.030 + 0.05 * openK;
            reindeer.rotation.y += dt * 4.5;
          }
          this.vecA.set(0, 0.09, 0);
          this.activeRoot.localToWorld(this.vecA);
          this.camPoint(this.vecC.set(0, -0.04, -0.9), this.vecC); // just in front of the player's eyes
          this.updateMusicNotes(midT, t, this.vecA, this.vecC, 1.3, 0.5);
          if (midT > 0.62) {
            this.fxUniforms.uSleep.value = Math.sin(((midT - 0.62) / 0.38) * Math.PI) * 0.45;
          }
        }
        break;
      }

      case 6: {
        // Santa strains to lift the weight (belly wobbling), stumbles a step sideways under it, then drops it
        // into the hopper with the same THUD and cannon bounce.
        const holdEnd = 0.66;
        const shake = reducedMotion ? 0 : 1;
        const stepK = easeOutBack(THREE.MathUtils.clamp((midT - 0.28) / 0.22, 0, 1));
        const back = easeInOutCubic(THREE.MathUtils.clamp((midT - WEIGHT_IMPACT) / 0.2, 0, 1));
        const side = 0.14 * stepK * (1 - back);
        this.santa.root.position.set(
          this.santa.basePos.x + side,
          this.santa.basePos.y + Math.abs(Math.sin(THREE.MathUtils.clamp((midT - 0.28) / 0.22, 0, 1) * Math.PI)) * 0.04,
          this.santa.basePos.z,
        );
        this.santaShifted = true;
        if (Math.floor(midT * 9) !== Math.floor(Math.max(0, midT - 0.02) * 9) && midT < holdEnd) {
          this.santa.impulseSecondary(0.22, 0.08, 0.12); // belly wobbles with each heave
        }
        // Held high over the hopper (clear of the cannon) before the drop
        this.vecC.copy(this.hopper).add(this.vecA.set(side * 0.3, 0.2, -0.12));
        if (midT < holdEnd) {
          const rise = easeInOutCubic(Math.min(1, midT / 0.45));
          const carry = midT > 0.45 ? easeInOutCubic((midT - 0.45) / (holdEnd - 0.45)) : 0;
          pos.copy(S_HOLD).add(this.vecA.set(side, -0.1 + 0.3 * rise, 0.04)).lerp(this.vecC, carry);
          pos.x += Math.sin(t * 63) * 0.008 * shake;
          pos.y += Math.sin(t * 51) * 0.006 * shake;
          this.activeRoot.rotation.set(0.05, 0, Math.sin(t * 19) * 0.06 * shake + wobble * 0.05);
        } else {
          this.weightDrop(s, midT, t, holdEnd, this.vecC, reducedMotion);
          this.activeRoot.rotation.set(0.05 + 0.4 * THREE.MathUtils.clamp((midT - holdEnd) / (WEIGHT_IMPACT - holdEnd), 0, 1), 0, 0);
        }
        break;
      }
    }
  }

  /** Mittens on both sides of the weight at world point `at` (camera-relative), trembling with `strain`. */
  private placeWeightHands(at: THREE.Vector3, strain: number, k: number): void {
    this.vecD.copy(at).sub(this.camera.position).applyQuaternion(this.quatA.copy(this.camera.quaternion).invert());
    const tr = Math.sin(performance.now() * 0.06) * 0.006 * strain;
    // Under the weight's bottom corners, not in front of it, so the "1T" stays readable
    this.hands.leftHand.position.lerpVectors(P_LEFT_REST, this.vecC.set(this.vecD.x - 0.13, this.vecD.y - 0.075 + tr, this.vecD.z + 0.03), k);
    this.hands.rightHand.position.set(this.vecD.x + 0.13, this.vecD.y - 0.075 - tr, this.vecD.z + 0.03);
    this.hands.leftHand.rotation.set(0.3, 0.5, 0.35);
    this.hands.rightHand.rotation.set(0.3, -0.5, -0.35);
  }

  /**
   * Shared weight drop: from `from` (world) it falls fast into the hopper (gravity ease), lands at WEIGHT_IMPACT
   * with a snow puff, then sinks in while the cannon + cake stand squash and bounce and the camera takes a kick.
   */
  private weightDrop(s: ItemChoreographyState, midT: number, t: number, holdEnd: number, from: THREE.Vector3, reducedMotion: boolean): void {
    const pos = this.activeRoot.position;
    const f = THREE.MathUtils.clamp((midT - holdEnd) / (WEIGHT_IMPACT - holdEnd), 0, 1);
    const rimY = this.hopper.y + 0.05; // lands on the hopper mouth, visible, then sinks in while consumed
    pos.lerpVectors(from, this.hopper, easeOutCubic(f)); // shoved forward...
    pos.y = THREE.MathUtils.lerp(from.y, rimY, f * f) + Math.sin(Math.min(1, f * 2) * Math.PI) * 0.04 * (1 - f); // ...and drops like a stone
    if (f >= 1 && !s.weightDropped) {
      s.weightDropped = true;
      this.itemWobble.impulse(8.0);
      this.props.burst.spawn(this.hopper, 16, 0xf0f7ff, 1.2, 2.8);
      this.props.burst.spawn(this.hopper, 8, 0xd8f1ff, 0.7, -1.0);
      if (s.side === 'santa') this.santa.impulseSecondary(0.3, 0.2, 0.26);
    }
    if (!s.weightDropped) return;
    const tau = THREE.MathUtils.clamp((t - WEIGHT_IMPACT_T) / (1 - WEIGHT_IMPACT_T), 0, 1);
    pos.y -= 0.05 * easeInOutCubic(tau); // pressed down into the hopper mouth
    const sq = 0.16 * Math.exp(-4.5 * tau) * Math.cos(tau * Math.PI * 5);
    this.props.cannon.root.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);
    if (!reducedMotion) {
      const kick = Math.exp(-6 * tau);
      this.cameraOffsets.posOffset.y -= 0.03 * kick * Math.abs(Math.cos(tau * Math.PI * 4));
      this.cameraOffsets.rotOffset.x += 0.015 * kick;
    }
  }

  finish(): void {
    this.cleanupItem();
    this.props.heatHazeMesh.visible = false;
    this.props.musicNotesGroup.visible = false;
    this.packedBall.visible = false;
    this.packedBall.scale.setScalar(1);
    this.props.cannon.barrelGroup.position.y = this.props.cannon.barrelRestY;
    this.props.cannon.root.scale.setScalar(1);
    if (this.santaShifted) {
      this.santaShifted = false;
      this.santa.root.position.copy(this.santa.basePos);
    }
    this.santa.eggnogSplash.visible = false;
  }

  private cleanupItem(): void {
    if (this.activeSlot) {
      this.props.releaseChoreoSlot(this.activeSlot.side, this.activeSlot.slot, true);
      this.activeSlot = null;
    }
    if (this.itemMesh) {
      this.activeRoot.remove(this.itemMesh);
      this.itemMesh = null;
    }
    this.activeRoot.visible = false;
  }

  dispose(): void {
    this.finish();
    for (const g of this.choreoGeos) g.dispose();
    for (const m of this.choreoMats) m.dispose();
    this.mats.dispose();
  }
}

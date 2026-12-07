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
  6: 3.2, // Lump of Coal
};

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
  coalPressed: boolean;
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
  /** Lump of Coal ember cracks: a per-use material clone so only the held coal glows. */
  private embers: { mesh: THREE.Mesh; original: THREE.Material | THREE.Material[]; mat: THREE.MeshToonMaterial } | null = null;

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
      const emberMesh = item === 6 ? (this.itemMesh.getObjectByName('CoalEmbers') as THREE.Mesh | undefined) : undefined;
      const emberSrc = emberMesh?.isMesh ? (Array.isArray(emberMesh.material) ? emberMesh.material[0] : emberMesh.material) : null;
      if (emberMesh && emberSrc) {
        const mat = emberSrc.clone() as THREE.MeshToonMaterial;
        this.choreoMats.push(mat);
        this.embers = { mesh: emberMesh, original: emberMesh.material, mat };
        emberMesh.material = mat;
      }
    }

    const trayPos = this.props.slotGroups[side][safeSlot].position;
    this.activeRoot.position.copy(trayPos);
    this.activeRoot.visible = item !== 0;
    this.activeRoot.scale.setScalar(1);
    this.activeRoot.rotation.set(0, side === 'santa' ? Math.PI : 0, 0);

    this.itemWobble.position = 0;
    this.itemWobble.velocity = 0;
    this.itemWobble.target = 0;

    const handPos = side === 'player' ? this.camPoint(P_HOLD, new THREE.Vector3()) : S_HOLD.clone();
    const pickupCurve = buildPickupCurve(trayPos, handPos, side === 'player' ? 0.16 : 0.26);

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
      coalPressed: false,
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
    const heldScale = s.side === 'player' ? P_ITEM_SCALE : S_ITEM_SCALE;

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
        // Rudolph Goggles: inspect at arm's length (lenses facing out) -> lift up over the eyes and out of
        // view while the lens overlay drops down from the top of the screen.
        const lift = easeInOutCubic(THREE.MathUtils.clamp((midT - 0.22) / 0.4, 0, 1));
        L.set(0, -0.15, -0.62).lerp(this.vecA.set(0, 0.34, -0.42), lift);
        this.camPoint(L, this.activeRoot.position);
        this.activeRoot.quaternion.copy(this.camera.quaternion).multiply(this.flipY);
        this.activeRoot.rotateX(-0.5 * lift);
        this.activeRoot.rotateZ(wobble * 0.06);

        // Both mittens grip the strap ends and follow the goggles up
        this.hands.leftHand.position.set(L.x - 0.16, L.y - 0.08, L.z + 0.12);
        this.hands.rightHand.position.set(L.x + 0.16, L.y - 0.08, L.z + 0.12);
        this.hands.leftHand.rotation.set(0.22 + 0.6 * lift, 0.3, 0.1);
        this.hands.rightHand.rotation.set(0.22 + 0.6 * lift, -0.3, -0.1);

        const vigIn = easeInOutCubic(THREE.MathUtils.clamp((midT - 0.42) / 0.3, 0, 1));
        const vigOut = midT > 0.86 ? 1 - easeInOutCubic((midT - 0.86) / 0.14) : 1;
        this.fxUniforms.uGoggles.value = vigIn * vigOut;
        this.fxUniforms.uGogglesWipe.value = easeInOutCubic(THREE.MathUtils.clamp((midT - 0.55) / 0.4, 0, 1));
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
        // Lump of Coal: hold it up near the face (tag toward the camera) and blow on it so the embers flare,
        // then thrust forward and lob it into the hopper, where it is pressed in with a puff of steam and snow.
        const blowEnd = 0.431; // clip t 0.55
        const hand = this.hands.rightHand.position;
        if (midT < blowEnd) {
          const p = midT / blowEnd;
          const near = easeInOutCubic(Math.min(1, p / 0.4));
          L.copy(P_HOLD).lerp(this.vecA.set(0.05, -0.1, -0.44), near);
          this.placePlayerItem(L);
          this.activeRoot.quaternion.copy(this.camera.quaternion); // front (+Z, the tag) faces the viewer
          const blow = p > 0.35 && p < 0.8 ? Math.sin(((p - 0.35) / 0.45) * Math.PI) : 0;
          this.activeRoot.rotateX(-0.35 * blow); // short forward tilt into the breath
          this.activeRoot.rotateZ(wobble * 0.08);
          if (!reducedMotion) this.cameraOffsets.posOffset.z -= 0.012 * blow;
          this.setEmbers(p < 0.6 ? THREE.MathUtils.lerp(1, 4, p / 0.6) : THREE.MathUtils.lerp(4, 2, (p - 0.6) / 0.4));
        } else {
          const throwT = THREE.MathUtils.clamp((midT - blowEnd) / (0.862 - blowEnd), 0, 1); // lands at clip t 0.80
          const thrust = Math.sin(Math.min(1, throwT * 1.6) * Math.PI);
          hand.set(0.12 - 0.06 * thrust, -0.2 + 0.05 * thrust, -0.5 - 0.18 * thrust);
          this.camPoint(this.vecA.set(0.05, -0.1, -0.44), this.vecA);
          const fly = easeInOutCubic(throwT);
          this.activeRoot.position.lerpVectors(this.vecA, this.hopper, fly);
          this.activeRoot.position.y += Math.sin(fly * Math.PI) * 0.3;
          this.activeRoot.quaternion.copy(this.camera.quaternion);
          this.activeRoot.rotateX(fly * 2.4);
          this.setEmbers(2);
          if (throwT >= 1 && !s.coalPressed) {
            s.coalPressed = true;
            this.itemWobble.impulse(7.0);
            this.props.burst.spawn(this.hopper, 12, 0xf0f7ff, 1.0, 2.8);
            this.props.burst.spawn(this.hopper, 8, 0xd8f1ff, 0.8, -1.4); // steam
          }
          if (s.coalPressed) {
            const impactK = Math.min(1, (midT - 0.862) / 0.138);
            this.activeRoot.position.y -= 0.05 * easeOutCubic(impactK); // pressed down into the hopper mouth
            this.props.cannon.barrelGroup.position.y = this.props.cannon.barrelRestY - Math.sin(impactK * Math.PI) * 0.03;
            if (!reducedMotion) this.cameraOffsets.posOffset.y -= 0.02 * Math.sin(impactK * Math.PI);
          }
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
        // Santa grumbles at the coal (head shake), rubs it on his belly in small circles, then drops it in the hopper
        if (midT < 0.3) {
          pos.copy(S_HOLD);
          if (!reducedMotion) this.santa.head.rotation.y += Math.sin((midT / 0.3) * Math.PI * 4) * 0.22 * Math.sin((midT / 0.3) * Math.PI);
          this.setEmbers(1);
        } else if (midT < 0.65) {
          const r = (midT - 0.3) / 0.35;
          const ang = r * Math.PI * 2 * 2.5;
          const fade = Math.sin(r * Math.PI);
          pos.set(-0.12 + Math.cos(ang) * 0.07 * fade, 0.98 + Math.sin(ang) * 0.06 * fade, -0.9);
          this.setEmbers(1 + 2 * fade);
        } else {
          const k = easeInOutCubic(Math.min(1, (midT - 0.65) / 0.2));
          this.vecA.copy(this.hopper);
          this.vecA.y += 0.25;
          pos.lerpVectors(this.vecB.set(-0.12, 0.98, -0.9), this.vecA, k);
          pos.y += Math.sin(k * Math.PI) * 0.12;
          if (midT > 0.85) pos.y = this.hopper.y + 0.25 * (1 - easeInOutCubic(Math.min(1, (midT - 0.85) / 0.1)));
          this.setEmbers(2);
          if (midT >= 0.95 && !s.coalPressed) {
            s.coalPressed = true;
            this.itemWobble.impulse(6.5);
            this.santa.impulseSecondary(0.32, 0.24, 0.30);
            this.props.burst.spawn(this.hopper, 12, 0xf0f7ff, 1.0, 2.8);
            this.props.burst.spawn(this.hopper, 8, 0xd8f1ff, 0.8, -1.4);
          }
        }
        this.activeRoot.rotation.set(0, Math.PI, wobble * 0.06); // tag faces Santa
        break;
      }
    }
  }

  private setEmbers(intensity: number): void {
    if (this.embers) this.embers.mat.emissiveIntensity = intensity;
  }

  finish(): void {
    this.cleanupItem();
    this.props.heatHazeMesh.visible = false;
    this.props.musicNotesGroup.visible = false;
    this.packedBall.visible = false;
    this.packedBall.scale.setScalar(1);
    this.props.cannon.barrelGroup.position.y = this.props.cannon.barrelRestY;
    this.santa.eggnogSplash.visible = false;
  }

  private cleanupItem(): void {
    if (this.embers) {
      this.embers.mesh.material = this.embers.original;
      this.embers = null;
    }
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

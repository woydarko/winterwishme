import * as THREE from 'three';
import type { ItemId, Side } from '../game/types';
import { MaterialLibrary } from './materials';
import { createItemMesh, type PropsRig } from './props';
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
  6: 3.2, // Packing Mitten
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

export interface ItemChoreographyState {
  side: Side;
  item: ItemId;
  slot: number;
  pickupCurve: THREE.CatmullRomCurve3;
  carrotSwirlCurve: THREE.CatmullRomCurve3;
  pickupWobbleFired: boolean;
  biteDone: boolean;
  compressPuffed: boolean;
  mittenSlammed: boolean;
  dryerPuffed: boolean;
  dozeTriggered: boolean;
  followThroughFired: boolean;
  lastSparkleBucket: number;
}

/**
 * Choreographs anticipation -> curved pickup -> bespoke action -> follow-through -> settle/consume
 * (2.5-4.0 s) for all 6 items on both Player (first-person mittens) and Santa sides.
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

  // Scratch objects (zero per-frame allocations)
  private readonly vecA = new THREE.Vector3();
  private readonly vecB = new THREE.Vector3();
  private readonly vecC = new THREE.Vector3();
  private readonly vecD = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly quatA = new THREE.Quaternion();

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

    const handPos = new THREE.Vector3();
    if (side === 'player') {
      handPos.copy(this.camera.position).add(new THREE.Vector3(0.20, -0.22, -0.45));
    } else {
      handPos.set(-0.36, 0.96, TABLE_LAYOUT.santaBasePos.z + 0.46);
    }

    const pickupCurve = buildPickupCurve(trayPos, handPos, 0.26);
    const wandPos = handPos.clone().add(new THREE.Vector3(0, 0.14, side === 'player' ? -0.15 : 0.18));
    const hopper = TABLE_LAYOUT.hopperWorldPos;
    const carrotSwirlCurve = new THREE.CatmullRomCurve3([
      wandPos.clone(),
      wandPos.clone().lerp(hopper, 0.35).add(new THREE.Vector3(0.24, 0.22, 0.0)),
      wandPos.clone().lerp(hopper, 0.68).add(new THREE.Vector3(-0.20, 0.18, 0.0)),
      hopper.clone().add(new THREE.Vector3(0, 0.10, 0)),
      hopper.clone(),
    ]);

    if (side === 'santa') {
      this.santa.playAction('ItemReach', { loop: false, fadeSec: 0.16 });
      this.santa.impulseSecondary(0.18, 0.15, 0.22);
    }

    return {
      side,
      item,
      slot: safeSlot,
      pickupCurve,
      carrotSwirlCurve,
      pickupWobbleFired: false,
      biteDone: false,
      compressPuffed: false,
      mittenSlammed: false,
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

    const wobble = reducedMotion ? 0 : this.itemWobble.update(dt);

    const antEnd = 0.12;
    const pickupEnd = 0.30;
    const actionEnd = 0.76;
    const followEnd = 0.88;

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
      this.activeRoot.scale.setScalar(THREE.MathUtils.lerp(1.0, 1.15, easeOutCubic(k)));
      this.activeRoot.rotation.set(
        wobble * 0.08,
        (s.side === 'santa' ? Math.PI : 0) + Math.sin(k * Math.PI) * 0.28,
        wobble * 0.12,
      );

      if (s.side === 'player') {
        const trayPos = this.props.slotGroups.player[s.slot].position;
        this.vecA.copy(trayPos).sub(this.camera.position);
        this.vecB.set(this.vecA.x * 0.35, -0.27, -0.56).lerp(this.vecC.set(0.24, -0.22, -0.42), k);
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
      this.applyPlayerItem(s, actionT, t, dt, consumeScale, consumeT, wobble, reducedMotion);
    } else {
      this.applySantaItem(s, actionT, t, dt, consumeScale, wobble, reducedMotion);
    }

    // Smoothly settle hands back to rest during final consume beat
    if (s.side === 'player' && t > followEnd) {
      const settleK = easeInOutCubic(consumeT);
      this.hands.leftHand.position.lerp(this.vecC.set(-0.34, -0.21, -0.48), settleK);
      this.hands.rightHand.position.lerp(this.vecD.set(0.34, -0.21, -0.48), settleK);
    }
  }

  private applyPlayerItem(
    s: ItemChoreographyState,
    midT: number,
    t: number,
    dt: number,
    consumeScale: number,
    _consumeT: number,
    wobble: number,
    reducedMotion: boolean,
  ): void {
    const camPos = this.camera.position;
    const camFwd = this.vecD.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();

    switch (s.item) {
      case 1: {
        // Rudolph Goggles: inspect -> lift & put onto face with easeOutBack -> red vignette + subtle zoom
        const lift = easeOutBack(Math.min(1, midT * 1.45));
        this.vecA.copy(camPos).addScaledVector(camFwd, THREE.MathUtils.lerp(0.55, 0.16, lift));
        this.vecA.y += THREE.MathUtils.lerp(-0.22, -0.01, lift);
        this.activeRoot.position.copy(this.vecA);
        this.activeRoot.quaternion.copy(this.camera.quaternion);
        this.activeRoot.rotateZ(wobble * 0.06);
        this.activeRoot.scale.setScalar(1.22 * consumeScale);

        const arch = Math.sin(easeInOutCubic(Math.min(1, midT * 1.15)) * Math.PI);
        this.hands.leftHand.position.set(-0.34 + 0.22 * arch, -0.26 + 0.20 * arch, -0.44 + 0.12 * lift);
        this.hands.rightHand.position.set(0.34 - 0.22 * arch, -0.26 + 0.20 * arch, -0.44 + 0.12 * lift);

        const vigIn = easeInOutCubic(Math.min(1, midT / 0.42));
        const vigOut = midT > 0.78 ? 1 - easeInOutCubic((midT - 0.78) / 0.22) : 1;
        this.fxUniforms.uGoggles.value = vigIn * vigOut * 0.78;
        this.fxUniforms.uGogglesWipe.value = easeInOutCubic(midT);
        if (!reducedMotion) {
          this.cameraOffsets.fovOffset -= 2.2 * vigIn * vigOut;
        }
        break;
      }

      case 2: {
        // Snow Compress: press ice bag onto forehead twice -> steam puff + calm dizzy stars + gentle nod
        const pat = Math.sin(easeInOutCubic(midT) * Math.PI * 2);
        const press = Math.abs(pat);
        this.vecA.copy(camPos).addScaledVector(camFwd, 0.28 - press * 0.08);
        this.vecA.y += 0.10 + press * 0.04;
        this.activeRoot.position.copy(this.vecA);
        this.activeRoot.quaternion.copy(this.camera.quaternion);
        this.activeRoot.rotateZ(wobble * 0.08);
        this.activeRoot.scale.setScalar(1.16 * consumeScale);
        this.hands.rightHand.position.set(0.08, -0.02 + press * 0.08, -0.30);
        this.hands.rightHand.rotation.set(0.6, -0.2, 0.25);

        if (!reducedMotion) {
          this.cameraOffsets.rotOffset.x += press * 0.022;
        }

        if (midT > 0.35 && !s.compressPuffed) {
          s.compressPuffed = true;
          this.itemWobble.impulse(3.5);
          this.hands.calmDizzyStars();
          this.vecB.copy(camPos).addScaledVector(camFwd, 0.35);
          this.vecB.y += 0.12;
          this.props.burst.spawn(this.vecB, 14, 0xe8f6ff, 1.3, -1.8);
        }
        break;
      }

      case 3: {
        // Magic Carrot: lift -> big CHOMP (tip vanishes + crumb burst + camera kick) -> wave wand swirl
        if (midT < 0.44) {
          const biteT = easeInOutCubic(midT / 0.44);
          this.vecA.copy(camPos).addScaledVector(camFwd, 0.36);
          this.vecA.y += -0.14 + Math.sin(biteT * Math.PI) * 0.11;
          this.activeRoot.position.copy(this.vecA);
          this.activeRoot.quaternion.copy(this.camera.quaternion);
          this.activeRoot.rotateX(0.45);
          this.hands.rightHand.position.set(0.12, -0.14 + Math.sin(biteT * Math.PI) * 0.09, -0.34);

          if (biteT > 0.62 && !s.biteDone) {
            s.biteDone = true;
            this.itemWobble.impulse(6.5);
            const tip = this.itemMesh?.getObjectByName('CarrotTipBite');
            if (tip) tip.visible = false;
            this.props.burst.spawn(this.vecA, 14, 0xff8c24, 1.9, 5.2);
          }
          if (s.biteDone && !reducedMotion) {
            const kickDecay = 1 - Math.min(1, (midT - 0.26) / 0.18);
            this.cameraOffsets.rotOffset.x -= 0.045 * Math.max(0, kickDecay);
            this.cameraOffsets.posOffset.z += 0.025 * Math.max(0, kickDecay);
          }
        } else {
          const waveT = easeInOutCubic((midT - 0.44) / 0.56);
          const wave = Math.sin(waveT * Math.PI * 2);
          this.vecA.copy(camPos).addScaledVector(camFwd, 0.50);
          this.vecA.x += 0.16 + wave * 0.12;
          this.vecA.y += -0.10 + Math.abs(wave) * 0.09;
          this.activeRoot.position.copy(this.vecA);
          this.activeRoot.quaternion.copy(this.camera.quaternion);
          this.activeRoot.rotateZ(wave * 0.42 + wobble * 0.08);
          this.hands.rightHand.position.set(0.22 + wave * 0.10, -0.14 + Math.abs(wave) * 0.06, -0.40);

          const bucket = Math.floor(waveT * 6);
          if (bucket !== s.lastSparkleBucket) {
            s.lastSparkleBucket = bucket;
            s.carrotSwirlCurve.getPoint(Math.min(1, waveT), this.vecB);
            this.props.burst.spawn(this.vecB, 6, 0xffe46b, 1.2, 0.6);
          }
        }
        this.activeRoot.scale.setScalar(1.20 * consumeScale);
        break;
      }

      case 4: {
        // Hair Dryer: aim at cannon + GLSL heat-haze jet + rumble kick + steam puffs
        const aimK = easeOutBack(Math.min(1, midT * 2.0));
        this.vecA.copy(camPos).addScaledVector(camFwd, 0.54);
        this.vecA.x += 0.18;
        this.vecA.y += -0.16;
        if (!reducedMotion) {
          this.vecA.x += Math.sin(t * 58) * 0.005 * aimK;
          this.vecA.y += Math.cos(t * 51) * 0.004 * aimK;
          this.cameraOffsets.posOffset.z += Math.sin(midT * Math.PI) * 0.015;
        }
        this.activeRoot.position.copy(this.vecA);
        this.activeRoot.lookAt(TABLE_LAYOUT.hopperWorldPos);
        this.activeRoot.rotateY(Math.PI);
        this.activeRoot.scale.setScalar(1.18 * consumeScale);
        this.hands.rightHand.position.set(0.20, -0.18, -0.44);
        this.hands.rightHand.rotation.set(0.32, 0.25, 0);

        const nozzle = this.itemMesh?.getObjectByName('NozzleAnchor');
        if (nozzle) {
          nozzle.getWorldPosition(this.vecB);
        } else {
          this.vecB.copy(this.vecA);
        }
        this.props.heatHazeMesh.visible = t < 0.88;
        this.props.heatHazeMesh.position.copy(this.vecB);
        this.vecC.copy(TABLE_LAYOUT.cannonPos).add(new THREE.Vector3(0, 0.24, 0)).sub(this.vecB).normalize();
        this.quatA.setFromUnitVectors(this.upVec, this.vecC);
        this.props.heatHazeMesh.quaternion.copy(this.quatA);
        this.props.heatHazeMat.uniforms.uIntensity.value = Math.sin(easeInOutCubic(midT) * Math.PI) * 0.95;

        if (midT > 0.35 && !s.dryerPuffed) {
          s.dryerPuffed = true;
          this.itemWobble.impulse(4.0);
          this.props.burst.spawn(TABLE_LAYOUT.hopperWorldPos, 10, 0xbfe6ff, 1.3, 2.5);
        }
        break;
      }

      case 5: {
        // Lullaby Music Box: cradle in left hand -> 3 crank turns -> lid pops open -> reindeer rises & spins -> notes float
        this.vecA.copy(camPos).addScaledVector(camFwd, 0.48);
        this.vecA.x -= 0.05;
        this.vecA.y -= 0.14;
        this.activeRoot.position.copy(this.vecA);
        this.activeRoot.quaternion.copy(this.camera.quaternion);
        this.activeRoot.rotateY(-0.22);
        this.activeRoot.scale.setScalar(1.24 * consumeScale);

        this.hands.leftHand.position.set(-0.18, -0.20, -0.42);
        this.hands.leftHand.rotation.set(0.28, 0.35, 0.12);

        const windKey = this.itemMesh?.getObjectByName('WindKey');
        const boxLid = this.itemMesh?.getObjectByName('BoxLid');
        const reindeer = this.itemMesh?.getObjectByName('MusicReindeer');

        if (midT < 0.36) {
          const wT = easeInOutCubic(midT / 0.36);
          this.hands.rightHand.position.set(0.10, -0.16 + Math.sin(wT * Math.PI * 6) * 0.022, -0.40);
          if (windKey) windKey.rotation.x = wT * Math.PI * 6;
        } else {
          this.hands.rightHand.position.set(0.30, -0.24, -0.44);
          const openK = easeOutBack(Math.min(1, (midT - 0.36) / 0.24));
          if (boxLid) boxLid.rotation.x = 1.48 * openK;
          if (reindeer) {
            reindeer.position.y = 0.030 + 0.088 * openK;
            reindeer.rotation.y += dt * 4.5;
          }

          this.props.musicNotesGroup.visible = true;
          const santaHeadPos = TABLE_LAYOUT.santaImpactPos;
          for (let i = 0; i < 6; i++) {
            const noteT = THREE.MathUtils.clamp((midT - 0.38 - i * 0.055) / 0.48, 0, 1);
            if (noteT <= 0 || noteT >= 1) {
              this.props.setMusicNote(i, false, this.vecB, 0, 0);
              continue;
            }
            this.vecB.lerpVectors(this.vecA, santaHeadPos, easeInOutCubic(noteT));
            this.vecB.y += Math.sin(noteT * Math.PI) * 0.40 + Math.sin(noteT * 9 + i) * 0.06;
            this.vecB.x += Math.cos(noteT * 7 + i * 1.4) * 0.18;
            this.props.setMusicNote(i, true, this.vecB, Math.sin(noteT * Math.PI) * 1.15, Math.sin(t * 5 + i) * 0.25);
          }

          if (midT > 0.60 && !s.dozeTriggered) {
            s.dozeTriggered = true;
            this.santa.playAction('Doze', { loop: false, fadeSec: 0.28 });
            this.santa.impulseSecondary(0.10, 0.14, 0.18);
          }
        }
        break;
      }

      case 6: {
        // Packing Mitten: pull on -> 3 squeezes -> windup -> lunge & slam into hopper with camera thud
        if (midT < 0.22) {
          const pullK = easeOutBack(midT / 0.22);
          this.vecA.copy(camPos).addScaledVector(camFwd, 0.44);
          this.vecA.x += THREE.MathUtils.lerp(0.18, 0.28, pullK);
          this.vecA.y -= 0.18;
          this.activeRoot.position.copy(this.vecA);
          this.activeRoot.scale.setScalar(1.25 * (1 - pullK * 0.12));
          this.hands.rightHand.position.set(0.28, -0.20, -0.40);
        } else if (midT < 0.56) {
          const sqT = (midT - 0.22) / 0.34;
          const squeeze = Math.abs(Math.sin(easeInOutCubic(sqT) * Math.PI * 3));
          this.vecA.copy(camPos).addScaledVector(camFwd, 0.50);
          this.vecA.y -= 0.12;
          this.activeRoot.position.copy(this.vecA).add(new THREE.Vector3(0.12 - squeeze * 0.05, 0, 0));
          this.activeRoot.scale.setScalar(1.32);

          this.hands.leftHand.position.set(-0.14 + squeeze * 0.06, -0.14, -0.44);
          this.hands.rightHand.position.set(0.14 - squeeze * 0.06, -0.14, -0.44);

          this.packedBall.visible = true;
          this.packedBall.position.copy(this.vecA);
          this.packedBall.scale.set(1 - squeeze * 0.22, 1 + squeeze * 0.18, 1 - squeeze * 0.22);
        } else {
          const rawSlam = (midT - 0.56) / 0.34;
          const slamT = rawSlam < 0.25 ? -easeInOutCubic(rawSlam / 0.25) * 0.08 : easeOutCubic(Math.min(1, (rawSlam - 0.25) / 0.75));
          const clampedSlam = THREE.MathUtils.clamp(slamT, 0, 1);
          const arcY = Math.sin(clampedSlam * Math.PI) * 0.26;
          this.vecA.copy(camPos).addScaledVector(camFwd, 0.52);
          this.vecA.y -= 0.12;
          this.activeRoot.position.lerpVectors(this.vecA, TABLE_LAYOUT.hopperWorldPos, slamT);
          this.activeRoot.position.y += arcY;
          this.activeRoot.scale.setScalar(1.32 * consumeScale);

          this.packedBall.visible = clampedSlam < 0.85;
          this.packedBall.position.copy(this.activeRoot.position);
          this.hands.rightHand.position.set(0.18 - slamT * 0.15, -0.14 + arcY * 0.5, -0.44 - slamT * 0.16);

          if (clampedSlam > 0.82 && !s.mittenSlammed) {
            s.mittenSlammed = true;
            this.itemWobble.impulse(7.0);
            this.props.burst.spawn(TABLE_LAYOUT.hopperWorldPos, 16, 0xf0f7ff, 2.3, 5.0);
          }
          if (clampedSlam > 0.78) {
            const impactDecay = 1 - Math.min(1, (clampedSlam - 0.78) / 0.22);
            this.props.cannon.barrelGroup.position.y =
              this.props.cannon.barrelRestY - Math.sin((clampedSlam - 0.78) * 14) * 0.040;
            if (!reducedMotion) {
              this.cameraOffsets.posOffset.y -= 0.052 * Math.sin(impactDecay * Math.PI);
            }
          }
        }
        break;
      }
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
    const santaHead = TABLE_LAYOUT.santaImpactPos;
    const handL = this.vecD.set(-0.36, 1.02, TABLE_LAYOUT.santaBasePos.z + 0.46);

    switch (s.item) {
      case 1: {
        // Santa fumbles Rudolph Goggles onto his face and peers closely at cannon
        const lift = easeOutBack(Math.min(1, midT * 1.4));
        this.activeRoot.position.lerpVectors(handL, this.vecA.copy(santaHead).add(new THREE.Vector3(0, 0.03, 0.22)), lift);
        this.activeRoot.rotation.set(0, Math.PI, reducedMotion ? 0 : wobble * 0.06 + Math.sin(t * 9) * 0.07);
        this.activeRoot.scale.setScalar(1.38 * consumeScale);
        break;
      }

      case 2: {
        // Santa pats Snow Compress onto his head bump -> bump shrinks + steam puffs + head/beard bounce
        const pat = Math.abs(Math.sin(easeInOutCubic(midT) * Math.PI * 2));
        this.activeRoot.position.copy(santaHead).add(new THREE.Vector3(0.08, 0.46 + pat * 0.08, 0.06));
        this.activeRoot.scale.setScalar(1.25 * consumeScale);
        if (midT > 0.35 && !s.compressPuffed) {
          s.compressPuffed = true;
          this.itemWobble.impulse(4.0);
          this.santa.shrinkTopBump();
          this.santa.impulseSecondary(0.16, 0.20, 0.28);
          this.props.burst.spawn(this.activeRoot.position, 14, 0xe8f6ff, 1.4, -1.8);
        }
        break;
      }

      case 3: {
        // Santa takes a crunchy carrot bite, hiccups with belly/beard bounce, then swirls sparkles into hopper
        if (midT < 0.44) {
          const biteT = easeInOutCubic(midT / 0.44);
          this.activeRoot.position.copy(santaHead).add(new THREE.Vector3(-0.08, -0.04 + Math.sin(biteT * Math.PI) * 0.07, 0.24));
          if (biteT > 0.62 && !s.biteDone) {
            s.biteDone = true;
            this.itemWobble.impulse(6.0);
            const tip = this.itemMesh?.getObjectByName('CarrotTipBite');
            if (tip) tip.visible = false;
            this.props.burst.spawn(this.activeRoot.position, 14, 0xff8c24, 1.8, 5.2);
            this.santa.playAction('Hiccup', { loop: false, fadeSec: 0.1 });
            this.santa.impulseSecondary(0.35, 0.30, 0.38);
          }
        } else {
          const waveT = easeInOutCubic((midT - 0.44) / 0.56);
          const wave = Math.sin(waveT * Math.PI * 2);
          this.activeRoot.position.copy(handL).add(new THREE.Vector3(wave * 0.14, 0.12 + Math.abs(wave) * 0.08, 0.12));
          this.activeRoot.rotation.set(0.3, Math.PI, wave * 0.45 + wobble * 0.06);
          const bucket = Math.floor(waveT * 6);
          if (bucket !== s.lastSparkleBucket) {
            s.lastSparkleBucket = bucket;
            s.carrotSwirlCurve.getPoint(Math.min(1, waveT), this.vecB);
            this.props.burst.spawn(this.vecB, 6, 0xffe46b, 1.2, 0.6);
          }
        }
        this.activeRoot.scale.setScalar(1.22 * consumeScale);
        break;
      }

      case 4: {
        // Santa clumsily blasts his own beard/hat first, then aims heat haze at cannon
        this.activeRoot.position.copy(handL).add(new THREE.Vector3(0, 0.08, 0.10));
        this.activeRoot.scale.setScalar(1.25 * consumeScale);
        this.props.heatHazeMesh.visible = t < 0.88;
        if (midT < 0.34) {
          this.activeRoot.lookAt(santaHead);
          this.activeRoot.rotateY(Math.PI);
          this.props.heatHazeMesh.position.copy(this.activeRoot.position);
          this.vecC.copy(santaHead).sub(this.activeRoot.position).normalize();
          this.quatA.setFromUnitVectors(this.upVec, this.vecC);
          this.props.heatHazeMesh.quaternion.copy(this.quatA);
          this.props.heatHazeMat.uniforms.uIntensity.value = 0.88;
          if (!reducedMotion && Math.floor(midT * 12) !== Math.floor((midT - dt) * 12)) {
            this.santa.impulseSecondary(0.06, 0.22, 0.28);
          }
        } else {
          this.activeRoot.lookAt(TABLE_LAYOUT.hopperWorldPos);
          this.activeRoot.rotateY(Math.PI);
          this.props.heatHazeMesh.position.copy(this.activeRoot.position);
          this.vecC.copy(TABLE_LAYOUT.hopperWorldPos).sub(this.activeRoot.position).normalize();
          this.quatA.setFromUnitVectors(this.upVec, this.vecC);
          this.props.heatHazeMesh.quaternion.copy(this.quatA);
          this.props.heatHazeMat.uniforms.uIntensity.value = Math.sin(easeInOutCubic(midT) * Math.PI) * 0.95;
          if (midT > 0.55 && !s.dryerPuffed) {
            s.dryerPuffed = true;
            this.itemWobble.impulse(4.0);
            this.props.burst.spawn(TABLE_LAYOUT.hopperWorldPos, 10, 0xbfe6ff, 1.3, 2.5);
          }
        }
        break;
      }

      case 5: {
        // Santa winds Music Box, lid pops open, reindeer rises & spins, musical notes float toward player
        this.activeRoot.position.copy(handL).add(new THREE.Vector3(0.22, 0.10, 0.18));
        this.activeRoot.rotation.set(0, Math.PI, 0);
        this.activeRoot.scale.setScalar(1.28 * consumeScale);

        const windKey = this.itemMesh?.getObjectByName('WindKey');
        const boxLid = this.itemMesh?.getObjectByName('BoxLid');
        const reindeer = this.itemMesh?.getObjectByName('MusicReindeer');

        if (midT < 0.36) {
          if (windKey) windKey.rotation.x = easeInOutCubic(midT / 0.36) * Math.PI * 6;
        } else {
          const openK = easeOutBack(Math.min(1, (midT - 0.36) / 0.24));
          if (boxLid) boxLid.rotation.x = 1.48 * openK;
          if (reindeer) {
            reindeer.position.y = 0.030 + 0.088 * openK;
            reindeer.rotation.y += dt * 4.5;
          }
          this.props.musicNotesGroup.visible = true;
          this.vecA.copy(this.camera.position).add(new THREE.Vector3(0, -0.08, -0.55));
          for (let i = 0; i < 6; i++) {
            const noteT = THREE.MathUtils.clamp((midT - 0.38 - i * 0.055) / 0.48, 0, 1);
            if (noteT <= 0 || noteT >= 1) {
              this.props.setMusicNote(i, false, this.vecB, 0, 0);
              continue;
            }
            this.vecB.lerpVectors(this.activeRoot.position, this.vecA, easeInOutCubic(noteT));
            this.vecB.y += Math.sin(noteT * Math.PI) * 0.42 + Math.sin(noteT * 9 + i) * 0.06;
            this.vecB.x += Math.cos(noteT * 7 + i * 1.4) * 0.22;
            this.props.setMusicNote(i, true, this.vecB, Math.sin(noteT * Math.PI) * 1.15, Math.sin(t * 5 + i) * 0.25);
          }
          if (midT > 0.62) {
            this.fxUniforms.uSleep.value = Math.sin(((midT - 0.62) / 0.38) * Math.PI) * 0.45;
          }
        }
        break;
      }

      case 6: {
        // Santa packs snowball with giant mitten and slams it into hopper with eggnog splash + belly bounce
        if (midT < 0.50) {
          const squeeze = Math.abs(Math.sin(easeInOutCubic(midT / 0.50) * Math.PI * 3));
          this.activeRoot.position.copy(handL).add(new THREE.Vector3(0.18, 0.10, 0.16));
          this.activeRoot.scale.setScalar(1.35);
          this.packedBall.visible = true;
          this.packedBall.position.copy(this.activeRoot.position).add(new THREE.Vector3(0.10, 0, 0.06));
          this.packedBall.scale.set(1 - squeeze * 0.2, 1 + squeeze * 0.18, 1 - squeeze * 0.2);
        } else {
          const slamT = easeOutCubic(Math.min(1, (midT - 0.50) / 0.38));
          this.activeRoot.position.lerpVectors(handL, TABLE_LAYOUT.hopperWorldPos, slamT);
          this.activeRoot.position.y += Math.sin(slamT * Math.PI) * 0.34;
          this.activeRoot.scale.setScalar(1.35 * consumeScale);
          this.packedBall.visible = slamT < 0.85;
          this.packedBall.position.copy(this.activeRoot.position);
          this.santa.eggnogSplash.visible = slamT > 0.4 && slamT < 0.95;
          if (slamT > 0.82 && !s.mittenSlammed) {
            s.mittenSlammed = true;
            this.itemWobble.impulse(6.5);
            this.santa.impulseSecondary(0.32, 0.24, 0.30);
            this.props.burst.spawn(TABLE_LAYOUT.hopperWorldPos, 16, 0xf0f7ff, 2.2, 5.0);
          }
        }
        break;
      }
    }
  }

  finish(): void {
    this.cleanupItem();
    this.props.heatHazeMesh.visible = false;
    this.props.musicNotesGroup.visible = false;
    this.packedBall.visible = false;
    this.props.cannon.barrelGroup.position.y = this.props.cannon.barrelRestY;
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

import * as THREE from 'three';
import type { Side } from '../game/types';
import type { ClipId, ClipOpts, LoopId } from './types';
import type { PlayerHandsRig, SantaRig } from './characters';
import type { PropsRig } from './props';
import { lerpAngle, Spring } from './spring';
import { TABLE_LAYOUT, type LoadedAssetCatalog } from './assetCatalog';
import {
  aimHeatHaze, getItemUseDuration, GOGGLES_ON_MID, gogglesOnAmount, ItemChoreographyRunner, type ItemChoreographyState,
} from './itemChoreography';
import { clipBeats, isStopCue } from './cues';

interface ActiveLoop {
  uid: number;
  id: LoopId;
  opts: ClipOpts;
  elapsed: number;
  weight: number;
  stopping: boolean;
  stopTimer: number;
}

interface ActiveClip {
  id: ClipId;
  opts: ClipOpts;
  elapsed: number;
  duration: number;
  resolve: () => void;
  timeoutId: ReturnType<typeof setTimeout> | null;
  startTurretAngle: number;
  targetTurretAngle: number;
  muzzleWorld: THREE.Vector3;
  impactWorld: THREE.Vector3;
  burstFired: boolean;
  extraTriggered: boolean;
  choreo?: ItemChoreographyState;
  /** Audio cue beats in seconds from clip start, emitted from update() on the frame they are reached. */
  beats: { at: number; cue: string; fired: boolean }[];
}

/** A02_santaThinking: UpperArm_L offset (bone-local) that puts the left hand on the side of the beard. */
const THINK_ARM_OFFSET = new THREE.Quaternion(-0.3378, 0.3109, -0.2456, 0.8538).normalize();
const THINK_ARM_TMP = new THREE.Quaternion();

const CLIP_DURATIONS: Record<ClipId, number> = {
  A03_santaUseItem: 3.2,
  A04_santaHitRock: 1.8,
  A05_santaHitPlain: 1.5,
  A07_santaKO: 2.8,
  A08_santaVictory: 2.6,
  A09_santaIntro: 2.4,
  B01_aim: 0.75,
  B03_fire: 0.7,
  B04_flight: 0.9,
  B05_reload: 2.0,
  B06_eject: 1.8,
  C_playerUseItem: 3.2,
  C09_gogglesReveal: 1.4,
  D01_playerHitRock: 1.4,
  D02_playerHitPlain: 1.2,
  D04_playerKO: 2.4,
};

function easeOutCubic(t: number): number {
  const x = 1 - THREE.MathUtils.clamp(t, 0, 1);
  return 1 - x * x * x;
}

function easeInOutQuad(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

export interface CameraMotionOffsets {
  posOffset: THREE.Vector3;
  rotOffset: THREE.Euler;
  fovOffset: number;
}

/**
 * Coordinates all 16 one-shot ClipIds and 8 LoopIds, AnimationMixer keyframe tracks,
 * ScreenFxVignetteShader uniforms, and reduced-motion suppression.
 */
export class SceneAnimator {
  private readonly loops: ActiveLoop[] = [];
  private readonly clips: ActiveClip[] = [];
  private nextLoopUid = 1;
  private santaKoHeld = false;
  private playerKoHeld = false;
  private idleTime = 0;
  private idleHiccupCycle = -1;
  /** Set by the scene: receives animation-timed audio cues (scene/cues.ts). */
  onCue: (cue: string, opts?: ClipOpts) => void = () => {};

  // AnimationMixer for keyframed belly-laugh & cannon recoil tracks
  private readonly cannonMixer: THREE.AnimationMixer;
  private readonly fireRecoilAction: THREE.AnimationAction;
  private readonly santaMixer: THREE.AnimationMixer;
  private readonly victoryLaughAction: THREE.AnimationAction;

  private readonly aimSpring = new Spring(180, 16, 0);
  private wildSpinSpeed = 0;
  private aimTarget: Side = 'santa';
  private readonly choreoRunner: ItemChoreographyRunner;
  private readonly scratchVecA = new THREE.Vector3();
  private readonly scratchVecB = new THREE.Vector3();
  private readonly scratchVecC = new THREE.Vector3();
  private readonly scratchVecD = new THREE.Vector3();

  readonly cameraOffsets: CameraMotionOffsets = {
    posOffset: new THREE.Vector3(),
    rotOffset: new THREE.Euler(),
    fovOffset: 0,
  };

  constructor(
    private readonly santa: SantaRig,
    private readonly hands: PlayerHandsRig,
    private readonly props: PropsRig,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly fxUniforms: Record<string, THREE.IUniform<unknown>>,
    private readonly catalog?: LoadedAssetCatalog,
  ) {
    // Keyframed cannon barrel recoil clip
    const ry = this.props.cannon.barrelRestY;
    this.cannonMixer = new THREE.AnimationMixer(this.props.cannon.barrelGroup);
    const recoilTrack = new THREE.VectorKeyframeTrack(
      '.position',
      [0, 0.08, 0.28, 0.7],
      [0, ry, 0, 0, ry, -0.11, 0, ry + 0.02, -0.03, 0, ry, 0],
    );
    const recoilClip = new THREE.AnimationClip('B03_recoil', 0.7, [recoilTrack]);
    this.fireRecoilAction = this.cannonMixer.clipAction(recoilClip);
    this.fireRecoilAction.loop = THREE.LoopOnce;
    this.fireRecoilAction.clampWhenFinished = true;

    // Keyframed Santa belly-laugh bounce clip (2.6s multi-beat shake)
    this.santaMixer = new THREE.AnimationMixer(this.santa.torso);
    const laughTrack = new THREE.VectorKeyframeTrack(
      '.scale',
      [0, 0.32, 0.65, 1.0, 1.35, 1.7, 2.1, 2.6],
      [
        1, 1, 1,
        1.09, 0.93, 1.09,
        0.97, 1.06, 0.97,
        1.10, 0.92, 1.10,
        0.98, 1.05, 0.98,
        1.08, 0.94, 1.08,
        1.02, 0.98, 1.02,
        1, 1, 1,
      ],
    );
    const laughClip = new THREE.AnimationClip('A08_laugh', 2.6, [laughTrack]);
    this.victoryLaughAction = this.santaMixer.clipAction(laughClip);
    this.victoryLaughAction.loop = THREE.LoopOnce;
    this.victoryLaughAction.clampWhenFinished = true;

    // Start cannon aimed toward Santa by default
    this.props.cannon.turret.rotation.y = Math.PI;
    this.aimSpring.position = Math.PI;
    this.aimSpring.target = Math.PI;

    this.choreoRunner = new ItemChoreographyRunner(
      this.props,
      this.santa,
      this.hands,
      this.camera,
      this.fxUniforms,
      this.cameraOffsets,
      this.catalog,
    );
  }

  getAimTarget(): Side {
    const norm = Math.atan2(
      Math.sin(this.props.cannon.turret.rotation.y),
      Math.cos(this.props.cannon.turret.rotation.y),
    );
    return Math.abs(norm) < Math.PI / 2 ? 'player' : 'santa';
  }

  clearKoStates(clearSanta: boolean, clearPlayer: boolean): void {
    if (clearSanta) {
      this.santaKoHeld = false;
      this.santa.setKoVisual(false);
      this.santa.root.position.copy(this.santa.basePos);
      this.santa.root.rotation.set(0, 0, 0);
    }
    if (clearPlayer) {
      this.playerKoHeld = false;
      this.fxUniforms.uWhiteout.value = 0;
    }
  }

  play(clip: ClipId, opts: ClipOpts = {}): Promise<void> {
    let duration = CLIP_DURATIONS[clip];
    if (clip === 'B04_flight' && opts.target === 'player') {
      duration = 1.35; // slow-mo self-shot tension
    } else if (clip === 'C_playerUseItem' || clip === 'A03_santaUseItem') {
      duration = getItemUseDuration(opts.item ?? 1);
    } else if (clip === 'B06_eject') {
      duration = 1.8;
    }

    const startTurret = this.props.cannon.turret.rotation.y;
    const targetSide = opts.target ?? this.aimTarget;
    const targetAngle = targetSide === 'player' ? 0 : Math.PI;

    let choreo: ItemChoreographyState | undefined;
    if (clip === 'C_playerUseItem') {
      choreo = this.choreoRunner.start('player', opts.item ?? 1, opts.slot ?? 0);
    } else if (clip === 'A03_santaUseItem') {
      choreo = this.choreoRunner.start('santa', opts.item ?? 1, opts.slot ?? 0);
    } else if (clip === 'B01_aim') {
      this.aimTarget = targetSide;
    } else if (clip === 'B03_fire') {
      this.fireRecoilAction.reset().play();
      const muzzlePos = new THREE.Vector3();
      this.props.cannon.muzzleAnchor.getWorldPosition(muzzlePos);
      this.props.burst.spawn(muzzlePos, 12, 0xe8f2ff, 2.2, 3.0);
    } else if (clip === 'A04_santaHitRock' || clip === 'A05_santaHitPlain') {
      this.santa.playAction('HitStagger', { loop: false, fadeSec: 0.08 });
      this.santa.impulseSecondary(-0.45, -0.55, 0.65);
    } else if (clip === 'A07_santaKO') {
      this.santa.playAction('FallKO', { loop: false, fadeSec: 0.14 });
      this.santa.impulseSecondary(0.28, 0.22, -0.45);
    } else if (clip === 'A08_santaVictory') {
      this.victoryLaughAction.reset().play();
      this.santa.playAction('Laugh', { loop: false, fadeSec: 0.12 });
      this.santa.impulseSecondary(0.55, 0.40, 0.35);
    } else if (clip === 'A09_santaIntro') {
      this.clearKoStates(true, true);
      this.santa.playAction('SipMug', { loop: false, fadeSec: 0.15 });
    }

    const muzzleWorld = new THREE.Vector3();
    this.props.cannon.muzzleAnchor.getWorldPosition(muzzleWorld);
    const impactWorld = new THREE.Vector3();
    if (targetSide === 'player') {
      impactWorld.copy(this.camera.position).add(new THREE.Vector3(0, -0.08, -0.35));
    } else {
      impactWorld.copy(TABLE_LAYOUT.santaImpactPos);
    }

    // A peek that lands while the goggles are still going on waits until they reach the eyes
    const putOn = this.playerGogglesUse();
    const delay = clip === 'C09_gogglesReveal' && putOn
      ? Math.max(0, (0.30 + 0.58 * (GOGGLES_ON_MID + 0.12)) * putOn.duration - putOn.elapsed)
      : 0;

    return new Promise<void>((resolve) => {
      let resolved = false;
      const resolveOnce = () => {
        if (resolved) return;
        resolved = true;
        resolve();
      };
      const entry: ActiveClip = {
        id: clip,
        opts,
        elapsed: -delay,
        duration,
        resolve: resolveOnce,
        timeoutId: null,
        startTurretAngle: startTurret,
        targetTurretAngle: targetAngle,
        muzzleWorld,
        impactWorld,
        burstFired: false,
        extraTriggered: false,
        choreo,
        beats: clipBeats(clip, opts).map(([f, cue]) => ({ at: f * duration, cue, fired: false })),
      };
      // Guarantee clip promises resolve even in hidden tabs or very low fps (nominal + 250ms)
      entry.timeoutId = setTimeout(() => {
        const idx = this.clips.indexOf(entry);
        if (idx !== -1) {
          this.clips.splice(idx, 1);
          this.finishClip(entry);
        } else {
          resolveOnce();
        }
      }, Math.round((duration + delay) * 1000) + 250);
      this.clips.push(entry);
    });
  }

  loop(id: LoopId, opts: ClipOpts = {}): () => void {
    const uid = this.nextLoopUid++;
    const entry: ActiveLoop = {
      uid,
      id,
      opts,
      elapsed: 0,
      weight: 0,
      stopping: false,
      stopTimer: 0,
    };
    this.loops.push(entry);
    this.onCue(`loopStart:${id}`, opts);
    if (id === 'B02_fuse') this.onCue('cannon.fuseLight', opts);
    if (id === 'A02_santaThinking') {
      this.santa.playAction('Thinking', { loop: true, fadeSec: 0.22 });
    } else if (id === 'A06_santaAsleep') {
      this.santa.playAction('Doze', { loop: true, fadeSec: 0.22 });
    }

    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      entry.stopping = true;
      this.onCue(`loopStop:${id}`, opts);
      if (id === 'A02_santaThinking') this.santa.stopAction('Thinking', 0.22);
      else if (id === 'A06_santaAsleep') this.santa.stopAction('Doze', 0.22);
    };
  }

  update(dt: number, elapsed: number, reducedMotion: boolean): void {
    this.idleTime += dt;
    this.cannonMixer.update(dt);
    this.santaMixer.update(dt);
    this.santa.updateMixer(dt, reducedMotion);

    // Advance loops & blend weights (<= 250ms blend-out)
    for (let i = this.loops.length - 1; i >= 0; i--) {
      const l = this.loops[i];
      l.elapsed += dt;
      if (l.stopping) {
        l.stopTimer += dt;
        l.weight = Math.max(0, 1 - l.stopTimer / 0.25);
        if (l.weight <= 0.001) {
          this.loops.splice(i, 1);
        }
      } else {
        l.weight = Math.min(1, l.weight + dt * 5.0);
      }
    }

    // Reset per-frame pose targets before layering loops + active clips
    this.resetFramePoses();

    // 1. Background Santa Idle (auto-active unless overridden by Thinking/Asleep/KO/Intro)
    const explicitIdle = this.findLoop('A01_santaIdle');
    const santaOverrideWeight = Math.min(
      1,
      this.getLoopWeight('A02_santaThinking') +
        this.getLoopWeight('A06_santaAsleep') +
        (this.santaKoHeld ? 1 : 0) +
        (this.hasClip('A09_santaIntro') || this.hasClip('A07_santaKO') ? 1 : 0),
    );
    const idleWeight = explicitIdle
      ? explicitIdle.weight
      : Math.max(0, 1 - santaOverrideWeight);

    if (idleWeight > 0.01) {
      this.applySantaIdle(idleWeight, elapsed, reducedMotion);
    }

    // 2. Apply active loops
    for (const l of this.loops) {
      this.applyLoop(l, dt, reducedMotion);
    }

    // 3. Hold KO states if active
    if (this.santaKoHeld && !this.hasClip('A07_santaKO')) {
      this.santa.setKoVisual(true);
      this.santa.root.position.set(this.santa.basePos.x, this.santa.basePos.y - 0.35, this.santa.basePos.z - 0.52);
      this.santa.root.rotation.set(-1.18, 0, 0.14);
      if (!reducedMotion) {
        this.santa.koStars.rotation.y = elapsed * 3.0;
      }
    }
    if (this.playerKoHeld && !this.hasClip('D04_playerKO')) {
      this.cameraOffsets.posOffset.y = -0.35;
      this.cameraOffsets.rotOffset.z = reducedMotion ? 0 : 0.42;
      this.fxUniforms.uWhiteout.value = 0.92;
    }

    // 4. Advance and apply active one-shot clips
    for (let i = this.clips.length - 1; i >= 0; i--) {
      const c = this.clips[i];
      c.elapsed += dt;
      if (c.elapsed < 0) continue; // deferred start (C09 waiting for the goggles)
      for (const b of c.beats) {
        if (!b.fired && c.elapsed >= b.at) {
          b.fired = true;
          this.onCue(b.cue, this.cueOpts(c));
        }
      }
      const t = Math.min(1, c.elapsed / c.duration);
      this.applyClip(c, t, dt, reducedMotion);
      if (c.elapsed >= c.duration) {
        this.finishClip(c);
        this.clips.splice(i, 1);
      }
    }

    // No lens overlay (C07 fog loop, C09 peek) before the player's goggles actually sit on the eyes
    const putOn = this.playerGogglesUse();
    if (putOn) {
      const gate = gogglesOnAmount((Math.min(1, putOn.elapsed / putOn.duration) - 0.30) / 0.58);
      this.fxUniforms.uGoggles.value = Math.min(Number(this.fxUniforms.uGoggles.value), gate);
    }
  }

  private playerGogglesUse(): ActiveClip | undefined {
    return this.clips.find((c) => c.id === 'C_playerUseItem' && c.opts.item === 1);
  }

  private findLoop(id: LoopId): ActiveLoop | undefined {
    return this.loops.find((l) => l.id === id);
  }

  private getLoopWeight(id: LoopId): number {
    let w = 0;
    for (const l of this.loops) {
      if (l.id === id) w = Math.max(w, l.weight);
    }
    return w;
  }

  private hasClip(id: ClipId): boolean {
    return this.clips.some((c) => c.id === id);
  }

  private resetFramePoses(): void {
    this.cameraOffsets.posOffset.set(0, 0, 0);
    this.cameraOffsets.rotOffset.set(0, 0, 0);
    this.cameraOffsets.fovOffset = 0;

    if (!this.santaKoHeld && !this.hasClip('A07_santaKO') && !this.hasClip('A09_santaIntro')) {
      this.santa.root.position.copy(this.santa.basePos);
      this.santa.root.rotation.set(0, 0, 0);
    }
    // Skeletal rig bones are driven by AnimationMixer; only zero procedural fallback joints
    if (!this.santa.hasSkeletalRig) {
      this.santa.torso.rotation.set(0, 0, 0);
      this.santa.bellyBone.rotation.set(0, 0, 0);
      this.santa.head.rotation.set(0, 0, 0);
      this.santa.beardUpperBone.rotation.set(0, 0, 0);
      this.santa.beardLowerBone.rotation.set(0, 0, 0);
      this.santa.hatTip.rotation.set(0, 0, 0);
      this.santa.leftArm.rotation.set(0, 0, 0);
      this.santa.rightArm.rotation.set(0, 0, 0);
    }
    this.santa.eyelids.rotation.x = 0.25;
    this.santa.snoreBubble.visible = false;
    this.santa.zzzGroup.visible = false;
    this.santa.snowFacePuff.visible = false;
    this.santa.eggnogSplash.visible = false;
    const santaDryerLoop = this.loops.some((l) => l.id === 'C08_hairDryer' && l.opts.side === 'santa' && l.weight >= 0.01);
    if (this.hasClip('A03_santaUseItem') || !santaDryerLoop) {
      this.santa.setHeldItem(0);
    }

    this.hands.leftHand.position.set(-0.34, -0.21, -0.48);
    this.hands.leftHand.rotation.set(0.18, 0.24, 0.08);
    this.hands.rightHand.position.set(0.34, -0.21, -0.48);
    this.hands.rightHand.rotation.set(0.18, -0.24, -0.08);
    if (this.hasClip('C_playerUseItem') || (this.getLoopWeight('C07_gogglesFog') < 0.01 && this.getLoopWeight('C08_hairDryer') < 0.01)) {
      this.hands.setHeldItem(0);
    }

    if (!this.hasClip('B04_flight') && !this.hasClip('B06_eject') && !this.hasClip('C09_gogglesReveal')) {
      this.props.projectileGroup.visible = false;
      this.props.projectileSnow.visible = true;
      this.props.projectileRock.visible = false;
      this.props.projectileGroup.scale.setScalar(1);
    }
    this.props.revealHalo.visible = false;
    if (!this.hasClip('B05_reload')) {
      this.props.hideReloadLineup();
    }
    if (!this.hasClip('C_playerUseItem') && !this.hasClip('A03_santaUseItem') && this.getLoopWeight('C08_hairDryer') < 0.01) {
      this.props.heatHazeMesh.visible = false;
    }

    this.props.cannon.setFuseIntensity(this.getLoopWeight('B02_fuse'), 0);
    this.props.cannon.barrelGroup.rotation.set(0, 0, 0);

    this.fxUniforms.uGoggles.value = 0;
    this.fxUniforms.uGogglesWipe.value = 0;
    this.fxUniforms.uSnowSplat.value = 0;
    this.fxUniforms.uSleep.value = 0;
    this.fxUniforms.uHitFlash.value = 0;
    if (!this.playerKoHeld) {
      this.fxUniforms.uWhiteout.value = 0;
    }
  }

  private applySantaIdle(w: number, elapsed: number, reducedMotion: boolean): void {
    // Periodic blink every ~3.6s (always procedural on eyelids mesh)
    const blinkCycle = elapsed % 3.6;
    if (blinkCycle > 3.45) {
      const blink = Math.sin(((blinkCycle - 3.45) / 0.15) * Math.PI);
      this.santa.eyelids.rotation.x = THREE.MathUtils.lerp(0.25, 1.35, blink * w);
    }

    if (this.santa.hasSkeletalRig) {
      // Trigger periodic SipMug / Hiccup skeletal clips cleanly
      const sipCycle = elapsed % 7.5;
      if (sipCycle < 0.05 && this.clips.length === 0 && this.loops.length <= 1) {
        this.santa.playAction('SipMug', { loop: false, fadeSec: 0.2 });
      } else if (!reducedMotion && sipCycle > 2.4 && sipCycle < 2.46 && this.clips.length === 0 && this.loops.length <= 1) {
        this.santa.playAction('Hiccup', { loop: false, fadeSec: 0.12 });
        this.santa.impulseSecondary(0.32, 0.26, 0.30);
        const cycle = Math.floor(elapsed / 7.5);
        if (cycle !== this.idleHiccupCycle) {
          this.idleHiccupCycle = cycle;
          this.onCue('santa.hiccup');
        }
      } else if (sipCycle > 3.6 && sipCycle < 3.66 && this.clips.length === 0 && this.loops.length <= 1) {
        this.santa.playAction('Idle', { loop: true, fadeSec: 0.3 });
      }
      return;
    }

    const sway = reducedMotion ? 0 : Math.sin(elapsed * 1.15) * 0.045 * w;
    const breath = reducedMotion ? 0 : Math.sin(elapsed * 2.1) * 0.018 * w;
    this.santa.torso.rotation.z += sway;
    this.santa.torso.rotation.x += breath;
    this.santa.head.rotation.z -= sway * 0.6;
    this.santa.hatTip.rotation.z += reducedMotion ? 0 : Math.sin(elapsed * 2.3 - 0.5) * 0.14 * w;

    const sipCycle = elapsed % 6.5;
    if (sipCycle < 1.3) {
      const sip = Math.sin((sipCycle / 1.3) * Math.PI);
      this.santa.rightArm.rotation.x -= 0.72 * sip * w;
      this.santa.rightArm.rotation.y += 0.28 * sip * w;
      this.santa.head.rotation.x -= 0.12 * sip * w;
    } else if (!reducedMotion && sipCycle > 2.2 && sipCycle < 2.55) {
      const cycle = Math.floor(elapsed / 6.5);
      if (cycle !== this.idleHiccupCycle) {
        this.idleHiccupCycle = cycle;
        this.onCue('santa.hiccup');
      }
      const hic = Math.sin(((sipCycle - 2.2) / 0.35) * Math.PI);
      this.santa.torso.rotation.x -= 0.1 * hic * w;
      this.santa.head.rotation.x -= 0.14 * hic * w;
    }
  }

  private applyLoop(l: ActiveLoop, dt: number, reducedMotion: boolean): void {
    const w = l.weight;
    const e = l.elapsed;

    switch (l.id) {
      case 'A01_santaIdle':
        // Handled cleanly via idleWeight above
        break;

      case 'A02_santaThinking': {
        this.santa.torso.rotation.x += 0.14 * w;
        this.santa.head.rotation.x += 0.10 * w;
        this.santa.head.rotation.z += (reducedMotion ? 0.08 : 0.08 + Math.sin(e * 2.1) * 0.05) * w;
        // Left hand strokes the side-front of the beard: a local offset on the Thinking clip, solved for the Meshy
        // body (the old Euler offset buried the hand in its bigger beard). A quaternion stays right across clip phases.
        this.santa.leftArm.quaternion.multiply(THINK_ARM_TMP.identity().slerp(THINK_ARM_OFFSET, w));
        if (!reducedMotion) {
          this.santa.leftArm.rotation.y += Math.sin(e * 7.5) * 0.12 * w;
          this.santa.fingersL.rotateX((0.25 + 0.3 * Math.sin(e * 7.5 + 1.2)) * w); // fingertips scratch the beard
        }
        // Squint eyes at cannon
        this.santa.eyelids.rotation.x = THREE.MathUtils.lerp(0.25, 0.72, w);
        break;
      }

      case 'A06_santaAsleep': {
        this.santa.torso.rotation.x += 0.22 * w;
        this.santa.head.rotation.x += 0.34 * w;
        this.santa.eyelids.rotation.x = THREE.MathUtils.lerp(0.25, 1.45, w);
        this.santa.snoreBubble.visible = true;
        this.santa.zzzGroup.visible = true;
        const breathe = 0.7 + 0.55 * (0.5 + 0.5 * Math.sin(e * 2.4));
        this.santa.snoreBubble.scale.setScalar(breathe * w);
        this.santa.zzzGroup.children.forEach((child, idx) => {
          const phase = (e * 0.7 + idx * 0.33) % 1;
          child.position.y = phase * 0.34;
          child.position.x = idx * 0.06 + Math.sin(phase * 6) * 0.03;
          child.scale.setScalar((0.6 + phase * 0.45) * w);
        });
        break;
      }

      case 'B01b_wildSpin': {
        const targetSpd = reducedMotion ? 4.2 : 10.5;
        this.wildSpinSpeed = targetSpd * w;
        this.props.cannon.turret.rotation.y += this.wildSpinSpeed * dt;
        if (!reducedMotion) {
          this.props.cannon.barrelGroup.rotation.z = Math.sin(e * 12) * 0.06 * w;
        }
        break;
      }

      case 'B02_fuse': {
        this.props.cannon.setFuseIntensity(w, dt);
        if (!reducedMotion) {
          this.props.cannon.barrelGroup.rotation.z += Math.sin(e * 38) * 0.025 * w;
          this.props.cannon.barrelGroup.rotation.x += Math.cos(e * 31) * 0.015 * w;
        }
        break;
      }

      case 'C07_gogglesFog': {
        this.fxUniforms.uGoggles.value = Math.max(Number(this.fxUniforms.uGoggles.value), w);
        // Periodic wipe animation across goggles lenses
        const wipeCycle = e % 2.4;
        const wipe = wipeCycle < 1.2 ? easeInOutQuad(wipeCycle / 1.2) : 1 - easeInOutQuad((wipeCycle - 1.2) / 1.2) * 0.4;
        this.fxUniforms.uGogglesWipe.value = wipe * w;
        // Goggles are worn (on the face), so no held mesh: the lens overlay is the whole effect
        break;
      }

      case 'C08_hairDryer': {
        const useClipOwnsDryer =
          l.opts.side === 'santa' ? this.hasClip('A03_santaUseItem') : this.hasClip('C_playerUseItem');
        if (l.opts.side === 'santa') {
          this.santa.setHeldItem(useClipOwnsDryer ? 0 : 4);
          if (!useClipOwnsDryer) {
            this.santa.leftArm.rotation.x -= 0.72 * w;
            this.santa.leftArm.rotation.y -= 0.2 * w;
            if (!reducedMotion) {
              this.santa.leftArm.rotation.z += Math.sin(e * 28) * 0.03 * w;
            }
          }
        } else {
          this.hands.setHeldItem(useClipOwnsDryer ? 0 : 4);
          if (!useClipOwnsDryer) {
            this.scratchVecA.set(0.25, -0.25, -0.56);
            this.hands.rightHand.position.lerp(this.scratchVecA, w);
            this.hands.rightHand.rotation.set(0.32 * w, 0.28 * w, 0);
            if (!reducedMotion) {
              this.hands.rightHand.position.x += Math.sin(e * 34) * 0.006 * w;
            }
          }
        }
        // Periodic melt droplet puff from muzzle + heat-haze plume
        if (!useClipOwnsDryer) {
          this.props.heatHazeMesh.visible = w > 0.05;
          if (this.props.heatHazeMesh.visible) {
            const anchor = l.opts.side === 'santa' ? this.santa.heldItemAnchor : this.hands.heldItemAnchor;
            this.props.cannon.hopperAnchor.getWorldPosition(this.scratchVecD);
            anchor.lookAt(this.scratchVecD); // dryer nozzle (+Z) at the hopper
            anchor.updateMatrixWorld(true);
            const nozzle = anchor.getObjectByName('NozzleAnchor');
            (nozzle ?? anchor).getWorldPosition(this.scratchVecC);
            aimHeatHaze(this.props.heatHazeMesh, this.scratchVecC, this.scratchVecD, this.scratchVecB);
            this.props.heatHazeMat.uniforms.uIntensity.value = w * 0.9;
          }
        }
        if (Math.floor((e - dt) * 4) !== Math.floor(e * 4)) {
          this.props.cannon.muzzleAnchor.getWorldPosition(this.scratchVecB);
          this.props.burst.spawn(this.scratchVecB, 3, 0xbfe6ff, 0.85, 4.5);
        }
        break;
      }

      case 'D03_playerAsleep': {
        this.fxUniforms.uSleep.value = Math.max(Number(this.fxUniforms.uSleep.value), w);
        if (!reducedMotion) {
          this.cameraOffsets.rotOffset.z += Math.sin(e * 1.1) * 0.045 * w;
          this.cameraOffsets.rotOffset.x -= 0.05 * w;
        }
        break;
      }
    }
  }

  private applyClip(c: ActiveClip, t: number, dt: number, reducedMotion: boolean): void {
    switch (c.id) {
      case 'A09_santaIntro': {
        // Waddle in -> sit plop -> mug toast -> knuckle crack
        if (t < 0.45) {
          const k = easeOutCubic(t / 0.45);
          this.santa.root.position.set(
            this.santa.basePos.x,
            this.santa.basePos.y + Math.abs(Math.sin(t * 16)) * 0.09 * (1 - k),
            THREE.MathUtils.lerp(this.santa.basePos.z - 1.35, this.santa.basePos.z, k),
          );
          if (!reducedMotion) {
            this.santa.root.rotation.z = Math.sin(t * 20) * 0.09 * (1 - k);
          }
        } else if (t < 0.75) {
          const k = Math.sin(((t - 0.45) / 0.3) * Math.PI);
          this.santa.rightArm.rotation.x -= 0.75 * k;
          this.santa.head.rotation.x -= 0.1 * k;
        } else {
          const k = Math.sin(((t - 0.75) / 0.25) * Math.PI);
          this.santa.leftArm.rotation.x -= 0.55 * k;
          this.santa.rightArm.rotation.x -= 0.35 * k;
        }
        break;
      }

      case 'A03_santaUseItem':
      case 'C_playerUseItem': {
        if (c.choreo) {
          this.choreoRunner.apply(c.choreo, t, dt, reducedMotion);
        }
        break;
      }

      case 'A04_santaHitRock': {
        const snap = easeOutCubic(Math.min(1, t / 0.22));
        const wobble = reducedMotion ? 0 : Math.sin(t * 16) * (1 - t);
        const recover = 1 - easeInOutQuad(Math.max(0, (t - 0.22) / 0.78));
        this.santa.head.rotation.x -= (reducedMotion ? 0.22 : 0.48) * snap * recover + wobble * 0.16;
        this.santa.torso.rotation.x -= (reducedMotion ? 0.10 : 0.22) * snap * recover;
        this.santa.hatTip.rotation.x -= 0.45 * snap * recover + wobble * 0.22;
        this.santa.koStars.visible = t < 0.88;
        if (!reducedMotion) {
          this.santa.koStars.rotation.y += dt * 7;
          if (t < 0.25) {
            this.cameraOffsets.posOffset.y -= 0.025 * Math.sin((t / 0.25) * Math.PI);
          }
        }
        if (t >= 0.22 && !c.extraTriggered) {
          c.extraTriggered = true;
          this.santa.commitPendingBumps(true);
        }
        break;
      }

      case 'A05_santaHitPlain': {
        // Powdered face: the puff pops on, then shrinks away; the beard sputters powder twice
        this.santa.snowFacePuff.visible = t < 0.9;
        this.santa.snowFacePuff.scale.setScalar(
          t < 0.1 ? 0.4 + 0.6 * easeOutCubic(t / 0.1) * 1.08 : 1.08 - 1.0 * easeInOutQuad(Math.max(0, (t - 0.45) / 0.45)),
        );
        const sputter = reducedMotion ? 0 : Math.sin(t * 24) * 0.22 * (1 - easeInOutQuad(t));
        this.santa.head.rotation.y += sputter;
        this.santa.head.rotation.x -= 0.20 * Math.sin(easeInOutQuad(t) * Math.PI);
        if (!c.burstFired || (t > 0.32 && !c.extraTriggered)) {
          if (c.burstFired) c.extraTriggered = true;
          c.burstFired = true;
          this.props.impact.puff(this.scratchVecA.copy(TABLE_LAYOUT.santaImpactPos).add(this.scratchVecB.set(0, -0.12, 0.1)), 14, 1.8);
        }
        break;
      }

      case 'A07_santaKO': {
        this.santaKoHeld = true;
        this.santa.setKoVisual(true);
        // Slow dramatic teeter-totter anticipation (0..0.22) -> accelerating heavy fall (0.22..0.78) -> snow thud bounce
        let fallK = 0;
        if (t < 0.22) {
          fallK = -Math.sin((t / 0.22) * Math.PI) * 0.08;
        } else if (t < 0.78) {
          const p = (t - 0.22) / 0.56;
          fallK = p * p * (3 - 2 * p);
        } else {
          const b = (t - 0.78) / 0.22;
          fallK = 1 - Math.sin(b * Math.PI) * 0.06;
        }
        const k = THREE.MathUtils.clamp(fallK, -0.1, 1.02);
        this.santa.root.position.set(
          this.santa.basePos.x,
          this.santa.basePos.y - 0.35 * Math.max(0, k),
          this.santa.basePos.z - 0.52 * k,
        );
        this.santa.root.rotation.set(-1.18 * k, 0, 0.14 * Math.max(0, k));
        if (!reducedMotion) {
          this.santa.koStars.rotation.y += dt * 6;
          if (t > 0.74 && t < 0.90) {
            this.cameraOffsets.posOffset.y -= 0.04 * Math.sin(((t - 0.74) / 0.16) * Math.PI);
          }
        }
        if (t > 0.72 && !c.burstFired) {
          c.burstFired = true;
          this.santa.impulseSecondary(-0.4, -0.35, -0.5);
          this.scratchVecA.set(0, 0.25, TABLE_LAYOUT.santaBasePos.z - 0.55);
          this.props.burst.spawn(this.scratchVecA, 24, 0xeaf4ff, 3.0, 5.5);
        }
        break;
      }

      case 'A08_santaVictory': {
        const laugh = Math.sin(easeInOutQuad(t) * Math.PI * 3);
        this.santa.head.rotation.x -= 0.22 * Math.abs(laugh);
        this.santa.rightArm.rotation.x -= 0.75 * Math.sin(t * Math.PI);
        this.santa.eggnogSplash.visible = t > 0.18 && t < 0.88;
        if (!reducedMotion && Math.floor(t * 3) !== Math.floor((t - dt / c.duration) * 3)) {
          this.santa.impulseSecondary(0.35, 0.25, 0.22);
        }
        break;
      }

      case 'B01_aim': {
        const k = easeOutCubic(t);
        this.props.cannon.turret.rotation.y = lerpAngle(c.startTurretAngle, c.targetTurretAngle, k);
        if (c.opts.target === 'player') {
          this.cameraOffsets.fovOffset = -4.5 * Math.sin(t * Math.PI * 0.5);
        }
        break;
      }

      case 'B03_fire': {
        const kick = Math.sin(Math.min(1, t * 2) * Math.PI);
        this.props.cannon.barrelGroup.rotation.x = -0.18 * kick;
        if (!reducedMotion) {
          this.cameraOffsets.posOffset.y += (Math.random() - 0.5) * 0.015 * (1 - t);
        }
        break;
      }

      case 'B04_flight': {
        const arcHeight = c.opts.target === 'player' ? 0.22 : 0.38;
        const p = easeInOutQuad(Math.min(1, t / 0.78));
        if (t < 0.78) {
          this.props.projectileGroup.visible = true;
          this.props.projectileSnow.visible = true;
          this.props.projectileRock.visible = false;
          this.props.projectileGroup.position.lerpVectors(c.muzzleWorld, c.impactWorld, p);
          this.props.projectileGroup.position.y += Math.sin(p * Math.PI) * arcHeight;
          this.props.projectileGroup.rotation.x += dt * 9;
        } else {
          // Impact ('impact.rock' / 'impact.snow' beat): rock = shell shatters + rock core thunks off, snow = powder splat
          const toPlayer = c.opts.target === 'player';
          if (!c.burstFired) {
            c.burstFired = true;
            // Santa hit: debris flies back over the table (+Z); player hit: away from the camera
            const away = toPlayer
              ? this.scratchVecA.set(0, 0.15, -1).applyQuaternion(this.camera.quaternion).normalize()
              : this.scratchVecA.set(0, 0, 1);
            const scale = toPlayer ? 0.45 : 2; // Santa sits ~3.6 m away: read at that distance
            if (c.opts.isRock) this.props.impact.rock(c.impactWorld, away, scale);
            else this.props.impact.snow(c.impactWorld, away, scale);
          }
          this.props.projectileGroup.visible = false;
          if (toPlayer) {
            const since = (t - 0.78) * c.duration;
            if (!c.opts.isRock) this.fxUniforms.uSnowSplat.value = Math.min(1, since / 0.08);
            if (!reducedMotion) { // short head kick from the hit
              const k = (since < 0.04 ? since / 0.04 : Math.exp(-(since - 0.04) * 12)) * (c.opts.isRock ? 1 : 0.5);
              this.cameraOffsets.posOffset.z += 0.06 * k;
              this.cameraOffsets.rotOffset.x += 0.08 * k;
              this.cameraOffsets.rotOffset.z += 0.03 * k;
            }
          }
        }
        break;
      }

      case 'B05_reload': {
        const n = THREE.MathUtils.clamp(c.opts.n ?? 6, 2, 8);
        const r = THREE.MathUtils.clamp(c.opts.r ?? 3, 1, n - 1);
        this.props.reloadLineup.visible = true;
        const hopperWorld = this.scratchVecA.copy(TABLE_LAYOUT.hopperWorldPos);

        for (let i = 0; i < 8; i++) {
          if (i >= n) {
            this.props.setReloadBall(i, false, this.scratchVecB, 0, false);
            continue;
          }
          const arcX = (i - (n - 1) / 2) * 0.21;
          const startPos = this.scratchVecB.set(arcX, 1.48 + Math.cos((i / n) * Math.PI) * 0.08, -0.05);
          const isRock = i < r;

          // First 35% holds lineup; next 65% dumps sequentially into hopper
          const dropStart = 0.32 + (i / n) * 0.45;
          const dropDur = 0.22;
          if (t < dropStart) {
            this.props.setReloadBall(i, true, startPos, easeOutCubic(Math.min(1, t / 0.2)), isRock);
          } else {
            const k = easeInOutQuad(Math.min(1, (t - dropStart) / dropDur));
            this.scratchVecC.lerpVectors(startPos, hopperWorld, k);
            this.scratchVecC.y += Math.sin(k * Math.PI) * 0.12;
            const scale = 1 - k * 0.65;
            this.props.setReloadBall(i, k < 1, this.scratchVecC, scale, isRock);
          }
        }
        this.props.flushReloadInstances();
        break;
      }

      case 'B06_eject': {
        // Hair dryer pops snowball out of cannon, reveals rock/snow, then melts it down
        this.props.projectileGroup.visible = t < 0.96;
        const isRock = Boolean(c.opts.isRock);
        const popT = easeOutCubic(Math.min(1, t / 0.56));
        const endPos = this.scratchVecA.set(0.42, 0.85, 0.12);
        this.props.projectileGroup.position.lerpVectors(c.muzzleWorld, endPos, popT);
        this.props.projectileGroup.position.y += Math.sin(popT * Math.PI) * 0.42;
        this.props.projectileGroup.rotation.z += dt * (t < 0.58 ? 8 : 1.5);

        if (t < 0.30) {
          this.props.projectileSnow.visible = true;
          this.props.projectileRock.visible = false;
          this.props.projectileGroup.scale.setScalar(1);
        } else {
          this.props.projectileSnow.visible = !isRock;
          this.props.projectileRock.visible = isRock;
          if (!c.burstFired) {
            c.burstFired = true;
            this.props.burst.spawn(
              this.props.projectileGroup.position,
              14,
              isRock ? 0x6f7a8a : 0xeff7ff,
              2.1,
              4.2,
            );
          }
          // Melt puddle squash + steam puffs
          if (t > 0.62) {
            const melt = easeInOutQuad((t - 0.62) / 0.34);
            this.props.projectileGroup.scale.set(1 + melt * 0.45, Math.max(0.08, 1 - melt * 0.88), 1 + melt * 0.45);
            this.props.projectileGroup.position.y = THREE.MathUtils.lerp(0.85, 0.79, melt);
            if (!c.extraTriggered) {
              c.extraTriggered = true;
              this.props.burst.spawn(this.props.projectileGroup.position, 10, 0xd8f1ff, 1.1, -1.6);
            }
          }
        }
        break;
      }

      case 'C09_gogglesReveal': {
        // Private goggles reveal: red-tinted lens vision + glowing snowball/rock preview inside cannon hopper/muzzle
        const isRock = Boolean(c.opts.isRock);
        // Lenses stay on (no drop-in replay); they lift off only in the last 15%
        this.fxUniforms.uGoggles.value = t > 0.85 ? 1 - easeInOutQuad((t - 0.85) / 0.15) : 1;
        this.fxUniforms.uGogglesWipe.value = 1.0;

        // The chambered ball rises out of the hopper, hovers with a tinted halo, then sinks back
        const rise = t < 0.3 ? easeOutCubic(t / 0.3) : t > 0.8 ? 1 - easeInOutQuad((t - 0.8) / 0.2) : 1;
        this.props.projectileGroup.visible = true;
        this.props.projectileSnow.visible = !isRock;
        this.props.projectileRock.visible = isRock;
        this.props.cannon.hopperAnchor.getWorldPosition(this.props.projectileGroup.position);
        this.props.projectileGroup.position.y += -0.04 + rise * 0.24 + (reducedMotion ? 0 : Math.sin(t * 9) * 0.01);
        this.props.projectileGroup.scale.setScalar(1.15);
        this.props.projectileGroup.rotation.y += dt * 2.5;
        const halo = this.props.revealHalo;
        halo.visible = rise > 0.05;
        halo.position.copy(this.props.projectileGroup.position);
        halo.scale.setScalar(0.34 * rise);
        halo.material.color.setHex(isRock ? 0xff4a3a : 0x7fd8ff);
        halo.material.opacity = rise;

        if (!c.burstFired && t > 0.25) {
          c.burstFired = true;
          this.props.burst.spawn(
            this.props.projectileGroup.position,
            8,
            isRock ? 0xff5a5a : 0x99e0ff,
            0.6,
            0.8,
          );
        }
        break;
      }

      case 'D01_playerHitRock': {
        const decay = 1 - t;
        this.fxUniforms.uHitFlash.value = Math.sin(Math.min(1, t * 2.5) * Math.PI) * 0.95;
        if (t >= 0.18 && !c.extraTriggered) {
          c.extraTriggered = true;
          this.hands.commitPendingBumps();
        }
        if (t >= 0.5 && !c.burstFired) { // Santa chuckles at the bonk
          c.burstFired = true;
          if (this.getLoopWeight('A06_santaAsleep') < 0.01) {
            this.santa.playAction('Laugh', { loop: false, fadeSec: 0.12 });
            this.santa.impulseSecondary(0.2, 0.15, 0.15);
            this.onCue('santa.chuckle');
          }
        }
        this.hands.dizzyStars.visible = true;
        if (!reducedMotion) {
          this.cameraOffsets.posOffset.set(
            Math.sin(t * 48) * 0.065 * decay,
            Math.cos(t * 39) * 0.055 * decay,
            0.03 * decay,
          );
          this.cameraOffsets.rotOffset.set(
            Math.sin(t * 34) * 0.04 * decay,
            Math.cos(t * 29) * 0.04 * decay,
            Math.sin(t * 42) * 0.07 * decay,
          );
        }
        break;
      }

      case 'D02_playerHitPlain': {
        // Splat holds a beat, then slides down and melts (uSnowSplat 1..2 = slide/melt phase, see shaders.ts)
        this.fxUniforms.uSnowSplat.value = t < 0.12 ? 1 : 1 + easeInOutQuad((t - 0.12) / 0.88);
        break;
      }

      case 'D04_playerKO': {
        this.playerKoHeld = true;
        const drop = easeInOutQuad(Math.min(1, t * 1.15));
        this.cameraOffsets.posOffset.y = -0.35 * drop;
        if (!reducedMotion) {
          this.cameraOffsets.rotOffset.z = 0.42 * drop;
          this.cameraOffsets.rotOffset.x = -0.22 * drop;
        }
        this.fxUniforms.uWhiteout.value = THREE.MathUtils.clamp((t - 0.35) / 0.55, 0, 0.92);
        break;
      }
    }
  }

  private cueOpts(c: ActiveClip): ClipOpts {
    return c.choreo ? { ...c.opts, side: c.choreo.side, item: c.choreo.item } : c.opts;
  }

  private finishClip(c: ActiveClip): void {
    if (c.timeoutId !== null) {
      clearTimeout(c.timeoutId);
      c.timeoutId = null;
    }
    // A clip cut short (timeout at very low fps) still ends its sustained sounds
    for (const b of c.beats) {
      if (!b.fired && isStopCue(b.cue)) {
        b.fired = true;
        this.onCue(b.cue, this.cueOpts(c));
      }
    }
    if (c.choreo) {
      this.choreoRunner.finish();
    }
    if (c.id === 'B01_aim') {
      this.props.cannon.turret.rotation.y = c.targetTurretAngle;
    } else if (c.id === 'A05_santaHitPlain') {
      this.santa.snowFacePuff.visible = false;
    } else if (c.id === 'A08_santaVictory') {
      this.santa.eggnogSplash.visible = false;
    } else if (c.id === 'B05_reload') {
      this.props.hideReloadLineup();
    } else if (c.id === 'A04_santaHitRock') {
      this.santa.commitPendingBumps(true);
    } else if (c.id === 'D01_playerHitRock') {
      this.hands.commitPendingBumps();
    }
    c.resolve();
  }

  dispose(): void {
    this.choreoRunner.dispose();
    this.cannonMixer.stopAllAction();
    this.santaMixer.stopAllAction();
    for (const c of this.clips) {
      if (c.timeoutId !== null) {
        clearTimeout(c.timeoutId);
        c.timeoutId = null;
      }
      c.resolve();
    }
    this.clips.length = 0;
    this.loops.length = 0;
  }
}

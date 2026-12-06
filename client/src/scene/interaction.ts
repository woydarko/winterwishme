import * as THREE from 'three';
import type { ItemId, Side } from '../game/types';
import type { MaterialLibrary } from './materials';
import type { PropsRig } from './props';
import type { SantaRig } from './characters';
import { smoothDamp } from './spring';

export const MAX_LOOK_YAW_RAD = THREE.MathUtils.degToRad(30);
export const MAX_LOOK_PITCH_RAD = THREE.MathUtils.degToRad(15);

/** Maps normalized screen coords [-1, 1] to clamped first-person look offsets. */
export function computeLookOffsets(ndcX: number, ndcY: number): { yaw: number; pitch: number } {
  const x = THREE.MathUtils.clamp(ndcX, -1, 1);
  const y = THREE.MathUtils.clamp(ndcY, -1, 1);
  const yaw = THREE.MathUtils.clamp(-x * MAX_LOOK_YAW_RAD, -MAX_LOOK_YAW_RAD, MAX_LOOK_YAW_RAD);
  const pitch = THREE.MathUtils.clamp(y * MAX_LOOK_PITCH_RAD, -MAX_LOOK_PITCH_RAD, MAX_LOOK_PITCH_RAD);
  return {
    yaw: yaw === 0 ? 0 : yaw,
    pitch: pitch === 0 ? 0 : pitch,
  };
}

type HitMeta =
  | { kind: 'item'; side: Side; slot: number }
  | { kind: 'santa' }
  | { kind: 'cannon' }
  | { kind: 'myself' };

export class SceneInteraction {
  readonly group = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2(0, 0);
  private readonly hitTargets: THREE.Object3D[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];

  private readonly itemHitMeshes: { player: THREE.Mesh[]; santa: THREE.Mesh[] };
  private occupiedSlots: { player: boolean[]; santa: boolean[] } = {
    player: [false, false, false, false],
    santa: [false, false, false, false],
  };

  private itemClickCbs: Array<(side: Side, slot: number) => void> = [];
  private targetClickCbs: Array<(target: Side) => void> = [];

  private targetYaw = 0;
  private targetPitch = 0;
  currentYaw = 0;
  currentPitch = 0;
  private readonly yawState = { velocity: 0 };
  private readonly pitchState = { velocity: 0 };

  private lastHoverCheckMs = 0;
  private downX = 0;
  private downY = 0;

  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onPointerDownBound: (e: PointerEvent) => void;
  private readonly onPointerUpBound: (e: PointerEvent) => void;
  private readonly onPointerLeaveBound: () => void;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly mats: MaterialLibrary,
    private readonly props: PropsRig,
    private readonly santa: SantaRig,
    private readonly getAimTarget: () => Side,
  ) {
    this.group.name = 'InteractionHitBoxes';

    const makeHitBox = (
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      meta: HitMeta,
    ): THREE.Mesh => {
      const geo = new THREE.BoxGeometry(w, h, d);
      this.geometries.push(geo);
      const mesh = new THREE.Mesh(geo, this.mats.hitBoxMat);
      mesh.position.set(x, y, z);
      mesh.userData.hitMeta = meta;
      this.group.add(mesh);
      this.hitTargets.push(mesh);
      return mesh;
    };

    const makeSlotHits = (side: Side) =>
      this.props.slotGroups[side].map((slotGrp, slot) => {
        const m = makeHitBox(
          0.28,
          0.18,
          0.24,
          slotGrp.position.x,
          slotGrp.position.y + 0.08,
          slotGrp.position.z,
          { kind: 'item', side, slot },
        );
        m.visible = false;
        return m;
      });

    this.itemHitMeshes = {
      player: makeSlotHits('player'),
      santa: makeSlotHits('santa'),
    };

    // Santa target hitbox (torso + head area)
    makeHitBox(0.92, 1.28, 0.72, this.santa.basePos.x, this.santa.basePos.y + 0.68, this.santa.basePos.z + 0.05, {
      kind: 'santa',
    });

    // Cannon hitbox (triggers 'player' only when cannon is aimed at 'player')
    makeHitBox(0.54, 0.44, 0.62, 0, 1.02, -0.04, { kind: 'cannon' });

    // Dedicated "MYSELF" plaque hitbox (always triggers 'player')
    makeHitBox(0.28, 0.14, 0.16, 0, 0.81, 0.25, { kind: 'myself' });

    this.onPointerMoveBound = (e) => this.handlePointerMove(e);
    this.onPointerDownBound = (e) => this.handlePointerDown(e);
    this.onPointerUpBound = (e) => this.handlePointerUp(e);
    this.onPointerLeaveBound = () => {
      this.targetYaw = 0;
      this.targetPitch = 0;
      this.props.setItemHighlight(null, -1);
      this.canvas.style.cursor = 'default';
    };

    canvas.addEventListener('pointermove', this.onPointerMoveBound);
    canvas.addEventListener('pointerdown', this.onPointerDownBound);
    canvas.addEventListener('pointerup', this.onPointerUpBound);
    canvas.addEventListener('pointerleave', this.onPointerLeaveBound);
  }

  onItemClick(cb: (side: Side, slot: number) => void): void {
    this.itemClickCbs.push(cb);
  }

  onTargetClick(cb: (target: Side) => void): void {
    this.targetClickCbs.push(cb);
  }

  syncOccupancy(playerItems: ItemId[], santaItems: ItemId[]): void {
    for (let i = 0; i < 4; i++) {
      const pOcc = (playerItems[i] ?? 0) !== 0;
      const sOcc = (santaItems[i] ?? 0) !== 0;
      this.occupiedSlots.player[i] = pOcc;
      this.occupiedSlots.santa[i] = sOcc;
      this.itemHitMeshes.player[i].visible = pOcc;
      this.itemHitMeshes.santa[i].visible = sOcc;
    }
  }

  update(dt: number, reducedMotion: boolean): void {
    const smoothTime = reducedMotion ? 0.28 : 0.14;
    this.currentYaw = smoothDamp(this.currentYaw, this.targetYaw, this.yawState, smoothTime, dt);
    this.currentPitch = smoothDamp(this.currentPitch, this.targetPitch, this.pitchState, smoothTime, dt);
  }

  private updateNdc(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private pick(): HitMeta | null {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.hitTargets, false);
    for (const h of hits) {
      const meta = h.object.userData.hitMeta as HitMeta | undefined;
      if (!meta) continue;
      if (meta.kind === 'cannon' && this.getAimTarget() !== 'player') {
        continue;
      }
      if (meta.kind === 'item' && !this.occupiedSlots[meta.side][meta.slot]) {
        continue;
      }
      return meta;
    }
    return null;
  }

  private handlePointerMove(e: PointerEvent): void {
    this.updateNdc(e);
    const look = computeLookOffsets(this.pointerNdc.x, this.pointerNdc.y);
    this.targetYaw = look.yaw;
    this.targetPitch = look.pitch;

    const now = performance.now();
    if (now - this.lastHoverCheckMs < 40) return;
    this.lastHoverCheckMs = now;

    const hit = this.pick();
    if (hit) {
      this.canvas.style.cursor = 'pointer';
      if (hit.kind === 'item') {
        this.props.setItemHighlight(hit.side, hit.slot);
      } else {
        this.props.setItemHighlight(null, -1);
      }
    } else {
      this.canvas.style.cursor = 'default';
      this.props.setItemHighlight(null, -1);
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    this.downX = e.clientX;
    this.downY = e.clientY;
  }

  private handlePointerUp(e: PointerEvent): void {
    const dist = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
    if (dist > 8) return;

    this.updateNdc(e);
    const hit = this.pick();
    if (!hit) return;

    if (hit.kind === 'item') {
      for (const cb of this.itemClickCbs) cb(hit.side, hit.slot);
    } else if (hit.kind === 'santa') {
      for (const cb of this.targetClickCbs) cb('santa');
    } else if (hit.kind === 'cannon' || hit.kind === 'myself') {
      for (const cb of this.targetClickCbs) cb('player');
    }
  }

  dispose(): void {
    this.canvas.removeEventListener('pointermove', this.onPointerMoveBound);
    this.canvas.removeEventListener('pointerdown', this.onPointerDownBound);
    this.canvas.removeEventListener('pointerup', this.onPointerUpBound);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeaveBound);
    this.canvas.style.cursor = 'default';
    this.itemClickCbs.length = 0;
    this.targetClickCbs.length = 0;
    for (const g of this.geometries) g.dispose();
  }
}

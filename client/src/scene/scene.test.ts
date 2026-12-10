import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { ItemId } from '../game/types';
import { createScene } from './index';
import { computeLookOffsets, MAX_LOOK_PITCH_RAD, MAX_LOOK_YAW_RAD, SceneInteraction } from './interaction';
import { MaterialLibrary, mergeColoredParts } from './materials';
import { buildEnvironment } from './environment';
import { buildProps, rockGeometry, snowballGeometry } from './props';
import { buildPlayerHands, buildSanta } from './characters';
import { SceneAnimator } from './animation';
import { TABLE_LAYOUT } from './assetCatalog';
import { buildPickupCurve, getItemUseDuration, ITEM_USE_DURATIONS } from './itemChoreography';
import { Spring } from './spring';

function installFakeDoc() {
  const noop = () => {};
  const fakeCtx = {
    canvas: { width: 512, height: 320 },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'round',
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
    fillRect: noop,
    strokeRect: noop,
    clearRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    ellipse: noop,
    fill: noop,
    stroke: noop,
    fillText: noop,
    strokeText: noop,
    save: noop,
    restore: noop,
    translate: noop,
    createRadialGradient: () => ({ addColorStop: noop }),
  };
  const origDoc = globalThis.document;
  (globalThis as unknown as { document: unknown }).document = {
    createElement: () => ({ width: 512, height: 320, getContext: () => fakeCtx }),
  };
  return () => {
    (globalThis as unknown as { document: unknown }).document = origDoc;
  };
}

describe('scene helpers and API contract', () => {
  it('clamps mouse look-around to +/-30 deg yaw and +/-15 deg pitch', () => {
    const center = computeLookOffsets(0, 0);
    expect(center.yaw).toBe(0);
    expect(center.pitch).toBe(0);

    const extreme = computeLookOffsets(3.5, -2.5);
    expect(extreme.yaw).toBeCloseTo(-MAX_LOOK_YAW_RAD, 6);
    expect(extreme.pitch).toBeCloseTo(-MAX_LOOK_PITCH_RAD, 6);

    const opp = computeLookOffsets(-5, 5);
    expect(opp.yaw).toBeCloseTo(MAX_LOOK_YAW_RAD, 6);
    expect(opp.pitch).toBeCloseTo(MAX_LOOK_PITCH_RAD, 6);
  });

  it('merges indexed and non-indexed colored geometries into one vertex-colored mesh', () => {
    const merged = mergeColoredParts([
      { geo: new THREE.BoxGeometry(1, 1, 1), color: 0xff0000 },
      { geo: new THREE.SphereGeometry(0.5, 8, 6), color: 0x00ff00 },
    ]);
    expect(merged.getAttribute('position')).toBeDefined();
    expect(merged.getAttribute('normal')).toBeDefined();
    expect(merged.getAttribute('uv')).toBeDefined();
    expect(merged.getAttribute('color')).toBeDefined();
    expect(merged.getAttribute('position').count).toBeGreaterThan(36);
    merged.dispose();
  });

  it('builds lumpy snowball and frosted rock geometry close to their radius', () => {
    const radii = (g: THREE.BufferGeometry) => {
      const p = g.getAttribute('position');
      const r: number[] = [];
      for (let i = 0; i < p.count; i++) r.push(Math.hypot(p.getX(i), p.getY(i), p.getZ(i)));
      return [Math.min(...r), Math.max(...r)];
    };
    const [sMin, sMax] = radii(snowballGeometry(0.085, 7));
    expect(sMin).toBeGreaterThan(0.085 * 0.6); // clumps sit partly inside the ball
    expect(sMax).toBeLessThan(0.085 * 1.25);
    const rock = rockGeometry(0.074, 3);
    const [, rMax] = radii(rock);
    expect(rMax).toBeLessThan(0.074 * 1.3);
    const col = rock.getAttribute('color');
    expect(col.count).toBe(rock.getAttribute('position').count);
    expect(col.getX(0)).toBe(col.getX(1)); // one flat colour per face
  });

  it('converges Spring toward target', () => {
    const spring = new Spring(180, 14, 0);
    spring.target = 1;
    for (let i = 0; i < 120; i++) {
      spring.update(1 / 60);
    }
    expect(spring.position).toBeCloseTo(1, 2);
  });

  it('raycasts invisible MeshBasicMaterial({ visible: false }) hitboxes', () => {
    const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    cam.position.set(0, 0, 5);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld(true);

    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    box.updateMatrixWorld(true);

    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(0, 0), cam);
    const hits = rc.intersectObjects([box], false);
    expect(hits.length).toBeGreaterThan(0);
    box.geometry.dispose();
    (box.material as THREE.Material).dispose();
  });

  it('exports createScene() implementing SceneAPI shape', () => {
    const api = createScene();
    expect(typeof api.mount).toBe('function');
    expect(typeof api.setTable).toBe('function');
    expect(typeof api.play).toBe('function');
    expect(typeof api.loop).toBe('function');
    expect(typeof api.onItemClick).toBe('function');
    expect(typeof api.onTargetClick).toBe('function');
    expect(typeof api.onItemHover).toBe('function');
    expect(typeof api.setReducedMotion).toBe('function');
    expect(typeof api.dispose).toBe('function');
    api.dispose();
  });

  it('stays within V2 triangle (<=200k) and draw-call (<=120) budgets', () => {
    const restoreDoc = installFakeDoc();
    try {
      const mats = new MaterialLibrary();
      const env = buildEnvironment(mats);
      const props = buildProps(mats, env.slotPositions);
      const santa = buildSanta(mats);
      const hands = buildPlayerHands(mats);

      // Populate all 8 item slots with worst-case multi-mesh items (Goggles / Magic Carrot / Music Box)
      props.syncItems([1, 3, 5, 4], [1, 3, 5, 6]);
      santa.setBumps(4);
      hands.setBumps(4);

      const root = new THREE.Group();
      root.add(env.group, props.group, santa.root, hands.root);

      let drawCalls = 0;
      let triangles = 0;
      root.traverseVisible((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints) {
          drawCalls += 1;
        }
        const geo = (obj as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
        if (!geo) return;
        const pos = geo.getAttribute('position');
        if (!pos) return;
        const baseTris = geo.index ? geo.index.count / 3 : pos.count / 3;
        const mult = (obj as THREE.InstancedMesh).isInstancedMesh
          ? (obj as THREE.InstancedMesh).count
          : 1;
        triangles += baseTris * mult;
      });

      console.info(`Scene budget check: drawCalls=${drawCalls}, triangles=${Math.round(triangles)}`);
      expect(drawCalls).toBeLessThanOrEqual(120);
      expect(triangles).toBeLessThanOrEqual(200_000);

      hands.dispose();
      santa.dispose();
      props.dispose();
      env.dispose();
      mats.dispose();
    } finally {
      restoreDoc();
    }
  });

  it('resolves play() on fallback timer even without frame updates', async () => {
    vi.useFakeTimers();
    const restoreDoc = installFakeDoc();
    try {
      const mats = new MaterialLibrary();
      const env = buildEnvironment(mats);
      const props = buildProps(mats, env.slotPositions);
      const santa = buildSanta(mats);
      const hands = buildPlayerHands(mats);
      const cam = new THREE.PerspectiveCamera(54, 16 / 9, 0.08, 95);
      const fxUniforms: Record<string, THREE.IUniform<unknown>> = {
        uGoggles: { value: 0 },
        uGogglesWipe: { value: 0 },
        uSnowSplat: { value: 0 },
        uSleep: { value: 0 },
        uHitFlash: { value: 0 },
        uWhiteout: { value: 0 },
      };
      const animator = new SceneAnimator(santa, hands, props, cam, fxUniforms);
      let done = false;
      const p = animator.play('B03_fire').then(() => {
        done = true;
      });
      // B03_fire nominal duration = 0.7s -> timer at 950ms
      vi.advanceTimersByTime(960);
      await p;
      expect(done).toBe(true);

      animator.dispose();
      hands.dispose();
      santa.dispose();
      props.dispose();
      env.dispose();
      mats.dispose();
    } finally {
      vi.useRealTimers();
      restoreDoc();
    }
  });

  it('emits audio cues on the animation frame and loopStart/loopStop with each loop', async () => {
    vi.useFakeTimers();
    const restoreDoc = installFakeDoc();
    try {
      const mats = new MaterialLibrary();
      const env = buildEnvironment(mats);
      const props = buildProps(mats, env.slotPositions);
      const santa = buildSanta(mats);
      const hands = buildPlayerHands(mats);
      const cam = new THREE.PerspectiveCamera(54, 16 / 9, 0.08, 95);
      const fxUniforms: Record<string, THREE.IUniform<unknown>> = {
        uGoggles: { value: 0 }, uGogglesWipe: { value: 0 }, uSnowSplat: { value: 0 },
        uSleep: { value: 0 }, uHitFlash: { value: 0 }, uWhiteout: { value: 0 },
      };
      const animator = new SceneAnimator(santa, hands, props, cam, fxUniforms);
      const cues: [number, string][] = [];
      let clock = 0;
      animator.onCue = (c) => cues.push([+clock.toFixed(3), c]);
      const step = (sec: number) => {
        for (let i = 0; i < Math.round(sec / 0.01); i++) { clock += 0.01; animator.update(0.01, clock, false); }
      };

      const stop = animator.loop('A06_santaAsleep');
      expect(cues.map((c) => c[1])).toEqual(['loopStart:A06_santaAsleep']);
      step(0.5);
      stop();
      stop(); // idempotent
      expect(cues.map((c) => c[1])).toEqual(['loopStart:A06_santaAsleep', 'loopStop:A06_santaAsleep']);

      // Rock flight (0.9 s): whoosh at once, BONK on the impact frame (t = 0.78 -> 0.702 s)
      cues.length = 0;
      clock = 0;
      void animator.play('B04_flight', { target: 'santa', isRock: true });
      step(1.0);
      const impact = cues.find((c) => c[1] === 'impact.rock')!;
      expect(cues.map((c) => c[1])).toEqual(['snowball.whoosh', 'impact.rock']);
      expect(impact[0]).toBeGreaterThanOrEqual(0.702);
      expect(impact[0]).toBeLessThan(0.702 + 0.011);

      // A use clip cut short by its timeout still ends its lullaby
      cues.length = 0;
      void animator.play('C_playerUseItem', { side: 'player', item: 5, slot: 0 });
      step(2.2); // past lid open (0.509 * 3.9 s)
      expect(cues.map((c) => c[1])).toContain('item.musicbox.lullabyStart');
      vi.advanceTimersByTime(5000);
      expect(cues.map((c) => c[1])).toContain('item.musicbox.lullabyStop');

      animator.dispose();
      hands.dispose();
      santa.dispose();
      props.dispose();
      env.dispose();
      mats.dispose();
    } finally {
      vi.useRealTimers();
      restoreDoc();
    }
  });

  it('emits onItemHover with screen coords and clears on leave, plus debounces target clicks', () => {
    const listeners = new Map<string, (e: unknown) => void>();
    const fakeCanvas = {
      style: { cursor: 'default' },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      addEventListener: (ev: string, cb: (e: unknown) => void) => listeners.set(ev, cb),
      removeEventListener: (ev: string) => listeners.delete(ev),
    } as unknown as HTMLCanvasElement;

    const restoreDoc = installFakeDoc();
    try {
      const mats = new MaterialLibrary();
      const env = buildEnvironment(mats);
      const props = buildProps(mats, env.slotPositions);
      const santa = buildSanta(mats);
      const cam = new THREE.PerspectiveCamera(52, 800 / 600, 0.08, 95);
      cam.position.copy(TABLE_LAYOUT.camPos);
      cam.lookAt(TABLE_LAYOUT.camLookTarget);
      cam.updateMatrixWorld(true);

      const interaction = new SceneInteraction(fakeCanvas, cam, mats, props, santa, () => 'santa');
      interaction.syncOccupancy([1, 0, 0, 0], [0, 0, 0, 0]);
      interaction.group.updateMatrixWorld(true);

      // Project slot 0 hitbox center to screen pixels
      const slotPos = props.slotGroups.player[0].position.clone().add(new THREE.Vector3(0, 0.08, 0));
      slotPos.project(cam);
      const cx = ((slotPos.x + 1) / 2) * 800;
      const cy = (-(slotPos.y - 1) / 2) * 600;

      const hovers: Array<[string, number, { x: number; y: number } | null]> = [];
      interaction.onItemHover((side, slot, scr) => hovers.push([side, slot, scr]));

      const origNow = performance.now;
      let tMs = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => tMs);
      try {
        listeners.get('pointermove')?.({ clientX: cx, clientY: cy });
        expect(hovers.length).toBe(1);
        expect(hovers[0][0]).toBe('player');
        expect(hovers[0][1]).toBe(0);
        expect(hovers[0][2]).toEqual({ x: cx, y: cy });

        listeners.get('pointerleave')?.({});
        expect(hovers.length).toBe(2);
        expect(hovers[1][2]).toBeNull();

        // Double-click debounce on Santa center
        const santaPos = santa.basePos.clone().add(new THREE.Vector3(0, 0.56, 0.06));
        santaPos.project(cam);
        const sx = ((santaPos.x + 1) / 2) * 800;
        const sy = (-(santaPos.y - 1) / 2) * 600;
        const targets: string[] = [];
        interaction.onTargetClick((tgt) => targets.push(tgt));

        listeners.get('pointerdown')?.({ clientX: sx, clientY: sy });
        listeners.get('pointerup')?.({ clientX: sx, clientY: sy });
        listeners.get('pointerdown')?.({ clientX: sx, clientY: sy });
        listeners.get('pointerup')?.({ clientX: sx, clientY: sy });
        expect(targets).toEqual(['santa']);

        tMs = 1600;
        listeners.get('pointerdown')?.({ clientX: sx, clientY: sy });
        listeners.get('pointerup')?.({ clientX: sx, clientY: sy });
        expect(targets).toEqual(['santa', 'santa']);
      } finally {
        vi.restoreAllMocks();
        void origNow;
      }

      interaction.dispose();
      santa.dispose();
      props.dispose();
      env.dispose();
      mats.dispose();
    } finally {
      restoreDoc();
    }
  });

  it('keeps all 6 item choreography durations in [2.5, 4.0] s and builds curved pickup paths', () => {
    for (const id of [1, 2, 3, 4, 5, 6] as const) {
      const dur = getItemUseDuration(id);
      expect(ITEM_USE_DURATIONS[id]).toBe(dur);
      expect(dur).toBeGreaterThanOrEqual(2.5);
      expect(dur).toBeLessThanOrEqual(4.0);
    }
    const start = new THREE.Vector3(-0.6, 0.79, 0.76);
    const end = new THREE.Vector3(0.2, 1.54, 1.63);
    const curve = buildPickupCurve(start, end, 0.24);
    const p0 = curve.getPoint(0);
    const pMid = curve.getPoint(0.5);
    const p1 = curve.getPoint(1);
    expect(p0.distanceTo(start)).toBeLessThan(1e-4);
    expect(p1.distanceTo(end)).toBeLessThan(1e-4);
    expect(pMid.y).toBeGreaterThan((start.y + end.y) * 0.5);
  });

  it('syncs C_playerUseItem fallback timeout with updated item durations', async () => {
    vi.useFakeTimers();
    const restoreDoc = installFakeDoc();
    try {
      const mats = new MaterialLibrary();
      const env = buildEnvironment(mats);
      const props = buildProps(mats, env.slotPositions);
      const santa = buildSanta(mats);
      const hands = buildPlayerHands(mats);
      const cam = new THREE.PerspectiveCamera(54, 16 / 9, 0.08, 95);
      const fxUniforms: Record<string, THREE.IUniform<unknown>> = {
        uGoggles: { value: 0 },
        uGogglesWipe: { value: 0 },
        uSnowSplat: { value: 0 },
        uSleep: { value: 0 },
        uHitFlash: { value: 0 },
        uWhiteout: { value: 0 },
      };
      const animator = new SceneAnimator(santa, hands, props, cam, fxUniforms);
      let done = false;
      const p = animator.play('C_playerUseItem', { side: 'player', item: 5, slot: 0 }).then(() => {
        done = true;
      });
      // Music Box duration = 3.9s -> must NOT resolve at 2.5s, MUST resolve after 3.9s + 250ms
      vi.advanceTimersByTime(2500);
      await Promise.resolve();
      expect(done).toBe(false);

      vi.advanceTimersByTime(1700);
      await p;
      expect(done).toBe(true);

      animator.dispose();
      hands.dispose();
      santa.dispose();
      props.dispose();
      env.dispose();
      mats.dispose();
    } finally {
      vi.useRealTimers();
      restoreDoc();
    }
  });

  it('keeps strictly one visible mesh per item across every phase of C_playerUseItem and A03_santaUseItem', () => {
    function countVisibleItemMeshes(roots: THREE.Object3D[], itemId: ItemId): number {
      let count = 0;
      const walk = (obj: THREE.Object3D) => {
        if (!obj.visible) return;
        if (obj.userData.itemId === itemId) {
          count += 1;
        }
        for (const child of obj.children) {
          walk(child);
        }
      };
      for (const r of roots) walk(r);
      return count;
    }

    const restoreDoc = installFakeDoc();
    try {
      const mats = new MaterialLibrary();
      const env = buildEnvironment(mats);
      const props = buildProps(mats, env.slotPositions);
      const santa = buildSanta(mats);
      const hands = buildPlayerHands(mats);
      const cam = new THREE.PerspectiveCamera(54, 16 / 9, 0.08, 95);
      const fxUniforms: Record<string, THREE.IUniform<unknown>> = {
        uGoggles: { value: 0 },
        uGogglesWipe: { value: 0 },
        uSnowSplat: { value: 0 },
        uSleep: { value: 0 },
        uHitFlash: { value: 0 },
        uWhiteout: { value: 0 },
      };
      const animator = new SceneAnimator(santa, hands, props, cam, fxUniforms);
      const roots = [props.group, santa.root, hands.root];

      for (const side of ['player', 'santa'] as const) {
        for (const item of [1, 2, 3, 4, 5, 6] as const) {
          const slot = (item - 1) % 4;
          const playerTray: ItemId[] = [0, 0, 0, 0];
          const santaTray: ItemId[] = [0, 0, 0, 0];
          if (side === 'player') playerTray[slot] = item;
          else santaTray[slot] = item;

          props.syncItems(playerTray, santaTray);
          expect(countVisibleItemMeshes(roots, item)).toBe(1);

          // Optionally start concurrent loops (goggles fog / hair dryer) that could double-spawn held items
          let stopExtraLoop: (() => void) | null = null;
          if (side === 'player' && item === 1) stopExtraLoop = animator.loop('C07_gogglesFog');
          if (item === 4) stopExtraLoop = animator.loop('C08_hairDryer', { side });

          const clip = side === 'player' ? 'C_playerUseItem' : 'A03_santaUseItem';
          const dur = getItemUseDuration(item);
          void animator.play(clip, { side, item, slot });

          // Immediately at t = 0 (frame 0) and across pickup -> action -> follow-through -> consume
          animator.update(0.001, 0.001, false);
          expect(countVisibleItemMeshes(roots, item)).toBe(1);

          // Simulate mid-clip setTable/syncItems state updates (both pre-consume and post-consume tray)
          props.syncItems(playerTray, santaTray);
          animator.update(dur * 0.15, dur * 0.15, false);
          expect(countVisibleItemMeshes(roots, item)).toBe(1);

          animator.update(dur * 0.35, dur * 0.50, false);
          expect(countVisibleItemMeshes(roots, item)).toBe(1);
          // Lens overlay (even with the C07 fog loop running) waits until the goggles reach the eyes
          if (side === 'player' && item === 1) expect(fxUniforms.uGoggles.value).toBe(0);
          // Worn goggles are drawn by the lens overlay, not a mesh
          const worn = side === 'player' && item === 1 ? 0 : 1;

          props.syncItems([0, 0, 0, 0], [0, 0, 0, 0]);
          animator.update(dur * 0.30, dur * 0.80, false);
          expect(countVisibleItemMeshes(roots, item)).toBe(worn);
          if (side === 'player' && item === 1) expect(fxUniforms.uGoggles.value).toBe(1);

          animator.update(dur * 0.15, dur * 0.95, false);
          expect(countVisibleItemMeshes(roots, item)).toBe(worn);

          // Finish clip -> consumed, zero copies remain
          stopExtraLoop?.();
          animator.update(dur * 0.2, dur * 1.15, false);
          expect(countVisibleItemMeshes(roots, item)).toBe(0);
        }
      }

      animator.dispose();
      hands.dispose();
      santa.dispose();
      props.dispose();
      env.dispose();
      mats.dispose();
    } finally {
      restoreDoc();
    }
  });

  it('aims the hair dryer + heat haze at the cannon hopper and music notes at the opponent (dot > 0.8)', () => {
    const restoreDoc = installFakeDoc();
    try {
      const mats = new MaterialLibrary();
      const env = buildEnvironment(mats);
      const props = buildProps(mats, env.slotPositions);
      const santa = buildSanta(mats);
      const hands = buildPlayerHands(mats);
      const cam = new THREE.PerspectiveCamera(52, 16 / 9, 0.08, 95);
      cam.position.copy(TABLE_LAYOUT.camPos);
      cam.lookAt(TABLE_LAYOUT.camLookTarget);
      cam.updateMatrixWorld(true);
      const fxUniforms: Record<string, THREE.IUniform<unknown>> = {
        uGoggles: { value: 0 },
        uGogglesWipe: { value: 0 },
        uSnowSplat: { value: 0 },
        uSleep: { value: 0 },
        uHitFlash: { value: 0 },
        uWhiteout: { value: 0 },
      };
      const animator = new SceneAnimator(santa, hands, props, cam, fxUniforms);
      const activeItem = props.group.getObjectByName('ChoreographyActiveItem')!;
      const hopper = new THREE.Vector3();
      const dir = new THREE.Vector3();
      const want = new THREE.Vector3();

      for (const side of ['player', 'santa'] as const) {
        // Hair dryer: item +Z (nozzle) and haze +Y both point at the hopper mid-blow
        const dur = getItemUseDuration(4);
        void animator.play(side === 'player' ? 'C_playerUseItem' : 'A03_santaUseItem', { side, item: 4, slot: 3 });
        animator.update(0.001, 0.001, true);
        animator.update(dur * 0.6, dur * 0.6, true);
        props.group.updateMatrixWorld(true);
        props.cannon.hopperAnchor.getWorldPosition(hopper);
        activeItem.getWorldDirection(dir);
        want.subVectors(hopper, activeItem.getWorldPosition(new THREE.Vector3())).normalize();
        expect(dir.dot(want)).toBeGreaterThan(0.8);
        expect(props.heatHazeMesh.visible).toBe(true);
        dir.set(0, 1, 0).applyQuaternion(props.heatHazeMesh.quaternion);
        want.subVectors(hopper, props.heatHazeMesh.position).normalize();
        expect(dir.dot(want)).toBeGreaterThan(0.8);
        animator.update(dur, dur * 2, true);

        // Music box: notes travel from the box toward the opponent (Santa's face / the player's camera)
        const mdur = getItemUseDuration(5);
        void animator.play(side === 'player' ? 'C_playerUseItem' : 'A03_santaUseItem', { side, item: 5, slot: 0 });
        animator.update(0.001, 0.001, true);
        animator.update(mdur * 0.6, mdur * 0.6, true);
        const note = props.musicNotesGroup.children[0];
        expect(note.visible).toBe(true);
        const p1 = note.position.clone();
        animator.update(mdur * 0.15, mdur * 0.75, true);
        const p2 = note.position.clone();
        const opponent =
          side === 'player' ? santa.head.getWorldPosition(new THREE.Vector3()) : cam.position.clone();
        dir.subVectors(p2, p1).normalize();
        want.subVectors(opponent, p1).normalize();
        expect(dir.dot(want)).toBeGreaterThan(0.8);
        animator.update(mdur, mdur * 2, true);
      }

      animator.dispose();
      hands.dispose();
      santa.dispose();
      props.dispose();
      env.dispose();
      mats.dispose();
    } finally {
      restoreDoc();
    }
  });
});

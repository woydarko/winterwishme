import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createScene } from './index';
import { computeLookOffsets, MAX_LOOK_PITCH_RAD, MAX_LOOK_YAW_RAD } from './interaction';
import { MaterialLibrary, mergeColoredParts } from './materials';
import { buildEnvironment } from './environment';
import { buildProps } from './props';
import { buildPlayerHands, buildSanta } from './characters';
import { Spring } from './spring';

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
    expect(typeof api.setReducedMotion).toBe('function');
    expect(typeof api.dispose).toBe('function');
    api.dispose();
  });

  it('stays strictly within triangle (<=150k) and draw-call (<=60) budgets', () => {
    const noop = () => {};
    const fakeGrad = { addColorStop: noop };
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
      fill: noop,
      stroke: noop,
      fillText: noop,
      strokeText: noop,
      save: noop,
      restore: noop,
      translate: noop,
      createRadialGradient: () => fakeGrad,
    };
    const origDoc = globalThis.document;
    (globalThis as unknown as { document: unknown }).document = {
      createElement: () => ({ width: 512, height: 320, getContext: () => fakeCtx }),
    };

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
      expect(drawCalls).toBeLessThanOrEqual(60);
      expect(triangles).toBeLessThanOrEqual(150_000);

      hands.dispose();
      santa.dispose();
      props.dispose();
      env.dispose();
      mats.dispose();
    } finally {
      (globalThis as unknown as { document: unknown }).document = origDoc;
    }
  });
});

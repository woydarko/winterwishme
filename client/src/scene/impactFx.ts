import * as THREE from 'three';
import type { MaterialLibrary } from './materials';
import { TABLE_LAYOUT } from './assetCatalog';

/**
 * Snowball impact VFX (B04_flight end, cue 'impact.rock' / 'impact.snow').
 * Budget: 5 draw calls total (chunks, clumps, powder points, flash ring, rock core), all pooled.
 * - rock: white shell shatters into faceted chunks + powder puff, grey faceted rock core thunks off and falls,
 *   small grey debris, quick flash with a star.
 * - snow: soft powder burst with sparkly flakes, a few soft clumps that fall and fade, faint soft ring.
 */
export interface ImpactFx {
  /** `away` = unit direction the rock core bounces toward; `scale` shrinks everything for close-to-camera hits. */
  rock(at: THREE.Vector3, away: THREE.Vector3, scale?: number): void;
  snow(at: THREE.Vector3, away: THREE.Vector3, scale?: number): void;
  /** Small powder puff (Santa's beard after a snow hit). */
  puff(at: THREE.Vector3, count: number, scale?: number): void;
  update(dt: number): void;
  dispose(): void;
}

const CHUNK_MAX = 40;
const CLUMP_MAX = 16;
const POWDER_MAX = 160;
const ROCK_FLOOR_Y = TABLE_LAYOUT.tableTopY + 0.06;

interface Body {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  spin: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  gravity: number;
  drag: number;
}

const newBody = (): Body => ({
  pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), spin: new THREE.Vector3(),
  life: 0, maxLife: 1, size: 0, gravity: 0, drag: 0,
});

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Random unit vector biased toward `dir` (bias 0 = uniform sphere, 1 = exactly dir). */
function spray(out: THREE.Vector3, dir: THREE.Vector3, bias: number): THREE.Vector3 {
  out.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1));
  if (out.lengthSq() < 1e-4) out.set(0, 1, 0);
  return out.normalize().lerp(dir, bias).normalize();
}

const POWDER_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aSpark;
  uniform float uPx;
  varying float vAlpha;
  varying float vSpark;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPx / max(0.05, -mv.z);
    vAlpha = aAlpha;
    vSpark = aSpark;
  }
`;
const POWDER_FRAG = /* glsl */ `
  varying float vAlpha;
  varying float vSpark;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c);
    float soft = smoothstep(0.5, 0.0, r);
    float star = max(
      smoothstep(0.07, 0.0, abs(c.x)) * smoothstep(0.5, 0.0, abs(c.y)),
      smoothstep(0.07, 0.0, abs(c.y)) * smoothstep(0.5, 0.0, abs(c.x))
    );
    float a = mix(soft * 0.95, max(star, smoothstep(0.16, 0.0, r)), vSpark) * vAlpha;
    if (a < 0.01) discard;
    vec3 col = mix(vec3(0.90, 0.94, 1.0), vec3(1.0, 1.0, 0.94), vSpark);
    gl_FragColor = vec4(col, a);
  }
`;
const RING_VERT = /* glsl */ `
  uniform float uSize;
  varying vec2 vP;
  void main() {
    vP = position.xy * 2.0;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mv.xy += position.xy * uSize; // camera-facing billboard
    gl_Position = projectionMatrix * mv;
  }
`;
const RING_FRAG = /* glsl */ `
  uniform float uAge;
  uniform float uStar;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vP;
  void main() {
    float r = length(vP);
    float grow = 1.0 - pow(1.0 - uAge, 3.0);
    float ring = smoothstep(mix(0.14, 0.03, uAge), 0.0, abs(r - mix(0.15, 0.95, grow)));
    float ang = atan(vP.y, vP.x);
    float rays = (pow(abs(cos(ang * 2.0)), 24.0) + 0.6 * pow(abs(sin(ang * 2.0)), 40.0))
      * smoothstep(mix(0.5, 1.0, grow), 0.0, r) * (1.0 - smoothstep(0.0, 0.6, uAge));
    float flash = smoothstep(0.5, 0.0, r) * (1.0 - smoothstep(0.0, 0.3, uAge));
    float a = (ring * (1.0 - uAge) + rays * uStar + flash) * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

export function createImpactFx(parent: THREE.Object3D, mats: MaterialLibrary): ImpactFx {
  const dummy = new THREE.Object3D();
  const tmp = new THREE.Vector3();
  const tmpColor = new THREE.Color();

  // Faceted shell chunks + grey debris (instance color)
  const chunkGeo = new THREE.IcosahedronGeometry(1, 0);
  const chunkMat = mats.createUniqueToon({ color: 0xffffff });
  const chunks = new THREE.InstancedMesh(chunkGeo, chunkMat, CHUNK_MAX);
  // Soft snow clumps
  const clumpGeo = new THREE.IcosahedronGeometry(1, 1);
  const clumps = new THREE.InstancedMesh(clumpGeo, mats.snowMat, CLUMP_MAX);
  for (const m of [chunks, clumps]) {
    m.frustumCulled = false;
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    for (let i = 0; i < m.count; i++) m.setMatrixAt(i, dummy.matrix);
    parent.add(m);
  }
  for (let i = 0; i < CHUNK_MAX; i++) chunks.setColorAt(i, tmpColor.setHex(0xffffff));
  const chunkBodies = Array.from({ length: CHUNK_MAX }, newBody);
  const clumpBodies = Array.from({ length: CLUMP_MAX }, newBody);
  let chunkCursor = 0;
  let clumpCursor = 0;

  // Powder + sparkle flakes (one Points draw call)
  const pPos = new Float32Array(POWDER_MAX * 3);
  const pSize = new Float32Array(POWDER_MAX);
  const pAlpha = new Float32Array(POWDER_MAX);
  const pSpark = new Float32Array(POWDER_MAX);
  const powderGeo = new THREE.BufferGeometry();
  powderGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  powderGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
  powderGeo.setAttribute('aAlpha', new THREE.BufferAttribute(pAlpha, 1));
  powderGeo.setAttribute('aSpark', new THREE.BufferAttribute(pSpark, 1));
  const powderMat = new THREE.ShaderMaterial({
    uniforms: { uPx: { value: 600 } },
    vertexShader: POWDER_VERT,
    fragmentShader: POWDER_FRAG,
    transparent: true,
    depthWrite: false,
  });
  const powder = new THREE.Points(powderGeo, powderMat);
  powder.frustumCulled = false;
  powder.renderOrder = 3;
  const pxSize = new THREE.Vector2();
  powder.onBeforeRender = (renderer, _s, cam) => {
    renderer.getDrawingBufferSize(pxSize);
    // world size -> pixels at depth 1: viewport height * proj[1][1] / 2
    powderMat.uniforms.uPx.value = pxSize.y * (cam as THREE.PerspectiveCamera).projectionMatrix.elements[5] * 0.5;
  };
  parent.add(powder);
  const powderBodies = Array.from({ length: POWDER_MAX }, newBody);
  const powderGrow = new Float32Array(POWDER_MAX);
  let powderCursor = 0;

  // Flash / star ring (billboard)
  const ringMat = new THREE.ShaderMaterial({
    uniforms: {
      uAge: { value: 1 }, uStar: { value: 1 }, uOpacity: { value: 1 }, uSize: { value: 0.5 },
      uColor: { value: new THREE.Color(0xfff2c0) },
    },
    vertexShader: RING_VERT,
    fragmentShader: RING_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const ringGeo = new THREE.PlaneGeometry(1, 1);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.visible = false;
  ring.frustumCulled = false;
  ring.renderOrder = 4;
  parent.add(ring);
  let ringAge = 1;
  let ringDur = 0.3;

  // Rock core that thunks off the target and falls
  const coreGeo = new THREE.DodecahedronGeometry(0.072, 0);
  const core = new THREE.Mesh(coreGeo, mats.getToon(0x636c7a));
  core.visible = false;
  core.castShadow = true;
  parent.add(core);
  const coreBody = newBody();
  let coreBounces = 0;
  let coreSize = 1;

  function spawnChunk(at: THREE.Vector3, dir: THREE.Vector3, color: number, speed: number, size: number, life: number, gravity: number) {
    const b = chunkBodies[chunkCursor % CHUNK_MAX];
    chunks.setColorAt(chunkCursor % CHUNK_MAX, tmpColor.setHex(color));
    chunkCursor++;
    b.pos.copy(at);
    b.vel.copy(dir).multiplyScalar(speed);
    b.rot.set(rnd(0, 6), rnd(0, 6), rnd(0, 6));
    b.spin.set(rnd(-14, 14), rnd(-14, 14), rnd(-14, 14));
    b.life = b.maxLife = life;
    b.size = size;
    b.gravity = gravity;
    b.drag = 1.2;
  }

  function spawnClump(at: THREE.Vector3, dir: THREE.Vector3, speed: number, size: number, life: number) {
    const b = clumpBodies[clumpCursor++ % CLUMP_MAX];
    b.pos.copy(at);
    b.vel.copy(dir).multiplyScalar(speed);
    b.rot.set(rnd(0, 6), rnd(0, 6), rnd(0, 6));
    b.spin.set(rnd(-4, 4), rnd(-4, 4), rnd(-4, 4));
    b.life = b.maxLife = life;
    b.size = size;
    b.gravity = 4.2;
    b.drag = 1.8;
  }

  function spawnPowder(at: THREE.Vector3, dir: THREE.Vector3, speed: number, size: number, grow: number, life: number, spark: boolean) {
    const i = powderCursor++ % POWDER_MAX;
    const b = powderBodies[i];
    b.pos.copy(at);
    b.vel.copy(dir).multiplyScalar(speed);
    b.life = b.maxLife = life;
    b.size = size;
    b.gravity = spark ? 0.9 : -0.15; // powder drifts up a touch, flakes flutter down
    b.drag = spark ? 2.2 : 4.5;
    powderGrow[i] = grow;
    pSpark[i] = spark ? 1 : 0;
  }

  function flash(at: THREE.Vector3, size: number, star: number, color: number, opacity: number, dur: number) {
    ring.position.copy(at);
    ringMat.uniforms.uSize.value = size;
    ringMat.uniforms.uStar.value = star;
    ringMat.uniforms.uOpacity.value = opacity;
    (ringMat.uniforms.uColor.value as THREE.Color).setHex(color);
    ringAge = 0;
    ringDur = dur;
    ring.visible = true;
  }

  function stepBody(b: Body, dt: number) {
    b.vel.multiplyScalar(Math.exp(-b.drag * dt));
    b.vel.y -= b.gravity * dt;
    b.pos.addScaledVector(b.vel, dt);
    b.rot.x += b.spin.x * dt;
    b.rot.y += b.spin.y * dt;
    b.rot.z += b.spin.z * dt;
  }

  const api: ImpactFx = {
    rock(at, away, scale = 1) {
      // Snow shell shatters: white faceted chunks fly outward (mostly back toward the shooter + up)
      for (let k = 0; k < 14; k++) {
        spray(tmp, away, 0.25).y += 0.35;
        spawnChunk(at, tmp.normalize(), k % 4 === 0 ? 0xdfe9f7 : 0xf6faff, rnd(1.6, 3.0) * scale, rnd(0.016, 0.034) * scale, rnd(0.55, 0.85), 6.5);
      }
      // Small grey rock debris
      for (let k = 0; k < 8; k++) {
        spray(tmp, away, 0.4).y += 0.2;
        spawnChunk(at, tmp.normalize(), k % 2 ? 0x59616e : 0x7a8492, rnd(1.0, 2.0) * scale, rnd(0.008, 0.016) * scale, rnd(0.5, 0.75), 9);
      }
      for (let k = 0; k < 30; k++) {
        spawnPowder(at, spray(tmp, away, 0.2), rnd(0.8, 2.0) * scale, rnd(0.05, 0.1) * scale, rnd(1.8, 2.8), rnd(0.45, 0.8), false);
      }
      for (let k = 0; k < 8; k++) {
        spawnPowder(at, spray(tmp, away, 0.1), rnd(1.0, 2.2) * scale, rnd(0.03, 0.05) * scale, 1, rnd(0.5, 0.8), true);
      }
      flash(tmp.copy(away).multiplyScalar(0.05 * scale).add(at), 0.6 * scale, 1, 0xfff0b8, 1.2, 0.34);
      // Rock core: thunks back off the target, arcs up, drops and bounces on the table
      coreBody.pos.copy(at);
      coreBody.vel.copy(away).multiplyScalar(1.15).add(tmp.set(rnd(-0.35, 0.35), 1.7, 0));
      coreBody.rot.set(0, 0, 0);
      coreBody.spin.set(rnd(-9, -6), rnd(-3, 3), rnd(-4, 4));
      coreBody.life = coreBody.maxLife = 1.6;
      coreBody.gravity = 7.5;
      coreBody.drag = 0.2;
      coreBounces = 0;
      coreSize = THREE.MathUtils.clamp(scale * 0.75, 0.6, 1.6);
      core.scale.setScalar(coreSize);
      core.visible = true;
    },
    snow(at, away, scale = 1) {
      for (let k = 0; k < 64; k++) {
        spray(tmp, away, 0.15).y += 0.15;
        spawnPowder(at, tmp.normalize(), rnd(0.5, 2.2) * scale, rnd(0.06, 0.13) * scale, rnd(2.0, 3.2), rnd(0.55, 1.0), false);
      }
      for (let k = 0; k < 24; k++) {
        spray(tmp, away, 0.05).y += 0.3;
        spawnPowder(at, tmp.normalize(), rnd(0.8, 2.4) * scale, rnd(0.025, 0.045) * scale, 1, rnd(0.7, 1.2), true);
      }
      for (let k = 0; k < 6; k++) {
        spray(tmp, away, 0.35).y += 0.4;
        spawnClump(at, tmp.normalize(), rnd(1.0, 1.8) * scale, rnd(0.022, 0.04) * scale, rnd(0.8, 1.15));
      }
      flash(at, 0.5 * scale, 0, 0xcfe4ff, 0.45, 0.35);
    },
    puff(at, count, scale = 1) {
      for (let k = 0; k < count; k++) {
        spawnPowder(at, spray(tmp, UP, 0.3), rnd(0.2, 0.6) * scale, rnd(0.04, 0.08) * scale, rnd(1.6, 2.4), rnd(0.5, 0.8), k % 4 === 0);
      }
    },
    update(dt) {
      // Chunks / clumps: physics + shrink in the last 35% of life
      for (const [mesh, bodies] of [[chunks, chunkBodies], [clumps, clumpBodies]] as const) {
        let dirty = false;
        for (let i = 0; i < bodies.length; i++) {
          const b = bodies[i];
          if (b.life <= 0) continue;
          dirty = true;
          b.life -= dt;
          stepBody(b, dt);
          const k = Math.max(0, b.life / b.maxLife);
          dummy.position.copy(b.pos);
          dummy.rotation.copy(b.rot);
          dummy.scale.setScalar(b.life > 0 ? b.size * Math.min(1, k / 0.35) : 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        }
        if (dirty) {
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      }
      // Powder: drag-heavy expansion, grows and fades; flakes twinkle
      let anyPowder = false;
      for (let i = 0; i < POWDER_MAX; i++) {
        const b = powderBodies[i];
        if (b.life <= 0) {
          if (pAlpha[i] !== 0) { pAlpha[i] = 0; anyPowder = true; }
          continue;
        }
        anyPowder = true;
        b.life -= dt;
        stepBody(b, dt);
        const age = 1 - Math.max(0, b.life / b.maxLife);
        pPos[i * 3] = b.pos.x;
        pPos[i * 3 + 1] = b.pos.y;
        pPos[i * 3 + 2] = b.pos.z;
        pSize[i] = b.size * (1 + (powderGrow[i] - 1) * Math.sqrt(age));
        pAlpha[i] = pSpark[i] > 0
          ? (1 - age) * (0.55 + 0.45 * Math.sin(age * 40 + i))
          : Math.min(1, age * 12) * (1 - age);
      }
      if (anyPowder) {
        for (const name of ['position', 'aSize', 'aAlpha'] as const) powderGeo.getAttribute(name).needsUpdate = true;
        // aSpark changes only on spawn, but it is 1 float per point: cheaper to flag than to track
        powderGeo.getAttribute('aSpark').needsUpdate = true;
      }
      // Flash ring
      if (ring.visible) {
        ringAge += dt / ringDur;
        ringMat.uniforms.uAge.value = Math.min(1, ringAge);
        if (ringAge >= 1) ring.visible = false;
      }
      // Rock core: bounce on the table top (only over the table), else keep falling
      if (core.visible) {
        const b = coreBody;
        b.life -= dt;
        stepBody(b, dt);
        const overTable = Math.abs(b.pos.x) < 1.15 && b.pos.z > -1.2 && b.pos.z < 0.95;
        if (overTable && b.pos.y < ROCK_FLOOR_Y + 0.07 * (coreSize - 1) && b.vel.y < 0) {
          b.pos.y = ROCK_FLOOR_Y + 0.07 * (coreSize - 1);
          coreBounces++;
          b.vel.y = coreBounces < 3 ? -b.vel.y * 0.38 : 0;
          b.vel.x *= 0.55;
          b.vel.z *= 0.55;
          b.spin.multiplyScalar(0.5);
          if (coreBounces < 3) api.puff(b.pos, 4, 0.6);
        }
        core.position.copy(b.pos);
        core.rotation.copy(b.rot);
        core.scale.setScalar(coreSize * Math.min(1, Math.max(0, b.life) / 0.3));
        if (b.life <= 0 || b.pos.y < -0.5) core.visible = false;
      }
    },
    dispose() {
      for (const o of [chunks, clumps, powder, ring, core]) parent.remove(o);
      chunks.dispose();
      clumps.dispose();
      for (const g of [chunkGeo, clumpGeo, powderGeo, ringGeo, coreGeo]) g.dispose();
      for (const m of [chunkMat, powderMat, ringMat]) m.dispose();
    },
  };
  return api;
}

const UP = new THREE.Vector3(0, 1, 0);

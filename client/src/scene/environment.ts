import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MaterialLibrary, mergeColoredParts } from './materials';
import { createSkyDomeMaterial, createSnowParticlesMaterial } from './shaders';

export interface EnvironmentRig {
  group: THREE.Group;
  slotPositions: {
    player: THREE.Vector3[];
    santa: THREE.Vector3[];
  };
  skyMaterial: THREE.ShaderMaterial;
  snowMaterial: THREE.ShaderMaterial;
  stringLightsPoint: THREE.PointLight;
  update(elapsed: number, reducedMotion: boolean, pixelRatio: number): void;
  dispose(): void;
}

function deterministicRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function normalizeForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (g !== geo) geo.dispose();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
  }
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  return g;
}

export function buildEnvironment(mats: MaterialLibrary): EnvironmentRig {
  const group = new THREE.Group();
  group.name = 'Environment';
  const rand = deterministicRand(20261207);
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  // 1. Dusk Sky Dome
  const skyGeo = new THREE.SphereGeometry(65, 24, 16);
  const skyMaterial = createSkyDomeMaterial();
  const skyDome = new THREE.Mesh(skyGeo, skyMaterial);
  skyDome.frustumCulled = false;
  group.add(skyDome);
  geometries.push(skyGeo);
  materials.push(skyMaterial);

  // 2. Sculpted Snow Ground Plane (flat clearing r < 4.5m, snowbanks rising outward)
  const groundGeo = new THREE.CircleGeometry(36, 48);
  groundGeo.rotateX(-Math.PI / 2);
  // Add ring subdivisions by using PlaneGeometry sculpted radially for smooth snowbanks
  groundGeo.dispose();
  const planeGeo = new THREE.PlaneGeometry(72, 72, 36, 36);
  planeGeo.rotateX(-Math.PI / 2);
  const pos = planeGeo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    let y = 0;
    if (r > 4.4) {
      const bank = Math.min(1, (r - 4.4) / 14);
      const undulation = Math.sin(x * 0.35) * Math.cos(z * 0.32) * 0.45 + Math.sin(r * 0.45) * 0.25;
      y = bank * bank * 2.2 + bank * Math.max(0, undulation);
    }
    pos.setY(i, y);
  }
  planeGeo.computeVertexNormals();
  const groundMesh = new THREE.Mesh(planeGeo, mats.snowMat);
  groundMesh.receiveShadow = true;
  group.add(groundMesh);
  geometries.push(planeGeo);

  // 3. Instanced Pine Forest (48 pines in ring r in [7.2, 24])
  const pineCount = 48;
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.5, 6);
  trunkGeo.translate(0, 0.75, 0);
  const trunkMat = mats.getToon(0x4d301e);
  const trunksInst = new THREE.InstancedMesh(trunkGeo, trunkMat, pineCount);
  trunksInst.castShadow = true;
  trunksInst.receiveShadow = true;
  geometries.push(trunkGeo);

  const tier1 = new THREE.ConeGeometry(1.25, 2.0, 7);
  tier1.translate(0, 2.1, 0);
  const tier2 = new THREE.ConeGeometry(1.0, 1.8, 7);
  tier2.translate(0, 3.25, 0);
  const tier3 = new THREE.ConeGeometry(0.72, 1.5, 7);
  tier3.translate(0, 4.3, 0);
  const foliageGeo = mergeGeometries([
    normalizeForMerge(tier1),
    normalizeForMerge(tier2),
    normalizeForMerge(tier3),
  ], false)!;
  const foliageMat = mats.createUniqueToon({ color: 0xffffff });
  const foliageInst = new THREE.InstancedMesh(foliageGeo, foliageMat, pineCount);
  foliageInst.castShadow = true;
  foliageInst.receiveShadow = true;
  geometries.push(foliageGeo);

  const cap1 = new THREE.ConeGeometry(0.78, 0.72, 7);
  cap1.translate(0, 4.72, 0);
  const cap2 = new THREE.ConeGeometry(1.03, 0.45, 7);
  cap2.translate(0, 3.85, 0);
  const snowCapsGeo = mergeGeometries([normalizeForMerge(cap1), normalizeForMerge(cap2)], false)!;
  const snowCapsInst = new THREE.InstancedMesh(snowCapsGeo, mats.snowMat, pineCount);
  geometries.push(snowCapsGeo);

  const dummy = new THREE.Object3D();
  const pineColor = new THREE.Color();
  for (let i = 0; i < pineCount; i++) {
    const angle = (i / pineCount) * Math.PI * 2 + (rand() - 0.5) * 0.14;
    let radius = 7.4 + rand() * 15.5;
    // Keep background stage behind Santa clear for Christmas tree, sleigh & sign
    if (Math.sin(angle) < -0.45 && Math.abs(Math.cos(angle)) < 0.55) {
      radius = Math.max(radius, 11.2);
    }
    const px = Math.cos(angle) * radius;
    const pz = Math.sin(angle) * radius;
    const bank = Math.min(1, Math.max(0, (radius - 4.4) / 14));
    const py = bank * bank * 1.4;
    const s = 0.8 + rand() * 0.75;

    dummy.position.set(px, py - 0.08, pz);
    dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.04);
    dummy.scale.set(s, s * (0.9 + rand() * 0.35), s);
    dummy.updateMatrix();

    trunksInst.setMatrixAt(i, dummy.matrix);
    foliageInst.setMatrixAt(i, dummy.matrix);
    snowCapsInst.setMatrixAt(i, dummy.matrix);

    pineColor.setHSL(0.41 + (rand() - 0.5) * 0.04, 0.42 + rand() * 0.14, 0.19 + rand() * 0.08);
    foliageInst.setColorAt(i, pineColor);
  }
  trunksInst.instanceMatrix.needsUpdate = true;
  foliageInst.instanceMatrix.needsUpdate = true;
  snowCapsInst.instanceMatrix.needsUpdate = true;
  if (foliageInst.instanceColor) foliageInst.instanceColor.needsUpdate = true;
  group.add(trunksInst, foliageInst, snowCapsInst);

  // 4. Overhead Warm String Lights (3 catenary cables merged + 42 instanced glowing bulbs)
  const cablePaths = [
    [new THREE.Vector3(-5.8, 3.6, -2.5), new THREE.Vector3(0, 2.85, -1.9), new THREE.Vector3(5.8, 3.5, -2.4)],
    [new THREE.Vector3(-5.4, 3.5, -0.1), new THREE.Vector3(0, 2.75, 0.15), new THREE.Vector3(5.4, 3.5, -0.05)],
    [new THREE.Vector3(-5.2, 3.7, -4.8), new THREE.Vector3(0.4, 3.05, -4.3), new THREE.Vector3(5.6, 3.6, -4.6)],
  ];
  const cableGeos: THREE.BufferGeometry[] = [];
  const bulbPositions: THREE.Vector3[] = [];
  const bulbColors: THREE.Color[] = [];
  const warmPalette = [0xffcf70, 0xff9f45, 0xffe49e, 0xff705c];

  for (let cIdx = 0; cIdx < cablePaths.length; cIdx++) {
    const curve = new THREE.CatmullRomCurve3(cablePaths[cIdx]);
    const tube = new THREE.TubeGeometry(curve, 24, 0.014, 5, false);
    cableGeos.push(normalizeForMerge(tube));
    const bulbsOnCable = 14;
    for (let b = 0; b < bulbsOnCable; b++) {
      const t = (b + 0.5) / bulbsOnCable;
      const pt = curve.getPoint(t);
      pt.y -= 0.055;
      bulbPositions.push(pt);
      const col = new THREE.Color(warmPalette[(b + cIdx) % warmPalette.length]);
      // Multiply above bloom threshold (0.85) for warm cozy bokeh glow
      col.multiplyScalar(1.65);
      bulbColors.push(col);
    }
  }
  const mergedCables = mergeGeometries(cableGeos, false)!;
  for (const g of cableGeos) g.dispose();
  const cableMesh = new THREE.Mesh(mergedCables, mats.getToon(0x1f252d));
  group.add(cableMesh);
  geometries.push(mergedCables);

  const bulbGeo = new THREE.SphereGeometry(0.045, 8, 6);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  materials.push(bulbMat);
  const bulbsInst = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbPositions.length);
  for (let i = 0; i < bulbPositions.length; i++) {
    dummy.position.copy(bulbPositions[i]);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1.35, 1);
    dummy.updateMatrix();
    bulbsInst.setMatrixAt(i, dummy.matrix);
    bulbsInst.setColorAt(i, bulbColors[i]);
  }
  bulbsInst.instanceMatrix.needsUpdate = true;
  if (bulbsInst.instanceColor) bulbsInst.instanceColor.needsUpdate = true;
  group.add(bulbsInst);
  geometries.push(bulbGeo);

  // 5. Snowy Wooden Picnic Table + 8 Shallow Item Trays
  const tableParts: THREE.BufferGeometry[] = [];
  const addTableBox = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, rz = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx !== 0) g.rotateX(rx);
    if (rz !== 0) g.rotateZ(rz);
    g.translate(x, y, z);
    tableParts.push(normalizeForMerge(g));
  };

  // Tabletop planks (4 planks with subtle gaps)
  const plankDepth = 0.295;
  for (let p = 0; p < 4; p++) {
    const pz = -0.465 + p * 0.31;
    addTableBox(2.0, 0.06, plankDepth, 0, 0.75, pz);
  }
  // Crossbars & A-frame legs
  addTableBox(0.1, 0.08, 1.18, -0.76, 0.68, 0);
  addTableBox(0.1, 0.08, 1.18, 0.76, 0.68, 0);
  for (const sx of [-0.74, 0.74]) {
    addTableBox(0.08, 0.78, 0.1, sx, 0.36, -0.3, 0.35, 0);
    addTableBox(0.08, 0.78, 0.1, sx, 0.36, 0.3, -0.35, 0);
    // Bench support beams
    addTableBox(0.08, 0.08, 2.26, sx, 0.35, 0);
  }
  // Player & Santa benches (at z = +/-0.98, top at y = 0.44)
  addTableBox(1.94, 0.06, 0.32, 0, 0.41, 0.98);
  addTableBox(1.94, 0.06, 0.32, 0, 0.41, -0.98);

  const slotXs = [-0.60, -0.21, 0.21, 0.60];
  const playerSlotZ = 0.36;
  const santaSlotZ = -0.36;

  // Shallow wooden tray rims around each of the 8 slots (merged into table wood)
  const trayParts: Array<{ geo: THREE.BufferGeometry; color: THREE.ColorRepresentation }> = [];
  for (const sz of [playerSlotZ, santaSlotZ]) {
    for (const sx of slotXs) {
      // Tray recessed inner felt/dark wood base
      const base = new THREE.BoxGeometry(0.29, 0.012, 0.25);
      base.translate(sx, 0.784, sz);
      trayParts.push({ geo: base, color: 0x3b2618 });

      // 4 raised tray lips
      const front = new THREE.BoxGeometry(0.31, 0.022, 0.022);
      front.translate(sx, 0.791, sz + 0.125);
      const back = new THREE.BoxGeometry(0.31, 0.022, 0.022);
      back.translate(sx, 0.791, sz - 0.125);
      const left = new THREE.BoxGeometry(0.022, 0.022, 0.23);
      left.translate(sx - 0.145, 0.791, sz);
      const right = new THREE.BoxGeometry(0.022, 0.022, 0.23);
      right.translate(sx + 0.145, 0.791, sz);
      trayParts.push(
        { geo: front, color: 0x5c3b23 },
        { geo: back, color: 0x5c3b23 },
        { geo: left, color: 0x5c3b23 },
        { geo: right, color: 0x5c3b23 },
      );
    }
  }

  const tableWoodGeo = mergeGeometries(tableParts, false)!;
  for (const g of tableParts) g.dispose();
  const tableWoodMesh = new THREE.Mesh(tableWoodGeo, mats.woodTable);
  tableWoodMesh.castShadow = true;
  tableWoodMesh.receiveShadow = true;
  group.add(tableWoodMesh);
  geometries.push(tableWoodGeo);

  const traysGeo = mergeColoredParts(trayParts);
  const traysMesh = new THREE.Mesh(traysGeo, mats.vertexToon);
  traysMesh.receiveShadow = true;
  group.add(traysMesh);
  geometries.push(traysGeo);

  // Snow drifts on picnic table & bench edges (merged)
  const snowEdges: THREE.BufferGeometry[] = [];
  const addSnowCap = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(w, h, d, 3, 1, 2);
    const pAttr = g.getAttribute('position');
    for (let i = 0; i < pAttr.count; i++) {
      if (pAttr.getY(i) > 0) {
        pAttr.setY(i, pAttr.getY(i) + Math.sin(pAttr.getX(i) * 5 + x) * 0.008);
      }
    }
    g.computeVertexNormals();
    g.translate(x, y, z);
    snowEdges.push(normalizeForMerge(g));
  };
  addSnowCap(0.22, 0.032, 1.18, -0.92, 0.79, 0);
  addSnowCap(0.22, 0.032, 1.18, 0.92, 0.79, 0);
  addSnowCap(0.38, 0.026, 0.12, -0.58, 0.788, -0.56);
  addSnowCap(0.38, 0.026, 0.12, 0.58, 0.788, -0.56);
  addSnowCap(0.35, 0.026, 0.24, -0.82, 0.448, -0.98);
  addSnowCap(0.35, 0.026, 0.24, 0.82, 0.448, -0.98);
  addSnowCap(0.35, 0.026, 0.24, -0.82, 0.448, 0.98);
  addSnowCap(0.35, 0.026, 0.24, 0.82, 0.448, 0.98);

  const tableSnowGeo = mergeGeometries(snowEdges, false)!;
  for (const g of snowEdges) g.dispose();
  const tableSnowMesh = new THREE.Mesh(tableSnowGeo, mats.snowMat);
  tableSnowMesh.receiveShadow = true;
  group.add(tableSnowMesh);
  geometries.push(tableSnowGeo);

  // 6. Lighting (4 lights total: Hemisphere + Moonlight Directional + 2 Warm PointLights)
  const hemiLight = new THREE.HemisphereLight(0x6d8cc4, 0x3b4d6b, 0.78);
  group.add(hemiLight);

  const moonLight = new THREE.DirectionalLight(0xa8c8ff, 1.35);
  moonLight.position.set(-6, 11, -7);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(1024, 1024);
  moonLight.shadow.camera.near = 2;
  moonLight.shadow.camera.far = 26;
  moonLight.shadow.camera.left = -5;
  moonLight.shadow.camera.right = 5;
  moonLight.shadow.camera.top = 5;
  moonLight.shadow.camera.bottom = -5;
  moonLight.shadow.bias = -0.0004;
  moonLight.shadow.normalBias = 0.025;
  moonLight.shadow.radius = 2.5;
  group.add(moonLight);

  const stringLightsPoint = new THREE.PointLight(0xffb45c, 2.35, 11, 1.55);
  stringLightsPoint.position.set(0, 2.7, 0.1);
  group.add(stringLightsPoint);

  const backdropWarmPoint = new THREE.PointLight(0xff9944, 1.5, 9.5, 1.65);
  backdropWarmPoint.position.set(-2.1, 2.1, -3.6);
  group.add(backdropWarmPoint);

  // 7. Falling Snow Particles (900 GPU-animated particles in 1 draw call)
  const snowCount = 900;
  const snowPositions = new Float32Array(snowCount * 3);
  const snowSpeeds = new Float32Array(snowCount);
  const snowPhases = new Float32Array(snowCount);
  const snowSizes = new Float32Array(snowCount);

  for (let i = 0; i < snowCount; i++) {
    snowPositions[i * 3] = (rand() - 0.5) * 24;
    snowPositions[i * 3 + 1] = rand() * 11;
    snowPositions[i * 3 + 2] = (rand() - 0.5) * 24 - 2;
    snowSpeeds[i] = 0.8 + rand() * 1.1;
    snowPhases[i] = rand() * Math.PI * 2;
    snowSizes[i] = 0.45 + rand() * 0.65;
  }

  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  snowGeo.setAttribute('aSpeed', new THREE.BufferAttribute(snowSpeeds, 1));
  snowGeo.setAttribute('aPhase', new THREE.BufferAttribute(snowPhases, 1));
  snowGeo.setAttribute('aSize', new THREE.BufferAttribute(snowSizes, 1));
  const snowMaterial = createSnowParticlesMaterial();
  const snowPoints = new THREE.Points(snowGeo, snowMaterial);
  snowPoints.frustumCulled = false;
  group.add(snowPoints);
  geometries.push(snowGeo);
  materials.push(snowMaterial);

  return {
    group,
    slotPositions: {
      player: slotXs.map((x) => new THREE.Vector3(x, 0.79, playerSlotZ)),
      santa: slotXs.map((x) => new THREE.Vector3(x, 0.79, santaSlotZ)),
    },
    skyMaterial,
    snowMaterial,
    stringLightsPoint,
    update(elapsed: number, reducedMotion: boolean, pixelRatio: number) {
      const rm = reducedMotion ? 1 : 0;
      skyMaterial.uniforms.uTime.value = elapsed;
      skyMaterial.uniforms.uReducedMotion.value = rm;
      snowMaterial.uniforms.uTime.value = elapsed;
      snowMaterial.uniforms.uReducedMotion.value = rm;
      snowMaterial.uniforms.uPixelRatio.value = pixelRatio;

      // Subtle warm flicker on overhead string lights (disabled in reduced motion)
      stringLightsPoint.intensity = reducedMotion
        ? 2.35
        : 2.28 + Math.sin(elapsed * 3.1) * 0.08 + Math.sin(elapsed * 7.3) * 0.04;
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

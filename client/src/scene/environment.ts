import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MaterialLibrary, mergeColoredParts } from './materials';
import { createSkyDomeMaterial, createSnowParticlesMaterial, injectToonRimAndSparkle } from './shaders';
import { applyStylizedMaterials, TABLE_LAYOUT, type LoadedAssetCatalog } from './assetCatalog';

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

export function buildEnvironment(mats: MaterialLibrary, catalog?: LoadedAssetCatalog): EnvironmentRig {
  const group = new THREE.Group();
  group.name = 'Environment';
  const rand = deterministicRand(20261207);
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  // Inject moonlight Fresnel rim + subtle snow-sparkle glint onto snowMat
  injectToonRimAndSparkle(mats.snowMat, { rimColor: 0x99c4ff, rimStrength: 0.24, sparkle: 0.55 });
  mats.snowMat.needsUpdate = true;

  // 1. Dusk Sky Dome
  const skyGeo = new THREE.SphereGeometry(65, 24, 16);
  const skyMaterial = createSkyDomeMaterial();
  const skyDome = new THREE.Mesh(skyGeo, skyMaterial);
  skyDome.frustumCulled = false;
  group.add(skyDome);
  geometries.push(skyGeo);
  materials.push(skyMaterial);

  // 2. Sculpted Snow Ground Plane (flat clearing r < 5.2m, snowbanks rising outward)
  const planeGeo = new THREE.PlaneGeometry(76, 76, 40, 40);
  planeGeo.rotateX(-Math.PI / 2);
  const pos = planeGeo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    let y = 0;
    if (r > 5.2) {
      const bank = Math.min(1, (r - 5.2) / 14);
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

  // 3. Instanced Pine Forest (48 pines in ring r in [8.2, 25])
  // Prefer CC0 Kenney tree-snow-a geometry when available, with sculpted lathe fallback for Node unit tests
  const pineCount = 48;
  const dummy = new THREE.Object3D();
  const pineColor = new THREE.Color();

  const cc0Pine = catalog?.cc0.treeSnowA?.scene;
  if (cc0Pine) {
    // Build InstancedMesh per sub-mesh of tree-snow-a so the entire forest renders in 2-3 draw calls!
    const subMeshes: THREE.Mesh[] = [];
    cc0Pine.updateMatrixWorld(true);
    cc0Pine.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) subMeshes.push(c as THREE.Mesh);
    });
    const instLists: THREE.InstancedMesh[] = subMeshes.map((sm) => {
      const m = new THREE.MeshToonMaterial({
        color: (sm.material as THREE.MeshStandardMaterial)?.color?.clone() ?? new THREE.Color(0x28663e),
        gradientMap: mats.gradientMap,
      });
      materials.push(m);
      const inst = new THREE.InstancedMesh(sm.geometry, m, pineCount);
      inst.castShadow = false;
      inst.receiveShadow = true;
      group.add(inst);
      return inst;
    });

    const baseBox = new THREE.Box3().setFromObject(cc0Pine);
    const baseH = Math.max(0.1, baseBox.max.y - baseBox.min.y);
    const normScale = 3.8 / baseH;

    for (let i = 0; i < pineCount; i++) {
      const angle = (i / pineCount) * Math.PI * 2 + (rand() - 0.5) * 0.14;
      let radius = 8.4 + rand() * 15.5;
      if (Math.sin(angle) < -0.42 && Math.abs(Math.cos(angle)) < 0.58) {
        radius = Math.max(radius, 12.6);
      }
      const px = Math.cos(angle) * radius;
      const pz = Math.sin(angle) * radius;
      const bank = Math.min(1, Math.max(0, (radius - 5.2) / 14));
      const py = bank * bank * 1.4;
      const s = (0.85 + rand() * 0.75) * normScale;

      dummy.position.set(px, py - 0.08, pz);
      dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.04);
      dummy.scale.set(s, s * (0.9 + rand() * 0.3), s);
      dummy.updateMatrix();
      for (const inst of instLists) {
        inst.setMatrixAt(i, dummy.matrix);
      }
    }
    for (const inst of instLists) inst.instanceMatrix.needsUpdate = true;
  } else {
    // Sculpted LatheGeometry pine fallback (used in Node unit tests without HTTP)
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.5, 8);
    trunkGeo.translate(0, 0.75, 0);
    const trunkMat = mats.getToon(0x4d301e);
    const trunksInst = new THREE.InstancedMesh(trunkGeo, trunkMat, pineCount);
    trunksInst.castShadow = false;
    trunksInst.receiveShadow = true;
    geometries.push(trunkGeo);

    const boughPts = [
      new THREE.Vector2(0.0, 1.25),
      new THREE.Vector2(1.28, 1.38),
      new THREE.Vector2(0.68, 2.38),
      new THREE.Vector2(1.02, 2.45),
      new THREE.Vector2(0.45, 3.45),
      new THREE.Vector2(0.75, 3.50),
      new THREE.Vector2(0.0, 4.95),
    ];
    const foliageGeo = new THREE.LatheGeometry(boughPts, 10);
    const foliageMat = mats.createUniqueToon({ color: 0xffffff });
    const foliageInst = new THREE.InstancedMesh(foliageGeo, foliageMat, pineCount);
    foliageInst.castShadow = false;
    foliageInst.receiveShadow = true;
    geometries.push(foliageGeo);

    for (let i = 0; i < pineCount; i++) {
      const angle = (i / pineCount) * Math.PI * 2 + (rand() - 0.5) * 0.14;
      let radius = 8.4 + rand() * 15.5;
      if (Math.sin(angle) < -0.42 && Math.abs(Math.cos(angle)) < 0.58) {
        radius = Math.max(radius, 12.6);
      }
      const px = Math.cos(angle) * radius;
      const pz = Math.sin(angle) * radius;
      const bank = Math.min(1, Math.max(0, (radius - 5.2) / 14));
      const py = bank * bank * 1.4;
      const s = 0.8 + rand() * 0.75;

      dummy.position.set(px, py - 0.08, pz);
      dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.04);
      dummy.scale.set(s, s * (0.9 + rand() * 0.35), s);
      dummy.updateMatrix();
      trunksInst.setMatrixAt(i, dummy.matrix);
      foliageInst.setMatrixAt(i, dummy.matrix);

      pineColor.setHSL(0.41 + (rand() - 0.5) * 0.04, 0.42 + rand() * 0.14, 0.19 + rand() * 0.08);
      foliageInst.setColorAt(i, pineColor);
    }
    trunksInst.instanceMatrix.needsUpdate = true;
    foliageInst.instanceMatrix.needsUpdate = true;
    if (foliageInst.instanceColor) foliageInst.instanceColor.needsUpdate = true;
    group.add(trunksInst, foliageInst);
  }

  // 4. Overhead Warm String Lights (3 catenary cables merged + 42 instanced glowing bulbs)
  const cablePaths = [
    [new THREE.Vector3(-6.2, 3.8, -3.2), new THREE.Vector3(0, 3.05, -2.5), new THREE.Vector3(6.2, 3.7, -3.1)],
    [new THREE.Vector3(-5.8, 3.7, 0.0), new THREE.Vector3(0, 2.95, 0.25), new THREE.Vector3(5.8, 3.7, 0.05)],
    [new THREE.Vector3(-5.6, 3.9, -5.6), new THREE.Vector3(0.4, 3.25, -5.0), new THREE.Vector3(6.0, 3.8, -5.4)],
  ];
  const cableGeos: THREE.BufferGeometry[] = [];
  const bulbPositions: THREE.Vector3[] = [];
  const bulbColors: THREE.Color[] = [];
  const warmPalette = [0xffcf70, 0xff9f45, 0xffe49e, 0xff705c];

  for (let cIdx = 0; cIdx < cablePaths.length; cIdx++) {
    const curve = new THREE.CatmullRomCurve3(cablePaths[cIdx]);
    const tube = new THREE.TubeGeometry(curve, 24, 0.015, 5, false);
    cableGeos.push(normalizeForMerge(tube));
    const bulbsOnCable = 14;
    for (let b = 0; b < bulbsOnCable; b++) {
      const t = (b + 0.5) / bulbsOnCable;
      const pt = curve.getPoint(t);
      pt.y -= 0.055;
      bulbPositions.push(pt);
      const col = new THREE.Color(warmPalette[(b + cIdx) % warmPalette.length]);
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

  // 5. 2x Wider Snowy Wooden Picnic Table + 8 Trays (from Blender table.glb, with fallback)
  if (catalog?.table) {
    const tableObj = catalog.table.scene;
    applyStylizedMaterials(tableObj, mats, { castShadow: true, receiveShadow: true, rimStrength: 0.16 });
    tableObj.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.isMesh && (m.name.includes('Bolt') || m.name.includes('Felt'))) {
        m.castShadow = false;
      }
    });
    group.add(tableObj);
  } else {
    const tableParts: THREE.BufferGeometry[] = [];
    const addBox = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.translate(x, y, z);
      tableParts.push(normalizeForMerge(g));
    };
    for (let p = 0; p < 7; p++) addBox(2.24, 0.06, 0.30, 0, 0.75, -0.975 + p * 0.325);
    addBox(2.08, 0.06, 0.33, 0, 0.41, 1.55);
    addBox(2.08, 0.06, 0.33, 0, 0.41, -1.55);
    const tableWoodGeo = mergeGeometries(tableParts, false)!;
    for (const g of tableParts) g.dispose();
    const tableWoodMesh = new THREE.Mesh(tableWoodGeo, mats.woodTable);
    tableWoodMesh.castShadow = true;
    tableWoodMesh.receiveShadow = true;
    group.add(tableWoodMesh);
    geometries.push(tableWoodGeo);
  }

  // 6. Warm Key / Cool Fill Lighting
  const hemiLight = new THREE.HemisphereLight(0x6d8cc4, 0x3b4d6b, 0.82);
  group.add(hemiLight);

  const moonLight = new THREE.DirectionalLight(0xa8c8ff, 1.35);
  moonLight.position.set(-6, 11, -7);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(1024, 1024);
  moonLight.shadow.camera.near = 2;
  moonLight.shadow.camera.far = 26;
  moonLight.shadow.camera.left = -5.0;
  moonLight.shadow.camera.right = 5.0;
  moonLight.shadow.camera.top = 5.0;
  moonLight.shadow.camera.bottom = -5.0;
  moonLight.shadow.bias = -0.00025;
  moonLight.shadow.normalBias = 0.018;
  moonLight.shadow.radius = 2.0;
  group.add(moonLight);

  const stringLightsPoint = new THREE.PointLight(0xffb45c, 2.5, 13, 1.45);
  stringLightsPoint.position.set(0, 2.85, 0.25);
  group.add(stringLightsPoint);

  const backdropWarmPoint = new THREE.PointLight(0xff9944, 1.65, 11.0, 1.55);
  backdropWarmPoint.position.set(-2.4, 2.2, -4.4);
  group.add(backdropWarmPoint);

  // 7. Falling Snow Particles (900 GPU-animated particles in 1 draw call)
  const snowCount = 900;
  const snowPositions = new Float32Array(snowCount * 3);
  const snowSpeeds = new Float32Array(snowCount);
  const snowPhases = new Float32Array(snowCount);
  const snowSizes = new Float32Array(snowCount);

  for (let i = 0; i < snowCount; i++) {
    snowPositions[i * 3] = (rand() - 0.5) * 26;
    snowPositions[i * 3 + 1] = rand() * 11;
    snowPositions[i * 3 + 2] = (rand() - 0.5) * 26 - 2;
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
      player: TABLE_LAYOUT.playerSlotXs.map((x) => new THREE.Vector3(x, TABLE_LAYOUT.trayTopY, TABLE_LAYOUT.playerSlotZ)),
      santa: TABLE_LAYOUT.santaSlotXs.map((x) => new THREE.Vector3(x, TABLE_LAYOUT.trayTopY, TABLE_LAYOUT.santaSlotZ)),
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

      const rimShader = mats.snowMat.userData.rimShader as { uniforms?: { uTime?: { value: number } } } | undefined;
      if (rimShader?.uniforms?.uTime) {
        rimShader.uniforms.uTime.value = reducedMotion ? 0 : elapsed;
      }

      stringLightsPoint.intensity = reducedMotion
        ? 2.5
        : 2.42 + Math.sin(elapsed * 3.1) * 0.08 + Math.sin(elapsed * 7.3) * 0.04;
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

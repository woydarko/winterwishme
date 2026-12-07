import * as THREE from 'three';
import type { ItemId, Side } from '../game/types';
import { MaterialLibrary, mergeColoredParts, type ColoredPart } from './materials';

export interface CannonRig {
  root: THREE.Group;
  turret: THREE.Group;
  barrelGroup: THREE.Group;
  hopperMesh: THREE.Mesh;
  muzzleAnchor: THREE.Object3D;
  emberMesh: THREE.Mesh;
  emberMat: THREE.MeshBasicMaterial;
  sparksPoints: THREE.Points;
  setFuseIntensity(intensity: number, dt: number): void;
}

export interface ParticleBurst {
  mesh: THREE.InstancedMesh;
  spawn(origin: THREE.Vector3, count: number, color: THREE.ColorRepresentation, speed?: number, gravity?: number): void;
  update(dt: number): void;
}

export interface PropsRig {
  group: THREE.Group;
  cannon: CannonRig;
  projectileGroup: THREE.Group;
  projectileSnow: THREE.Mesh;
  projectileRock: THREE.Mesh;
  burst: ParticleBurst;
  reloadLineup: THREE.Group;
  setReloadBall(index: number, visible: boolean, pos: THREE.Vector3, scale: number, isRock: boolean): void;
  flushReloadInstances(): void;
  hideReloadLineup(): void;
  myselfPlaque: THREE.Mesh;
  chalkSlateMesh: THREE.Mesh;
  slotGroups: {
    player: THREE.Group[];
    santa: THREE.Group[];
  };
  slotHoverOffsets: {
    player: number[];
    santa: number[];
  };
  syncItems(playerItems: ItemId[], santaItems: ItemId[]): void;
  updateSlate(remaining: number, remainingRocks: number): void;
  setItemHighlight(side: Side | null, slot: number): void;
  update(dt: number, elapsed: number, reducedMotion: boolean): void;
  dispose(): void;
}

function createBoxPart(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: THREE.ColorRepresentation,
  rx = 0,
  ry = 0,
  rz = 0,
): ColoredPart {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (rx) geo.rotateX(rx);
  if (ry) geo.rotateY(ry);
  if (rz) geo.rotateZ(rz);
  geo.translate(x, y, z);
  return { geo, color };
}

function createCylPart(
  rt: number,
  rb: number,
  h: number,
  seg: number,
  x: number,
  y: number,
  z: number,
  color: THREE.ColorRepresentation,
  rx = 0,
  ry = 0,
  rz = 0,
): ColoredPart {
  const geo = new THREE.CylinderGeometry(rt, rb, h, seg);
  if (rx) geo.rotateX(rx);
  if (ry) geo.rotateY(ry);
  if (rz) geo.rotateZ(rz);
  geo.translate(x, y, z);
  return { geo, color };
}

/**
 * Builds one of the 6 stylized low-poly tabletop item models.
 * Returns a Group with 1-2 draw calls and clean centered bottom at y = 0.
 */
export function createItemMesh(
  itemId: ItemId,
  mats: MaterialLibrary,
  trackGeo: (g: THREE.BufferGeometry) => THREE.BufferGeometry,
  trackMat: <T extends THREE.Material>(m: T) => T,
): THREE.Group {
  const root = new THREE.Group();
  root.userData.itemId = itemId;
  if (itemId === 0) return root;

  const parts: ColoredPart[] = [];

  switch (itemId) {
    case 1: {
      // Rudolph Goggles: leather strap + brass frames + glowing red-nose dome lenses
      const strap = new THREE.TorusGeometry(0.072, 0.011, 6, 14);
      strap.rotateX(Math.PI / 2);
      strap.scale(1.1, 1, 0.85);
      strap.translate(0, 0.042, 0);
      parts.push({ geo: strap, color: 0x3b2416 });

      // Bridge & rims
      parts.push(createBoxPart(0.036, 0.014, 0.014, 0, 0.046, 0.064, 0xd4a442));
      for (const sx of [-0.038, 0.038]) {
        const rim = new THREE.TorusGeometry(0.028, 0.008, 6, 12);
        rim.translate(sx, 0.045, 0.066);
        parts.push({ geo: rim, color: 0xd4a442 });
      }

      // Glowing red-nose dome lenses (merged into 1 emissive mesh)
      const lensMat = trackMat(
        mats.createUniqueToon({
          color: 0xff2b2b,
          emissive: 0xff1e1e,
          emissiveIntensity: 0.75,
        }),
      );
      const lensParts: ColoredPart[] = [-0.038, 0.038].map((sx) => {
        const g = new THREE.SphereGeometry(0.025, 10, 8);
        g.scale(1, 1, 0.65);
        g.translate(sx, 0.045, 0.072);
        return { geo: g, color: 0xffffff };
      });
      const lensMesh = new THREE.Mesh(trackGeo(mergeColoredParts(lensParts)), lensMat);
      root.add(lensMesh);
      break;
    }

    case 2: {
      // Snow Compress: pinched ice-blue cloth bag tied with red string + frosty top
      const body = new THREE.SphereGeometry(0.068, 10, 8);
      body.scale(1.12, 0.72, 0.95);
      body.translate(0, 0.048, 0);
      parts.push({ geo: body, color: 0x6ec3f4 });

      // Pinched cloth ruffle at top + red tie ribbon
      parts.push(createCylPart(0.034, 0.016, 0.032, 8, 0, 0.104, 0, 0xd9f1ff));
      const tie = new THREE.TorusGeometry(0.02, 0.006, 6, 10);
      tie.rotateX(Math.PI / 2);
      tie.translate(0, 0.088, 0);
      parts.push({ geo: tie, color: 0xd93636 });

      // Tiny snowflake emblem on front
      parts.push(createBoxPart(0.042, 0.01, 0.01, 0, 0.052, 0.062, 0xffffff));
      parts.push(createBoxPart(0.01, 0.042, 0.01, 0, 0.052, 0.062, 0xffffff));
      break;
    }

    case 3: {
      // Magic Carrot: oversized chunky tapered orange carrot + leafy green crown + sparkles
      const carrot = new THREE.ConeGeometry(0.044, 0.19, 8);
      carrot.rotateX(Math.PI / 2 + 0.25);
      carrot.rotateZ(-0.2);
      carrot.translate(0, 0.046, 0.01);
      parts.push({ geo: carrot, color: 0xff7b1c });

      // Leafy green crown
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2;
        const leaf = new THREE.ConeGeometry(0.014, 0.056, 5);
        leaf.rotateX(-0.65);
        leaf.rotateY(ang);
        leaf.translate(Math.sin(ang) * 0.015, 0.085, -0.078 + Math.cos(ang) * 0.01);
        parts.push({ geo: leaf, color: 0x35a849 });
      }

      // 3 floating golden sparkle octahedrons merged into 1 draw call
      const sparkMat = trackMat(
        mats.createUniqueToon({
          color: 0xffe46b,
          emissive: 0xffc83d,
          emissiveIntensity: 0.9,
        }),
      );
      const sparkParts: ColoredPart[] = [0, 1, 2].map((i) => {
        const g = new THREE.OctahedronGeometry(0.015, 0);
        const a = (i / 3) * Math.PI * 2;
        g.translate(Math.cos(a) * 0.075, 0.095 + (i % 2) * 0.025, Math.sin(a) * 0.065);
        return { geo: g, color: 0xffffff };
      });
      const sparkMesh = new THREE.Mesh(trackGeo(mergeColoredParts(sparkParts)), sparkMat);
      sparkMesh.name = 'magicSparkles';
      root.add(sparkMesh);
      break;
    }

    case 4: {
      // Retro Hair Dryer with comically long winding cord leading nowhere
      // Barrel & nozzle
      parts.push(createCylPart(0.032, 0.036, 0.13, 10, 0, 0.085, 0.01, 0x37b6c4, Math.PI / 2 - 0.12));
      parts.push(createCylPart(0.024, 0.032, 0.04, 10, 0, 0.093, 0.09, 0xdbe5ef, Math.PI / 2 - 0.12));
      // Chrome rear cap
      parts.push(createCylPart(0.034, 0.03, 0.02, 10, 0, 0.076, -0.06, 0xbecad6, Math.PI / 2 - 0.12));
      // Angled handle
      parts.push(createCylPart(0.016, 0.019, 0.08, 8, 0, 0.042, -0.015, 0x267e8a, 0.25));

      // Long winding cord snaking off toward table edge
      const cordCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.012, -0.025),
        new THREE.Vector3(0.06, 0.01, -0.06),
        new THREE.Vector3(0.09, 0.01, 0.03),
        new THREE.Vector3(0.02, 0.01, 0.09),
        new THREE.Vector3(-0.08, 0.01, 0.07),
        new THREE.Vector3(-0.11, 0.01, -0.04),
      ]);
      const cordGeo = new THREE.TubeGeometry(cordCurve, 26, 0.007, 5, false);
      parts.push({ geo: cordGeo, color: 0x22262e });
      break;
    }

    case 5: {
      // Wind-up Lullaby Music Box with dancing reindeer on top
      parts.push(createBoxPart(0.12, 0.068, 0.095, 0, 0.034, 0, 0x7b3b24));
      parts.push(createBoxPart(0.128, 0.014, 0.103, 0, 0.072, 0, 0xd8a84e));
      // Wind-up key on right side
      parts.push(createCylPart(0.006, 0.006, 0.032, 6, 0.072, 0.036, 0, 0xe8c05b, 0, 0, Math.PI / 2));
      const keyLoop = new THREE.TorusGeometry(0.014, 0.004, 5, 10);
      keyLoop.translate(0.092, 0.036, 0);
      parts.push({ geo: keyLoop, color: 0xe8c05b });

      // Dancing miniature reindeer on spinning disc
      const dancer = new THREE.Group();
      dancer.name = 'musicReindeer';
      dancer.position.set(0, 0.08, 0);
      const deerGeo = trackGeo(
        mergeColoredParts([
          createCylPart(0.028, 0.028, 0.008, 10, 0, 0.004, 0, 0xf2d388),
          createBoxPart(0.022, 0.024, 0.036, 0, 0.028, 0, 0x9b5a34),
          createBoxPart(0.016, 0.022, 0.018, 0, 0.048, 0.014, 0x9b5a34),
          // Antlers + tiny red nose
          createBoxPart(0.034, 0.014, 0.006, 0, 0.065, 0.012, 0xe2c799),
          createBoxPart(0.008, 0.008, 0.008, 0, 0.048, 0.026, 0xe83b3b),
        ]),
      );
      const deerMesh = new THREE.Mesh(deerGeo, mats.vertexToon);
      dancer.add(deerMesh);
      root.add(dancer);
      break;
    }

    case 6: {
      // Giant Puffy Packing Mitten: knitted crimson mitten + cream cuff + chunky thumb
      const palm = new THREE.SphereGeometry(0.056, 10, 8);
      palm.scale(0.95, 0.55, 1.32);
      palm.translate(0, 0.038, 0.015);
      parts.push({ geo: palm, color: 0xc92b37 });

      const thumb = new THREE.SphereGeometry(0.026, 8, 6);
      thumb.scale(0.95, 0.68, 1.3);
      thumb.rotateY(-0.55);
      thumb.translate(0.048, 0.036, 0.01);
      parts.push({ geo: thumb, color: 0xc92b37 });

      // Fluffy cream ribbed cuff
      const cuff = new THREE.CylinderGeometry(0.046, 0.05, 0.046, 10);
      cuff.rotateX(Math.PI / 2);
      cuff.scale(1.05, 0.62, 1);
      cuff.translate(0, 0.034, -0.056);
      parts.push({ geo: cuff, color: 0xf4ead5 });
      break;
    }
  }

  if (parts.length > 0) {
    const mergedGeo = trackGeo(mergeColoredParts(parts));
    const mesh = new THREE.Mesh(mergedGeo, mats.vertexToon);
    mesh.receiveShadow = true;
    root.add(mesh);
  }

  return root;
}

export function buildProps(
  mats: MaterialLibrary,
  slotPositions: { player: THREE.Vector3[]; santa: THREE.Vector3[] },
): PropsRig {
  const group = new THREE.Group();
  group.name = 'Props';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // =========================================================================
  // 1. Snowball Cannon on Lazy-Susan Cake Stand (centered at (0, 0.78, -0.04))
  // =========================================================================
  const cannonRoot = new THREE.Group();
  cannonRoot.position.set(0, 0.78, -0.04);
  group.add(cannonRoot);

  // Pedestal base (fixed on table)
  const pedestalProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.17, 0.0),
    new THREE.Vector2(0.16, 0.025),
    new THREE.Vector2(0.06, 0.05),
    new THREE.Vector2(0.055, 0.11),
    new THREE.Vector2(0.13, 0.125),
    new THREE.Vector2(0.0, 0.125),
  ];
  const pedestalGeo = trackGeo(
    mergeColoredParts([
      { geo: new THREE.LatheGeometry(pedestalProfile, 16), color: 0xe6edf7 },
    ]),
  );
  const pedestalMesh = new THREE.Mesh(pedestalGeo, mats.vertexToon);
  pedestalMesh.castShadow = true;
  pedestalMesh.receiveShadow = true;
  cannonRoot.add(pedestalMesh);

  // Rotating turret (rotation.y = 0 -> +Z player; Math.PI -> -Z santa)
  const turret = new THREE.Group();
  turret.position.set(0, 0.125, 0);
  cannonRoot.add(turret);

  // Cake-stand rotating platter + carriage cheeks
  const platterGeo = trackGeo(
    mergeColoredParts([
      createCylPart(0.24, 0.23, 0.028, 20, 0, 0.014, 0, 0xf3f7fc),
      createCylPart(0.245, 0.245, 0.012, 20, 0, 0.026, 0, 0xd8a84e),
      // Wooden cannon carriage frame
      createBoxPart(0.24, 0.036, 0.28, 0, 0.046, 0, 0x5c361e),
      createBoxPart(0.035, 0.13, 0.19, -0.105, 0.115, -0.01, 0x6b3f23),
      createBoxPart(0.035, 0.13, 0.19, 0.105, 0.115, -0.01, 0x6b3f23),
      // Brass trunnion caps
      createCylPart(0.028, 0.028, 0.28, 10, 0, 0.165, 0.0, 0xd8a84e, 0, 0, Math.PI / 2),
    ]),
  );
  const platterMesh = new THREE.Mesh(platterGeo, mats.vertexToon);
  platterMesh.castShadow = true;
  platterMesh.receiveShadow = true;
  turret.add(platterMesh);

  // Recoiling barrel group (pivots around trunnion y = 0.17)
  const barrelGroup = new THREE.Group();
  barrelGroup.position.set(0, 0.17, 0);
  turret.add(barrelGroup);

  // Brass flared cannon barrel using LatheGeometry oriented along +Z
  const barrelProfile = [
    new THREE.Vector2(0.0, -0.22),
    new THREE.Vector2(0.115, -0.20),
    new THREE.Vector2(0.122, -0.10),
    new THREE.Vector2(0.105, 0.05),
    new THREE.Vector2(0.095, 0.22),
    new THREE.Vector2(0.125, 0.29),
    new THREE.Vector2(0.128, 0.32),
    new THREE.Vector2(0.088, 0.32),
    new THREE.Vector2(0.082, 0.18),
    new THREE.Vector2(0.0, 0.18),
  ];
  const barrelLathe = new THREE.LatheGeometry(barrelProfile, 16);
  barrelLathe.rotateX(Math.PI / 2);

  // Red satin ribbon + sculpted 2-loop bow around the barrel
  const ribbonBand = new THREE.TorusGeometry(0.108, 0.016, 6, 18);
  ribbonBand.translate(0, 0, 0.06);
  const bowLeft = new THREE.TorusGeometry(0.034, 0.011, 6, 10);
  bowLeft.scale(1.3, 0.85, 0.6);
  bowLeft.rotateZ(0.35);
  bowLeft.translate(-0.044, 0.125, 0.06);
  const bowRight = new THREE.TorusGeometry(0.034, 0.011, 6, 10);
  bowRight.scale(1.3, 0.85, 0.6);
  bowRight.rotateZ(-0.35);
  bowRight.translate(0.044, 0.125, 0.06);
  const bowKnot = new THREE.SphereGeometry(0.02, 8, 6);
  bowKnot.translate(0, 0.118, 0.062);

  // Rear cascabel knob + dark bore interior
  const cascabel = new THREE.SphereGeometry(0.042, 8, 6);
  cascabel.translate(0, 0, -0.255);
  const boreDisk = new THREE.CylinderGeometry(0.082, 0.082, 0.02, 12);
  boreDisk.rotateX(Math.PI / 2);
  boreDisk.translate(0, 0, 0.26);

  // Coiled rope fuse sticking out the rear
  const fuseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.08, -0.15),
    new THREE.Vector3(0.03, 0.15, -0.22),
    new THREE.Vector3(-0.02, 0.20, -0.28),
    new THREE.Vector3(0.02, 0.24, -0.33),
  ]);
  const fuseGeo = new THREE.TubeGeometry(fuseCurve, 14, 0.011, 6, false);

  const barrelGeo = trackGeo(
    mergeColoredParts([
      { geo: barrelLathe, color: 0xd99e38 },
      { geo: cascabel, color: 0xc28725 },
      { geo: ribbonBand, color: 0xd92832 },
      { geo: bowLeft, color: 0xe6353f },
      { geo: bowRight, color: 0xe6353f },
      { geo: bowKnot, color: 0xb81c26 },
      { geo: boreDisk, color: 0x1a1e28 },
      // Brass funnel hopper on top of cannon
      createCylPart(0.115, 0.048, 0.11, 12, 0, 0.145, -0.055, 0xe2ae48),
      createCylPart(0.122, 0.122, 0.018, 12, 0, 0.202, -0.055, 0xc78d28),
      createCylPart(0.092, 0.092, 0.012, 12, 0, 0.185, -0.055, 0x202530),
      { geo: fuseGeo, color: 0xcab694 },
    ]),
  );
  const barrelMesh = new THREE.Mesh(barrelGeo, mats.vertexToon);
  barrelMesh.castShadow = true;
  barrelMesh.receiveShadow = true;
  barrelGroup.add(barrelMesh);
  const hopperMesh = barrelMesh;

  const emberGeo = trackGeo(new THREE.SphereGeometry(0.02, 8, 6));
  const emberMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xff7722, toneMapped: false }),
  );
  const emberMesh = new THREE.Mesh(emberGeo, emberMat);
  emberMesh.position.set(0.02, 0.24, -0.33);
  emberMesh.visible = false;
  barrelGroup.add(emberMesh);

  // Fuse spark pool (Points)
  const sparkCount = 24;
  const sparkPos = new Float32Array(sparkCount * 3);
  const sparkVel = new Float32Array(sparkCount * 3);
  const sparkLife = new Float32Array(sparkCount);
  const sparkGeo = trackGeo(new THREE.BufferGeometry());
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkMat = trackMat(
    new THREE.PointsMaterial({
      color: 0xffc14d,
      size: 0.042,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    }),
  );
  const sparksPoints = new THREE.Points(sparkGeo, sparkMat);
  sparksPoints.visible = false;
  sparksPoints.frustumCulled = false;
  barrelGroup.add(sparksPoints);

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0, 0, 0.34);
  barrelGroup.add(muzzleAnchor);

  let fuseIntensity = 0;
  const cannon: CannonRig = {
    root: cannonRoot,
    turret,
    barrelGroup,
    hopperMesh,
    muzzleAnchor,
    emberMesh,
    emberMat,
    sparksPoints,
    setFuseIntensity(intensity: number, dt: number) {
      fuseIntensity = intensity;
      emberMesh.visible = intensity > 0.02;
      sparksPoints.visible = intensity > 0.02;
      if (intensity <= 0.02) return;

      const pulse = 0.8 + 0.35 * Math.sin(performance.now() * 0.022);
      emberMat.color.setRGB(1.9 * pulse * intensity, 0.75 * pulse * intensity, 0.18);
      emberMesh.scale.setScalar(0.8 + 0.45 * intensity * pulse);

      const posAttr = sparkGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < sparkCount; i++) {
        sparkLife[i] -= dt * 2.4;
        if (sparkLife[i] <= 0) {
          sparkLife[i] = 0.35 + Math.random() * 0.45;
          sparkPos[i * 3] = emberMesh.position.x + (Math.random() - 0.5) * 0.02;
          sparkPos[i * 3 + 1] = emberMesh.position.y;
          sparkPos[i * 3 + 2] = emberMesh.position.z + (Math.random() - 0.5) * 0.02;
          sparkVel[i * 3] = (Math.random() - 0.5) * 0.45;
          sparkVel[i * 3 + 1] = 0.4 + Math.random() * 0.6;
          sparkVel[i * 3 + 2] = -0.15 + (Math.random() - 0.5) * 0.35;
        } else {
          sparkPos[i * 3] += sparkVel[i * 3] * dt;
          sparkPos[i * 3 + 1] += sparkVel[i * 3 + 1] * dt;
          sparkPos[i * 3 + 2] += sparkVel[i * 3 + 2] * dt;
          sparkVel[i * 3 + 1] -= 1.2 * dt;
        }
      }
      posAttr.needsUpdate = true;
    },
  };

  // =========================================================================
  // 2. Snowball Projectile + Rock Reveal + Particle Burst Pool + Reload Lineup
  // =========================================================================
  const projectileGroup = new THREE.Group();
  projectileGroup.visible = false;
  group.add(projectileGroup);

  const snowProjGeo = trackGeo(new THREE.IcosahedronGeometry(0.085, 1));
  const projectileSnow = new THREE.Mesh(snowProjGeo, mats.snowMat);
  projectileSnow.castShadow = true;
  projectileGroup.add(projectileSnow);

  const rockProjGeo = trackGeo(new THREE.DodecahedronGeometry(0.072, 0));
  const projectileRock = new THREE.Mesh(rockProjGeo, mats.getToon(0x636c7a));
  projectileRock.castShadow = true;
  projectileRock.visible = false;
  projectileGroup.add(projectileRock);

  // Pooled burst particles (InstancedMesh of 28 low-poly chunks)
  const burstMax = 28;
  const burstGeo = trackGeo(new THREE.DodecahedronGeometry(0.032, 0));
  const burstMat = trackMat(mats.createUniqueToon({ color: 0xffffff }));
  const burstMesh = new THREE.InstancedMesh(burstGeo, burstMat, burstMax);
  burstMesh.frustumCulled = false;
  group.add(burstMesh);

  const bPos = Array.from({ length: burstMax }, () => new THREE.Vector3());
  const bVel = Array.from({ length: burstMax }, () => new THREE.Vector3());
  const bRot = Array.from({ length: burstMax }, () => new THREE.Euler());
  const bLife = new Float32Array(burstMax);
  const bMaxLife = new Float32Array(burstMax);
  const bGravity = new Float32Array(burstMax);
  const bDummy = new THREE.Object3D();
  let burstCursor = 0;

  // Hide all instances initially
  for (let i = 0; i < burstMax; i++) {
    bDummy.scale.setScalar(0);
    bDummy.updateMatrix();
    burstMesh.setMatrixAt(i, bDummy.matrix);
    burstMesh.setColorAt(i, new THREE.Color(0xffffff));
  }
  burstMesh.instanceMatrix.needsUpdate = true;
  if (burstMesh.instanceColor) burstMesh.instanceColor.needsUpdate = true;

  const burst: ParticleBurst = {
    mesh: burstMesh,
    spawn(origin, count, color, speed = 2.4, gravity = 5.5) {
      const col = new THREE.Color(color);
      for (let k = 0; k < count; k++) {
        const idx = burstCursor % burstMax;
        burstCursor++;
        bPos[idx].copy(origin);
        const theta = Math.random() * Math.PI * 2;
        const up = 0.25 + Math.random() * 0.95;
        const spd = speed * (0.5 + Math.random() * 0.75);
        bVel[idx].set(Math.cos(theta) * spd, up * spd, Math.sin(theta) * spd);
        bRot[idx].set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        bLife[idx] = 0.45 + Math.random() * 0.45;
        bMaxLife[idx] = bLife[idx];
        bGravity[idx] = gravity;
        burstMesh.setColorAt(idx, col);
      }
      if (burstMesh.instanceColor) burstMesh.instanceColor.needsUpdate = true;
    },
    update(dt) {
      let anyUpdated = false;
      for (let i = 0; i < burstMax; i++) {
        if (bLife[i] <= 0) continue;
        anyUpdated = true;
        bLife[i] -= dt;
        if (bLife[i] <= 0) {
          bDummy.scale.setScalar(0);
          bDummy.updateMatrix();
          burstMesh.setMatrixAt(i, bDummy.matrix);
          continue;
        }
        bVel[i].y -= bGravity[i] * dt;
        bPos[i].addScaledVector(bVel[i], dt);
        bRot[i].x += dt * 5;
        bRot[i].y += dt * 4;
        const s = Math.max(0.001, bLife[i] / bMaxLife[i]);
        bDummy.position.copy(bPos[i]);
        bDummy.rotation.copy(bRot[i]);
        bDummy.scale.setScalar(s);
        bDummy.updateMatrix();
        burstMesh.setMatrixAt(i, bDummy.matrix);
      }
      if (anyUpdated) {
        burstMesh.instanceMatrix.needsUpdate = true;
      }
    },
  };

  // Reload lineup balls (up to 8, 2 InstancedMeshes: snow + rock, hidden unless B05_reload is playing)
  const reloadLineup = new THREE.Group();
  reloadLineup.visible = false;
  group.add(reloadLineup);
  const reloadSnowGeo = trackGeo(new THREE.IcosahedronGeometry(0.068, 1));
  const reloadRockGeo = trackGeo(new THREE.DodecahedronGeometry(0.056, 0));
  const reloadSnowInst = new THREE.InstancedMesh(reloadSnowGeo, mats.snowMat, 8);
  const reloadRockInst = new THREE.InstancedMesh(reloadRockGeo, mats.getToon(0x636c7a), 8);
  reloadSnowInst.frustumCulled = false;
  reloadRockInst.frustumCulled = false;
  const reloadDummy = new THREE.Object3D();
  reloadDummy.scale.setScalar(0);
  reloadDummy.updateMatrix();
  for (let i = 0; i < 8; i++) {
    reloadSnowInst.setMatrixAt(i, reloadDummy.matrix);
    reloadRockInst.setMatrixAt(i, reloadDummy.matrix);
  }
  reloadSnowInst.instanceMatrix.needsUpdate = true;
  reloadRockInst.instanceMatrix.needsUpdate = true;
  reloadLineup.add(reloadSnowInst, reloadRockInst);

  function setReloadBall(index: number, visible: boolean, pos: THREE.Vector3, scale: number, isRock: boolean): void {
    if (index < 0 || index >= 8) return;
    if (!visible || scale <= 0.001) {
      reloadDummy.position.set(0, -10, 0);
      reloadDummy.scale.setScalar(0);
      reloadDummy.updateMatrix();
      reloadSnowInst.setMatrixAt(index, reloadDummy.matrix);
      reloadRockInst.setMatrixAt(index, reloadDummy.matrix);
      return;
    }
    reloadDummy.position.copy(pos);
    reloadDummy.rotation.set(0, 0, 0);
    reloadDummy.scale.setScalar(scale);
    reloadDummy.updateMatrix();
    reloadSnowInst.setMatrixAt(index, reloadDummy.matrix);

    if (isRock) {
      reloadDummy.position.set(pos.x + 0.015 * scale, pos.y + 0.025 * scale, pos.z + 0.02 * scale);
      reloadDummy.scale.setScalar(scale);
    } else {
      reloadDummy.position.set(0, -10, 0);
      reloadDummy.scale.setScalar(0);
    }
    reloadDummy.updateMatrix();
    reloadRockInst.setMatrixAt(index, reloadDummy.matrix);
  }

  function flushReloadInstances(): void {
    reloadSnowInst.instanceMatrix.needsUpdate = true;
    reloadRockInst.instanceMatrix.needsUpdate = true;
  }

  function hideReloadLineup(): void {
    reloadLineup.visible = false;
    reloadDummy.position.set(0, -10, 0);
    reloadDummy.scale.setScalar(0);
    reloadDummy.updateMatrix();
    for (let i = 0; i < 8; i++) {
      reloadSnowInst.setMatrixAt(i, reloadDummy.matrix);
      reloadRockInst.setMatrixAt(i, reloadDummy.matrix);
    }
    flushReloadInstances();
  }

  // =========================================================================
  // 3. Table Item Slot Groups (4 player + 4 santa)
  // =========================================================================
  const slotGroups = {
    player: slotPositions.player.map((p) => {
      const g = new THREE.Group();
      g.position.copy(p);
      group.add(g);
      return g;
    }),
    santa: slotPositions.santa.map((p) => {
      const g = new THREE.Group();
      g.position.copy(p);
      g.rotation.y = Math.PI; // Santa's items face Santa / readable across table
      group.add(g);
      return g;
    }),
  };

  const slotHoverOffsets = {
    player: [0, 0, 0, 0],
    santa: [0, 0, 0, 0],
  };

  // Pre-build 1 template geometry/mesh factory per side slot on demand, cached per slot
  const currentIds: { player: ItemId[]; santa: ItemId[] } = {
    player: [0, 0, 0, 0],
    santa: [0, 0, 0, 0],
  };
  const slotItemMeshes: { player: Array<THREE.Group | null>; santa: Array<THREE.Group | null> } = {
    player: [null, null, null, null],
    santa: [null, null, null, null],
  };

  let highlightedSide: Side | null = null;
  let highlightedSlot = -1;

  function syncSideItems(side: Side, items: ItemId[]) {
    for (let i = 0; i < 4; i++) {
      const nextId = items[i] ?? 0;
      if (currentIds[side][i] === nextId) continue;
      currentIds[side][i] = nextId;

      const oldMesh = slotItemMeshes[side][i];
      if (oldMesh) {
        slotGroups[side][i].remove(oldMesh);
        slotItemMeshes[side][i] = null;
      }

      if (nextId !== 0) {
        const mesh = createItemMesh(nextId, mats, trackGeo, trackMat);
        slotGroups[side][i].add(mesh);
        slotItemMeshes[side][i] = mesh;
      }
    }
  }

  // =========================================================================
  // 4. Chalk Slate + Diegetic "MYSELF" Target Plaque
  // =========================================================================
  const slateGroup = new THREE.Group();
  slateGroup.position.set(-0.74, 0.78, -0.02);
  slateGroup.rotation.y = 0.42;
  group.add(slateGroup);

  const slateFrameGeo = trackGeo(
    mergeColoredParts([
      createBoxPart(0.34, 0.22, 0.022, 0, 0.125, 0, 0x5c3a22, -0.24),
      // Rear easel prop leg
      createBoxPart(0.04, 0.22, 0.02, 0, 0.105, -0.075, 0x472c18, 0.42),
    ]),
  );
  const slateFrame = new THREE.Mesh(slateFrameGeo, mats.vertexToon);
  slateGroup.add(slateFrame);

  const slateFaceGeo = trackGeo(new THREE.PlaneGeometry(0.30, 0.185));
  const chalkSlateMesh = new THREE.Mesh(slateFaceGeo, mats.slateMat);
  chalkSlateMesh.position.set(0, 0.128, 0.013);
  chalkSlateMesh.rotation.x = -0.24;
  slateGroup.add(chalkSlateMesh);

  // Diegetic "MYSELF" plaque on front rim of table
  const myselfGroup = new THREE.Group();
  myselfGroup.position.set(0, 0.785, 0.25);
  group.add(myselfGroup);

  const plaqueBaseGeo = trackGeo(
    mergeColoredParts([
      createBoxPart(0.24, 0.02, 0.09, 0, 0.01, 0, 0x4f321f),
    ]),
  );
  const plaqueBase = new THREE.Mesh(plaqueBaseGeo, mats.vertexToon);
  plaqueBase.receiveShadow = true;
  myselfGroup.add(plaqueBase);

  const plaqueFaceGeo = trackGeo(new THREE.PlaneGeometry(0.21, 0.075));
  plaqueFaceGeo.rotateX(-Math.PI / 2);
  const myselfPlaque = new THREE.Mesh(plaqueFaceGeo, mats.myselfMat);
  myselfPlaque.position.set(0, 0.021, 0);
  myselfGroup.add(myselfPlaque);

  // =========================================================================
  // 5. Background Props Behind Santa
  // =========================================================================
  // A. Decorated Christmas Tree at (-2.5, 0, -4.4)
  const treeGroup = new THREE.Group();
  treeGroup.position.set(-2.5, 0, -4.4);
  group.add(treeGroup);

  const xmasTreeGeo = trackGeo(
    mergeColoredParts([
      createCylPart(0.18, 0.24, 0.9, 8, 0, 0.45, 0, 0x4d301e),
      createCylPart(0, 1.35, 1.6, 8, 0, 1.45, 0, 0x1e5c35),
      createCylPart(0, 1.08, 1.45, 8, 0, 2.35, 0, 0x22693c),
      createCylPart(0, 0.80, 1.25, 8, 0, 3.15, 0, 0x287846),
      createCylPart(0, 0.50, 0.95, 8, 0, 3.85, 0, 0x2e874f),
    ]),
  );
  const xmasTreeMesh = new THREE.Mesh(xmasTreeGeo, mats.vertexToon);
  xmasTreeMesh.castShadow = true;
  xmasTreeMesh.receiveShadow = true;
  treeGroup.add(xmasTreeMesh);

  // Golden star topper
  const starGeo = trackGeo(new THREE.OctahedronGeometry(0.22, 0));
  const starMat = trackMat(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.45, 0.45), toneMapped: false }));
  const starMesh = new THREE.Mesh(starGeo, starMat);
  starMesh.position.set(0, 4.42, 0);
  starMesh.scale.set(1, 1.25, 0.5);
  treeGroup.add(starMesh);

  // Instanced ornaments/fairy lights on Christmas tree
  const ornCount = 26;
  const ornGeo = trackGeo(new THREE.SphereGeometry(0.08, 8, 6));
  const ornMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  const ornInst = new THREE.InstancedMesh(ornGeo, ornMat, ornCount);
  const ornPalette = [0xff4d4d, 0xffd24d, 0x4dd2ff, 0xff80df];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < ornCount; i++) {
    const t = i / ornCount;
    const y = 1.0 + t * 2.9;
    const r = 1.15 * (1 - t * 0.72);
    const a = i * 2.39996; // golden angle spiral
    dummy.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
    dummy.scale.setScalar(0.85 + (i % 3) * 0.18);
    dummy.updateMatrix();
    ornInst.setMatrixAt(i, dummy.matrix);
    const c = new THREE.Color(ornPalette[i % ornPalette.length]).multiplyScalar(1.35);
    ornInst.setColorAt(i, c);
  }
  ornInst.instanceMatrix.needsUpdate = true;
  if (ornInst.instanceColor) ornInst.instanceColor.needsUpdate = true;
  treeGroup.add(ornInst);

  // B. Present Pile at (-1.6, 0, -3.5)
  const presentsGeo = trackGeo(
    mergeColoredParts([
      createBoxPart(0.62, 0.48, 0.62, 0, 0.24, 0, 0xc92b37, 0, 0.25, 0),
      createBoxPart(0.65, 0.50, 0.10, 0, 0.24, 0, 0xf2c94c, 0, 0.25, 0),
      createBoxPart(0.46, 0.40, 0.46, 0.48, 0.20, 0.26, 0x2f7ec7, 0, -0.35, 0),
      createBoxPart(0.48, 0.42, 0.08, 0.48, 0.20, 0.26, 0xffffff, 0, -0.35, 0),
      createBoxPart(0.38, 0.34, 0.38, -0.04, 0.65, 0.04, 0x329e53, 0, 0.7, 0),
      createBoxPart(0.40, 0.36, 0.07, -0.04, 0.65, 0.04, 0xff5a5f, 0, 0.7, 0),
      createBoxPart(0.34, 0.28, 0.34, -0.45, 0.14, 0.32, 0x9b51e0, 0, 0.1, 0),
    ]),
  );
  const presentsMesh = new THREE.Mesh(presentsGeo, mats.vertexToon);
  presentsMesh.position.set(-1.6, 0, -3.5);
  presentsMesh.castShadow = true;
  presentsMesh.receiveShadow = true;
  group.add(presentsMesh);

  // C. Crooked Sleigh in a Snowbank at (+2.7, 0, -4.6)
  const sleighGroup = new THREE.Group();
  sleighGroup.position.set(2.7, 0.06, -4.6);
  sleighGroup.rotation.set(0.18, -0.58, -0.24);
  group.add(sleighGroup);

  const runnerL = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.55, 0.06, -0.85),
      new THREE.Vector3(-0.55, 0.04, 0.55),
      new THREE.Vector3(-0.55, 0.26, 0.95),
      new THREE.Vector3(-0.55, 0.42, 0.80),
    ]),
    14,
    0.032,
    6,
    false,
  );
  const runnerR = runnerL.clone();
  runnerR.translate(1.1, 0, 0);

  const sleighGeo = trackGeo(
    mergeColoredParts([
      { geo: runnerL, color: 0xd8a84e },
      { geo: runnerR, color: 0xd8a84e },
      createBoxPart(1.12, 0.36, 1.35, 0, 0.34, -0.08, 0xa8202c),
      createBoxPart(1.16, 0.38, 0.14, 0, 0.54, -0.70, 0x8f1822, -0.2),
      createBoxPart(1.06, 0.12, 0.55, 0, 0.42, -0.35, 0x5c361e),
      createBoxPart(1.18, 0.06, 1.40, 0, 0.53, -0.08, 0xd8a84e),
    ]),
  );
  const sleighMesh = new THREE.Mesh(sleighGeo, mats.vertexToon);
  sleighMesh.castShadow = true;
  sleighMesh.receiveShadow = true;
  sleighGroup.add(sleighMesh);

  // Snowbank mound around crooked sleigh
  const moundGeo = trackGeo(new THREE.SphereGeometry(1.35, 12, 8));
  moundGeo.scale(1.25, 0.36, 1.1);
  const moundMesh = new THREE.Mesh(moundGeo, mats.snowMat);
  moundMesh.position.set(2.85, 0.05, -4.65);
  moundMesh.receiveShadow = true;
  group.add(moundMesh);

  // D. Half-Buried "NORTH POLE 2 km" Sign at (+1.6, 0, -2.85)
  const signGroup = new THREE.Group();
  signGroup.position.set(1.6, -0.08, -2.85);
  signGroup.rotation.set(0.12, -0.32, 0.16);
  group.add(signGroup);

  const signPostGeo = trackGeo(
    mergeColoredParts([
      createCylPart(0.065, 0.075, 1.35, 7, 0, 0.65, 0, 0x5c3820),
      createBoxPart(0.92, 0.46, 0.06, 0, 1.05, 0.04, 0x6d4529),
      // Snow cap on top of post
      createBoxPart(0.94, 0.06, 0.09, 0, 1.29, 0.04, 0xe6f1ff),
    ]),
  );
  const signPostMesh = new THREE.Mesh(signPostGeo, mats.vertexToon);
  signPostMesh.castShadow = true;
  signGroup.add(signPostMesh);

  const signFaceGeo = trackGeo(new THREE.PlaneGeometry(0.86, 0.41));
  const signFace = new THREE.Mesh(signFaceGeo, mats.northPoleMat);
  signFace.position.set(0, 1.05, 0.072);
  signGroup.add(signFace);

  let lastRemaining = -1;
  let lastRocks = -1;

  return {
    group,
    cannon,
    projectileGroup,
    projectileSnow,
    projectileRock,
    burst,
    reloadLineup,
    setReloadBall,
    flushReloadInstances,
    hideReloadLineup,
    myselfPlaque,
    chalkSlateMesh,
    slotGroups,
    slotHoverOffsets,
    syncItems: (playerItems, santaItems) => {
      syncSideItems('player', playerItems);
      syncSideItems('santa', santaItems);
    },
    updateSlate(remaining: number, remainingRocks: number) {
      if (remaining === lastRemaining && remainingRocks === lastRocks) return;
      lastRemaining = remaining;
      lastRocks = remainingRocks;
      mats.updateSlate(remaining, remainingRocks);
    },
    setItemHighlight(side: Side | null, slot: number) {
      highlightedSide = side;
      highlightedSlot = slot;
    },
    update(dt: number, elapsed: number, reducedMotion: boolean) {
      cannon.setFuseIntensity(fuseIntensity, dt);
      burst.update(dt);

      // Animate magic carrot sparkles & music box reindeer when present
      for (const side of ['player', 'santa'] as const) {
        const basePos = slotPositions[side];
        for (let i = 0; i < 4; i++) {
          const isHover = highlightedSide === side && highlightedSlot === i;
          const targetLift = isHover ? 0.038 : 0;
          slotHoverOffsets[side][i] += (targetLift - slotHoverOffsets[side][i]) * Math.min(1, dt * 14);
          slotGroups[side][i].position.y = basePos[i].y + slotHoverOffsets[side][i];

          const itemMesh = slotItemMeshes[side][i];
          if (!itemMesh) continue;
          const id = currentIds[side][i];
          if (id === 3 && !reducedMotion) {
            const sp = itemMesh.getObjectByName('magicSparkles');
            if (sp) {
              sp.rotation.y = elapsed * 1.8;
              sp.position.y = Math.sin(elapsed * 3.2 + i) * 0.012;
            }
          } else if (id === 5 && !reducedMotion) {
            const deer = itemMesh.getObjectByName('musicReindeer');
            if (deer) {
              deer.rotation.y = elapsed * 1.4;
            }
          }
        }
      }

      // Subtle star rotation on Christmas tree
      if (!reducedMotion) {
        starMesh.rotation.y = elapsed * 0.6;
      }
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

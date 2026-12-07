import * as THREE from 'three';
import type { ItemId } from '../game/types';
import type { AssetLoader, LoadedModelTemplate } from './loaders';
import type { MaterialLibrary } from './materials';
import { injectToonRimAndSparkle } from './shaders';

export const MODEL_URLS = {
  table: '/assets/models/table.glb',
  cannon: '/assets/models/cannon.glb',
  mittens: '/assets/models/mittens.glb',
  santa: '/assets/models/santa.glb',
  items: {
    1: '/assets/models/item_goggles.glb',
    2: '/assets/models/item_compress.glb',
    3: '/assets/models/item_carrot.glb',
    4: '/assets/models/item_hairdryer.glb',
    5: '/assets/models/item_musicbox.glb',
    6: '/assets/models/item_mitten.glb',
  } as Record<Exclude<ItemId, 0>, string>,
  cc0: {
    treeDecorated: '/assets/models/cc0/tree-decorated-snow.glb',
    treeSnowA: '/assets/models/cc0/tree-snow-a.glb',
    treeSnowB: '/assets/models/cc0/tree-snow-b.glb',
    presentCube: '/assets/models/cc0/present-a-cube.glb',
    presentRect: '/assets/models/cc0/present-b-rectangle.glb',
    presentRound: '/assets/models/cc0/present-a-round.glb',
    snowman: '/assets/models/cc0/snowman-hat.glb',
    sledLong: '/assets/models/cc0/sled-long.glb',
    lantern: '/assets/models/cc0/lantern.glb',
    candyCane: '/assets/models/cc0/candy-cane-red.glb',
    reindeer: '/assets/models/cc0/reindeer.glb',
    snowPile: '/assets/models/cc0/snow-pile.glb',
  },
} as const;

export const TABLE_LAYOUT = {
  tableTopY: 0.78,
  trayTopY: 0.79,
  benchTopY: 0.44,
  playerSlotXs: [-0.60, -0.20, 0.20, 0.60] as const,
  santaSlotXs: [-0.70, -0.28, 0.28, 0.70] as const,
  playerSlotZ: 0.76,
  santaSlotZ: -0.80,
  cannonPos: new THREE.Vector3(0, 0.78, 0.0),
  hopperWorldPos: new THREE.Vector3(0, 1.11, -0.06),
  slatePos: new THREE.Vector3(-0.90, 0.78, 0.04),
  myselfPos: new THREE.Vector3(0, 0.785, 0.46),
  santaBasePos: new THREE.Vector3(0, 0.44, -1.62),
  santaImpactPos: new THREE.Vector3(0, 1.50, -1.48),
  camPos: new THREE.Vector3(0, 1.76, 2.08),
  camLookTarget: new THREE.Vector3(0, 0.98, -0.35),
};

export interface LoadedAssetCatalog {
  table: LoadedModelTemplate | null;
  cannon: LoadedModelTemplate | null;
  mittens: LoadedModelTemplate | null;
  santa: LoadedModelTemplate | null;
  items: Partial<Record<Exclude<ItemId, 0>, LoadedModelTemplate>>;
  cc0: Partial<Record<keyof typeof MODEL_URLS.cc0, LoadedModelTemplate>>;
}

/**
 * Converts imported glTF PBR materials to our cohesive stylized MeshToonMaterial
 * (with selective MeshPhysicalMaterial clearcoat accents on brass & lenses)
 * and injects cool moonlight Fresnel rim-lighting.
 */
export function applyStylizedMaterials(
  root: THREE.Object3D,
  mats: MaterialLibrary,
  opts: {
    castShadow?: boolean;
    receiveShadow?: boolean;
    rimStrength?: number;
    allowPhysical?: boolean;
    sparkle?: number;
    flatShading?: boolean;
  } = {},
): void {
  const castShadow = opts.castShadow ?? false;
  const receiveShadow = opts.receiveShadow ?? true;
  const rimStrength = opts.rimStrength ?? 0.25;
  const allowPhysical = opts.allowPhysical ?? false;
  const sparkle = opts.sparkle ?? 0;
  const flatShading = opts.flatShading ?? true;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;

    const hasVertexColors = Boolean(mesh.geometry?.getAttribute('color'));
    const srcList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const nextList = srcList.map((src) => {
      if (!src) return mats.vertexToon;
      const std = src as THREE.MeshStandardMaterial;
      const matName = std.name || '';

      if (allowPhysical && (matName.includes('Lens') || matName.includes('Brass'))) {
        const phys = new THREE.MeshPhysicalMaterial({
          color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
          map: std.map ?? null,
          vertexColors: hasVertexColors,
          metalness: matName.includes('Brass') ? 0.65 : 0.05,
          roughness: matName.includes('Lens') ? 0.12 : 0.26,
          clearcoat: 0.85,
          clearcoatRoughness: 0.12,
          flatShading,
          side: THREE.FrontSide,
          emissive: std.emissive ? std.emissive.clone() : new THREE.Color(0x000000),
          emissiveIntensity: std.emissiveIntensity ?? 0,
        });
        return mats.trackMaterial(phys);
      }

      const toon = new THREE.MeshToonMaterial({
        color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
        map: std.map ?? null,
        vertexColors: hasVertexColors,
        gradientMap: mats.gradientMap,
        side: THREE.FrontSide,
        emissive: std.emissive ? std.emissive.clone() : new THREE.Color(0x000000),
        emissiveIntensity: std.emissiveIntensity ?? 0,
        bumpMap: std.bumpMap ?? null,
        bumpScale: std.bumpScale ?? 0.02,
      });
      injectToonRimAndSparkle(toon, { rimStrength, sparkle });
      return mats.trackMaterial(toon);
    });

    mesh.material = Array.isArray(mesh.material) ? nextList : nextList[0];
  });
}

/** Normalizes a loaded CC0 prop so its bottom rests at y = 0, centered in X/Z, scaled to targetHeight. */
export function normalizePropBounds(root: THREE.Object3D, targetHeight: number): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.add(root);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (!box.isEmpty()) {
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const s = size.y > 1e-4 ? targetHeight / size.y : 1;
    root.scale.multiplyScalar(s);
    root.position.set(-center.x * s, -box.min.y * s, -center.z * s);
  }
  return wrapper;
}

/** Preloads all Blender hero GLBs and Kenney CC0 Holiday Kit props in parallel. */
export async function loadAssetCatalog(loader: AssetLoader): Promise<LoadedAssetCatalog> {
  const catalog: LoadedAssetCatalog = {
    table: null,
    cannon: null,
    mittens: null,
    santa: null,
    items: {},
    cc0: {},
  };

  const itemIds = [1, 2, 3, 4, 5, 6] as const;
  const cc0Keys = Object.keys(MODEL_URLS.cc0) as Array<keyof typeof MODEL_URLS.cc0>;

  const tasks: Array<Promise<void>> = [
    loader.loadGLTF(MODEL_URLS.table).then((m) => { catalog.table = m; }).catch(() => {}),
    loader.loadGLTF(MODEL_URLS.cannon).then((m) => { catalog.cannon = m; }).catch(() => {}),
    loader.loadGLTF(MODEL_URLS.mittens).then((m) => { catalog.mittens = m; }).catch(() => {}),
    loader.loadGLTF(MODEL_URLS.santa, true).then((m) => { catalog.santa = m; }).catch(() => {}),
    ...itemIds.map((id) =>
      loader.loadGLTF(MODEL_URLS.items[id]).then((m) => { catalog.items[id] = m; }).catch(() => {}),
    ),
    ...cc0Keys.map((key) =>
      loader.loadGLTF(MODEL_URLS.cc0[key]).then((m) => { catalog.cc0[key] = m; }).catch(() => {}),
    ),
  ];

  await Promise.allSettled(tasks);
  return catalog;
}

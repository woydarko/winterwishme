import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export interface LoadedModelTemplate {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

/**
 * Same-origin asset loader wrapping LoadingManager, TextureLoader, and GLTFLoader
 * with MeshoptDecoder and SkeletonUtils cloning for rigged characters.
 */
export class AssetLoader {
  readonly manager: THREE.LoadingManager;
  private readonly textureLoader: THREE.TextureLoader;
  private readonly gltfLoader: GLTFLoader;
  private readonly textures = new Map<string, THREE.Texture>();
  private readonly models = new Map<string, LoadedModelTemplate>();
  private maxAnisotropy = 4;

  onProgress?: (loaded: number, total: number, url: string) => void;

  constructor() {
    THREE.Cache.enabled = true;
    this.manager = new THREE.LoadingManager();
    this.manager.onProgress = (url, loaded, total) => {
      this.onProgress?.(loaded, total, url);
    };
    this.textureLoader = new THREE.TextureLoader(this.manager);
    this.gltfLoader = new GLTFLoader(this.manager);
    this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }

  setMaxAnisotropy(maxAnisotropy: number): void {
    this.maxAnisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  }

  async loadTexture(url: string, colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace): Promise<THREE.Texture> {
    const cached = this.textures.get(url);
    if (cached) return cached;

    const tex = await new Promise<THREE.Texture>((resolve, reject) => {
      this.textureLoader.load(url, resolve, undefined, reject);
    });
    tex.colorSpace = colorSpace;
    tex.anisotropy = this.maxAnisotropy;
    this.textures.set(url, tex);
    return tex;
  }

  async loadGLTF(url: string, skinned = false): Promise<LoadedModelTemplate> {
    await MeshoptDecoder.ready;
    let template = this.models.get(url);
    if (!template) {
      const gltf = await new Promise<GLTF>((resolve, reject) => {
        this.gltfLoader.load(url, resolve, undefined, reject);
      });
      gltf.scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial;
          if (std.map) {
            std.map.colorSpace = THREE.SRGBColorSpace;
            std.map.anisotropy = this.maxAnisotropy;
          }
          if (std.emissiveMap) {
            std.emissiveMap.colorSpace = THREE.SRGBColorSpace;
            std.emissiveMap.anisotropy = this.maxAnisotropy;
          }
        }
      });
      template = {
        scene: gltf.scene,
        animations: gltf.animations ?? [],
      };
      this.models.set(url, template);
    }

    const clonedScene = (skinned ? SkeletonUtils.clone(template.scene) : template.scene.clone(true)) as THREE.Group;
    return {
      scene: clonedScene,
      animations: template.animations,
    };
  }

  dispose(): void {
    for (const tex of this.textures.values()) {
      tex.dispose();
    }
    this.textures.clear();
    this.models.clear();
  }
}

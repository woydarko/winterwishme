import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Same-origin asset loader wrapping LoadingManager, TextureLoader, and GLTFLoader.
 * Procedural scene assets work offline without external fetches; this loader supports
 * optional CC0 GLB/texture drop-ins under client/public/assets/.
 */
export class AssetLoader {
  readonly manager: THREE.LoadingManager;
  private readonly textureLoader: THREE.TextureLoader;
  private readonly gltfLoader: GLTFLoader;
  private readonly textures = new Map<string, THREE.Texture>();
  private readonly models = new Map<string, THREE.Group>();

  constructor() {
    THREE.Cache.enabled = true;
    this.manager = new THREE.LoadingManager();
    this.textureLoader = new THREE.TextureLoader(this.manager);
    this.gltfLoader = new GLTFLoader(this.manager);
  }

  async loadTexture(url: string, colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace): Promise<THREE.Texture> {
    const cached = this.textures.get(url);
    if (cached) return cached;

    const tex = await new Promise<THREE.Texture>((resolve, reject) => {
      this.textureLoader.load(url, resolve, undefined, reject);
    });
    tex.colorSpace = colorSpace;
    this.textures.set(url, tex);
    return tex;
  }

  async loadGLTF(url: string): Promise<THREE.Group> {
    const cached = this.models.get(url);
    if (cached) return cached.clone();

    const gltf = await new Promise<GLTF>((resolve, reject) => {
      this.gltfLoader.load(url, resolve, undefined, reject);
    });
    this.models.set(url, gltf.scene);
    return gltf.scene.clone();
  }

  dispose(): void {
    for (const tex of this.textures.values()) {
      tex.dispose();
    }
    this.textures.clear();
    this.models.clear();
  }
}

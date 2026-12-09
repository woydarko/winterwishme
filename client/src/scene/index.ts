import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { ClipId, ClipOpts, CreateScene, LoopId, SceneAPI, TableState } from './types';
import { MaterialLibrary } from './materials';
import { AssetLoader } from './loaders';
import { loadAssetCatalog, TABLE_LAYOUT } from './assetCatalog';
import { ScreenFxVignetteShader } from './shaders';
import { buildEnvironment, type EnvironmentRig } from './environment';
import { buildProps, createItemMesh, type PropsRig } from './props';
import type { ItemId } from '../game/types';
import { buildPlayerHands, buildSanta, type PlayerHandsRig, type SantaRig } from './characters';
import { SceneAnimator } from './animation';
import { SceneInteraction } from './interaction';

export interface SceneStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

const statsRegistry = new WeakMap<SceneAPI, () => SceneStats>();

/** Internal helper for scene-sandbox.html to read live renderer budget metrics. */
export function getSceneStats(api: SceneAPI): SceneStats {
  return statsRegistry.get(api)?.() ?? { calls: 0, triangles: 0, geometries: 0, textures: 0 };
}

export const createScene: CreateScene = (): SceneAPI => {
  let renderer: THREE.WebGLRenderer | null = null;
  let scene: THREE.Scene | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let fxPass: ShaderPass | null = null;
  let mats: MaterialLibrary | null = null;
  let loader: AssetLoader | null = null;
  let catalog: Awaited<ReturnType<typeof loadAssetCatalog>> | null = null;
  const icons = new Map<ItemId, string>();
  let env: EnvironmentRig | null = null;
  let props: PropsRig | null = null;
  let santa: SantaRig | null = null;
  let hands: PlayerHandsRig | null = null;
  let animator: SceneAnimator | null = null;
  let interaction: SceneInteraction | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let onWindowResize: (() => void) | null = null;

  let rafId = 0;
  let disposed = false;
  let reducedMotion = false;
  let startTimeMs = 0;
  let lastFrameMs = 0;
  let pendingTableState: TableState | null = null;
  const pendingItemCbs: Array<(side: 'player' | 'santa', slot: number) => void> = [];
  const pendingTargetCbs: Array<(target: 'player' | 'santa') => void> = [];
  const cueCbs: Array<(cue: string, opts?: ClipOpts) => void> = [];
  const pendingHoverCbs: Array<(side: 'player' | 'santa', slot: number, screen: { x: number; y: number } | null) => void> = [];
  const lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const lookQuat = new THREE.Quaternion();

  let menuOn = false;
  let menuK = 0; // 0 = table view, 1 = menu view (eased)
  const headPos = new THREE.Vector3();
  const baseCamPos = TABLE_LAYOUT.camPos.clone();
  const baseLookTarget = TABLE_LAYOUT.camLookTarget.clone();

  function computeBaseFov(aspect: number): number {
    // Keep Santa, both trays, cannon, and slate readable at both 16:9 and 4:3
    return aspect < 1.55 ? THREE.MathUtils.clamp(52 * (1.55 / aspect), 52, 62) : 52;
  }

  /** One-off: each item model rendered on a transparent square in a throwaway renderer, kept as data URLs. */
  function renderIcons(m: MaterialLibrary, cat: NonNullable<typeof catalog>) {
    const size = 160;
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setSize(size, size, false);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Scene();
    s.add(new THREE.HemisphereLight(0xffffff, 0x6f86b8, 1.1));
    const sun = new THREE.DirectionalLight(0xfff1dd, 1.9);
    sun.position.set(2, 4, 3);
    s.add(sun);
    const cam = new THREE.PerspectiveCamera(28, 1, 0.01, 50);
    const box = new THREE.Box3(), center = new THREE.Vector3(), dim = new THREE.Vector3();
    for (const id of [1, 2, 3, 4, 5, 6] as ItemId[]) {
      const mesh = createItemMesh(id, m, (g) => g, (x) => x, cat);
      s.add(mesh);
      box.setFromObject(mesh).getCenter(center);
      box.getSize(dim);
      const d = (Math.max(dim.x, dim.y, dim.z) / (2 * Math.tan(THREE.MathUtils.degToRad(14)))) * 1.15;
      cam.position.set(center.x + d * 0.35, center.y + d * 0.45, center.z + d * 0.82);
      cam.lookAt(center);
      r.render(s, cam);
      // A short blob: URL, not a ~10 KB data: URL, so HUD markup stays small (it is rebuilt on store changes).
      const bin = atob(r.domElement.toDataURL('image/png').split(',')[1]);
      icons.set(id, URL.createObjectURL(new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type: 'image/png' })));
      s.remove(mesh);
    }
    r.dispose();
    r.forceContextLoss();
  }

  const api: SceneAPI = {
    async mount(canvas: HTMLCanvasElement): Promise<void> {
      if (disposed) return;

      const width = Math.max(1, canvas.clientWidth || window.innerWidth);
      const height = Math.max(1, canvas.clientHeight || window.innerHeight);

      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.info.autoReset = false;

      scene = new THREE.Scene();
      scene.background = new THREE.Color(0x0c1428);
      scene.fog = new THREE.FogExp2(0x162238, 0.028);

      const initAspect = width / height;
      const initFov = computeBaseFov(initAspect);
      camera = new THREE.PerspectiveCamera(initFov, initAspect, 0.08, 95);
      camera.position.copy(baseCamPos);
      camera.lookAt(baseLookTarget);

      mats = new MaterialLibrary();
      loader = new AssetLoader();
      loader.setMaxAnisotropy(renderer.capabilities.getMaxAnisotropy());
      catalog = await loadAssetCatalog(loader);
      if (disposed) return;

      env = buildEnvironment(mats, catalog);
      scene.add(env.group);

      props = buildProps(mats, env.slotPositions, catalog);
      scene.add(props.group);

      santa = buildSanta(mats, catalog);
      scene.add(santa.root);

      hands = buildPlayerHands(mats, catalog);
      hands.root.position.copy(baseCamPos);
      scene.add(hands.root);

      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));

      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2))),
        0.42,
        0.5,
        0.85,
      );
      composer.addPass(bloomPass);

      fxPass = new ShaderPass(ScreenFxVignetteShader);
      composer.addPass(fxPass);
      composer.addPass(new OutputPass());

      animator = new SceneAnimator(santa, hands, props, camera, fxPass.uniforms, catalog);
      animator.onCue = (cue, opts) => {
        for (const cb of cueCbs) cb(cue, opts);
      };
      interaction = new SceneInteraction(
        canvas,
        camera,
        mats,
        props,
        santa,
        () => animator?.getAimTarget() ?? 'santa',
      );
      scene.add(interaction.group);
      for (const cb of pendingItemCbs) interaction.onItemClick(cb);
      for (const cb of pendingTargetCbs) interaction.onTargetClick(cb);
      for (const cb of pendingHoverCbs) interaction.onItemHover(cb);
      pendingItemCbs.length = 0;
      pendingTargetCbs.length = 0;
      pendingHoverCbs.length = 0;

      if (pendingTableState) {
        const queued = pendingTableState;
        pendingTableState = null;
        api.setTable(queued);
      }

      const handleResize = () => {
        if (!renderer || !camera || !composer || !bloomPass) return;
        const w = Math.max(1, canvas.clientWidth || window.innerWidth);
        const h = Math.max(1, canvas.clientHeight || window.innerHeight);
        const pr = Math.min(window.devicePixelRatio || 1, 2);
        renderer.setPixelRatio(pr);
        renderer.setSize(w, h, false);
        composer.setPixelRatio(pr);
        composer.setSize(w, h);
        bloomPass.resolution.set(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
        camera.aspect = w / h;
        camera.fov = computeBaseFov(camera.aspect);
        camera.updateProjectionMatrix();
      };

      onWindowResize = handleResize;
      window.addEventListener('resize', handleResize);
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(handleResize);
        resizeObserver.observe(canvas);
      }

      startTimeMs = performance.now();
      lastFrameMs = startTimeMs;
      const tick = () => {
        if (disposed || !renderer || !composer || !env || !props || !santa || !hands || !animator || !interaction || !camera || !fxPass) return;
        rafId = requestAnimationFrame(tick);
        const now = performance.now();
        const dt = Math.min((now - lastFrameMs) / 1000, 0.1);
        lastFrameMs = now;
        const elapsed = (now - startTimeMs) / 1000;
        const pr = renderer.getPixelRatio();

        animator.update(dt, elapsed, reducedMotion);
        interaction.update(dt, reducedMotion);

        // Subtle idle head-sway at seat (disabled under reduced motion) + clip offsets
        if (!reducedMotion) {
          camera.position.x = baseCamPos.x + Math.sin(elapsed * 0.7) * 0.012;
          camera.position.y = baseCamPos.y + Math.sin(elapsed * 1.15) * 0.008;
        } else {
          camera.position.copy(baseCamPos);
        }
        camera.position.z = baseCamPos.z;
        camera.position.add(animator.cameraOffsets.posOffset);
        camera.lookAt(baseLookTarget);
        lookEuler.set(
          interaction.currentPitch + animator.cameraOffsets.rotOffset.x,
          interaction.currentYaw + animator.cameraOffsets.rotOffset.y,
          animator.cameraOffsets.rotOffset.z,
          'YXZ',
        );
        lookQuat.setFromEuler(lookEuler);
        camera.quaternion.multiply(lookQuat);

        const targetFov = computeBaseFov(camera.aspect) + animator.cameraOffsets.fovOffset;
        if (Math.abs(camera.fov - targetFov) > 0.01) {
          camera.fov = targetFov;
          camera.updateProjectionMatrix();
        }

        hands.root.position.copy(camera.position);
        hands.root.quaternion.copy(camera.quaternion);

        // Menu view: shift the frame so Santa sits in the right half; the menu buttons take the left.
        const menuTarget = menuOn ? 1 : 0;
        menuK = reducedMotion ? menuTarget : menuK + (menuTarget - menuK) * Math.min(1, dt * 4);
        if (Math.abs(menuK - menuTarget) < 0.001) menuK = menuTarget;
        const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
        if (menuK > 0) camera.setViewOffset(w, h, -w * 0.24 * menuK, 0, w, h);
        else if (camera.view?.enabled) camera.clearViewOffset();
        hands.root.visible = menuK < 0.5;

        env.update(elapsed, reducedMotion, pr);
        props.update(dt, elapsed, reducedMotion);
        santa.updateIdleBumps(dt, elapsed, reducedMotion);
        hands.update(elapsed, reducedMotion);
        fxPass.uniforms.uTime.value = elapsed;
        fxPass.uniforms.uReducedMotion.value = reducedMotion ? 1 : 0;

        renderer.info.reset();
        composer.render();
      };
      tick();
    },

    setTable(state: TableState): void {
      if (!props || !santa || !hands) {
        pendingTableState = state;
        return;
      }
      props.syncItems(state.playerItems, state.santaItems);
      props.updateSlate(state.remaining, state.remainingRocks);
      // Health is gingerbread in the UI now (owner): no 3D bumps or dizzy stars on the heads.
      santa.queueBumps(0);
      hands.queueBumps(0);
      interaction?.syncOccupancy(state.playerItems, state.santaItems);
      animator?.clearKoStates(state.santaBumps < 4, state.playerBumps < 4);
    },

    async play(clip: ClipId, opts?: ClipOpts): Promise<void> {
      if (!animator || disposed) return;
      await animator.play(clip, opts);
    },

    loop(id: LoopId, opts?: ClipOpts): () => void {
      if (!animator || disposed) return () => {};
      return animator.loop(id, opts);
    },

    onItemClick(cb): void {
      if (interaction) interaction.onItemClick(cb);
      else pendingItemCbs.push(cb);
    },

    onTargetClick(cb): void {
      if (interaction) interaction.onTargetClick(cb);
      else pendingTargetCbs.push(cb);
    },

    onItemHover(cb): void {
      if (interaction) interaction.onItemHover(cb);
      else pendingHoverCbs.push(cb);
    },

    onCue(cb): void {
      cueCbs.push(cb);
    },

    santaHeadScreen() {
      if (!santa || !camera || !renderer) return null;
      santa.head.getWorldPosition(headPos).project(camera);
      const el = renderer.domElement;
      return { x: (headPos.x + 1) / 2 * el.clientWidth, y: (1 - headPos.y) / 2 * el.clientHeight };
    },

    itemIcon(item: ItemId): string | null {
      if (!mats || !catalog || !item) return null;
      if (!icons.size) renderIcons(mats, catalog);
      return icons.get(item) ?? null;
    },

    setMenuView(on: boolean): void {
      menuOn = on;
    },

    setReducedMotion(on: boolean): void {
      reducedMotion = on;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (onWindowResize) window.removeEventListener('resize', onWindowResize);
      resizeObserver?.disconnect();

      interaction?.dispose();
      animator?.dispose();
      env?.dispose();
      props?.dispose();
      santa?.dispose();
      hands?.dispose();
      mats?.dispose();
      loader?.dispose();
      bloomPass?.dispose();
      composer?.dispose();
      renderer?.dispose();

      interaction = null;
      animator = null;
      env = null;
      props = null;
      santa = null;
      hands = null;
      mats = null;
      loader = null;
      bloomPass = null;
      fxPass = null;
      composer = null;
      renderer = null;
      scene = null;
      camera = null;
    },
  };

  statsRegistry.set(api, () => {
    if (!renderer) return { calls: 0, triangles: 0, geometries: 0, textures: 0 };
    return {
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
    };
  });

  return api;
}

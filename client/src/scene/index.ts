import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { ClipId, ClipOpts, CreateScene, LoopId, SceneAPI, TableState } from './types';
import { MaterialLibrary } from './materials';
import { AssetLoader } from './loaders';
import { loadAssetCatalog, TABLE_LAYOUT } from './assetCatalog';
import { ScreenFxVignetteShader } from './shaders';
import { buildEnvironment, type EnvironmentRig } from './environment';
import { buildProps, type PropsRig } from './props';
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
  let outlinePass: OutlinePass | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let fxPass: ShaderPass | null = null;
  let mats: MaterialLibrary | null = null;
  let loader: AssetLoader | null = null;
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
  const pendingHoverCbs: Array<(side: 'player' | 'santa', slot: number, screen: { x: number; y: number } | null) => void> = [];
  const lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const lookQuat = new THREE.Quaternion();

  const baseCamPos = TABLE_LAYOUT.camPos.clone();
  const baseLookTarget = TABLE_LAYOUT.camLookTarget.clone();

  function computeBaseFov(aspect: number): number {
    // Keep Santa, both trays, cannon, and slate readable at both 16:9 and 4:3
    return aspect < 1.55 ? THREE.MathUtils.clamp(52 * (1.55 / aspect), 52, 62) : 52;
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
      const catalog = await loadAssetCatalog(loader);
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

      outlinePass = new OutlinePass(new THREE.Vector2(width, height), scene, camera);
      outlinePass.edgeStrength = 2.4;
      outlinePass.edgeGlow = 0.0;
      outlinePass.edgeThickness = 1.0;
      outlinePass.pulsePeriod = 0;
      outlinePass.visibleEdgeColor.set(0xffe08a);
      outlinePass.hiddenEdgeColor.set(0x2a1f16);
      outlinePass.enabled = false;
      composer.addPass(outlinePass);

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
      interaction = new SceneInteraction(
        canvas,
        camera,
        mats,
        props,
        santa,
        () => animator?.getAimTarget() ?? 'santa',
      );
      interaction.setOutlineTargetCallback((target) => {
        if (!outlinePass) return;
        if (target) {
          outlinePass.selectedObjects = [target];
          outlinePass.enabled = true;
        } else {
          outlinePass.selectedObjects = [];
          outlinePass.enabled = false;
        }
      });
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
        outlinePass?.setSize(w, h);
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
      santa.queueBumps(state.santaBumps);
      hands.queueBumps(state.playerBumps);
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
      outlinePass?.dispose();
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
      outlinePass = null;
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

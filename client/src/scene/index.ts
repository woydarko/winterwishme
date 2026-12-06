import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { ClipId, ClipOpts, CreateScene, LoopId, SceneAPI, TableState } from './types';
import { MaterialLibrary } from './materials';
import { AssetLoader } from './loaders';
import { ScreenFxVignetteShader } from './shaders';
import { buildEnvironment, type EnvironmentRig } from './environment';
import { buildProps, type PropsRig } from './props';
import { buildPlayerHands, buildSanta, type PlayerHandsRig, type SantaRig } from './characters';
import { SceneAnimator } from './animation';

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
  let env: EnvironmentRig | null = null;
  let props: PropsRig | null = null;
  let santa: SantaRig | null = null;
  let hands: PlayerHandsRig | null = null;
  let animator: SceneAnimator | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let onWindowResize: (() => void) | null = null;

  let rafId = 0;
  let disposed = false;
  let reducedMotion = false;
  const clock = new THREE.Clock();

  const baseCamPos = new THREE.Vector3(0, 1.52, 1.42);
  const baseLookTarget = new THREE.Vector3(0, 1.06, -0.35);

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
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      scene = new THREE.Scene();
      scene.background = new THREE.Color(0x0c1428);
      scene.fog = new THREE.FogExp2(0x162238, 0.028);

      camera = new THREE.PerspectiveCamera(54, width / height, 0.08, 95);
      camera.position.copy(baseCamPos);
      camera.lookAt(baseLookTarget);

      mats = new MaterialLibrary();
      loader = new AssetLoader();
      env = buildEnvironment(mats);
      scene.add(env.group);

      props = buildProps(mats, env.slotPositions);
      scene.add(props.group);

      santa = buildSanta(mats);
      scene.add(santa.root);

      hands = buildPlayerHands(mats);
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

      animator = new SceneAnimator(santa, hands, props, camera, fxPass.uniforms);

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
        camera.updateProjectionMatrix();
      };

      onWindowResize = handleResize;
      window.addEventListener('resize', handleResize);
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(handleResize);
        resizeObserver.observe(canvas);
      }

      clock.start();
      const tick = () => {
        if (disposed || !renderer || !composer || !env || !props || !santa || !hands || !animator || !camera || !fxPass) return;
        rafId = requestAnimationFrame(tick);
        const dt = Math.min(clock.getDelta(), 0.1);
        const elapsed = clock.elapsedTime;
        const pr = renderer.getPixelRatio();

        animator.update(dt, elapsed, reducedMotion);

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
        camera.rotation.x += animator.cameraOffsets.rotOffset.x;
        camera.rotation.y += animator.cameraOffsets.rotOffset.y;
        camera.rotation.z += animator.cameraOffsets.rotOffset.z;

        const targetFov = 54 + animator.cameraOffsets.fovOffset;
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

        composer.render();
      };
      tick();
    },

    setTable(state: TableState): void {
      if (!props || !santa || !hands) return;
      props.syncItems(state.playerItems, state.santaItems);
      props.updateSlate(state.remaining, state.remainingRocks);
      santa.setBumps(state.santaBumps);
      hands.setBumps(state.playerBumps);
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

    onItemClick(_cb): void {
      // Wired in S5
    },

    onTargetClick(_cb): void {
      // Wired in S5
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

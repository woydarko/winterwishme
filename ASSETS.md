# Winter Wish Me — 3D Assets & Skill Log

All 3D geometry, materials, textures, shaders, animations, and post-processing in Workstream S are **100% original procedural Three.js assets** (zero external binary downloads, 0 MB external asset weight, same-origin COEP-safe, zero commercial-reference assets).

## Dependencies

No extra npm dependencies were added beyond `three` (`^0.187.0`) and `@types/three` (`^0.187.0`) already in `client/package.json`.

## Procedural Asset Inventory (S1)

| Asset / Group | File | Method / Notes | License |
|---|---|---|---|
| Dusk Sky Dome (twilight gradient, stars, moon halo) | `client/src/scene/shaders.ts`, `environment.ts` | Procedural GLSL `ShaderMaterial` on sphere | Original (Project) |
| Sculpted Snow Clearing & Snowbanks | `client/src/scene/environment.ts` | Procedural displaced `PlaneGeometry` + `MeshToonMaterial` | Original (Project) |
| Pine Forest (48 trees) | `client/src/scene/environment.ts` | 3 `InstancedMesh`es (trunks, 3-tier cones, snow caps) | Original (Project) |
| Overhead String Lights (3 cables, 42 bulbs) | `client/src/scene/environment.ts` | `CatmullRomCurve3` + `TubeGeometry` + `InstancedMesh` emissive bulbs | Original (Project) |
| Snowy Picnic Table & 8 Shallow Item Trays | `client/src/scene/environment.ts`, `materials.ts` | Merged wood planks, A-frame legs, tray rims, procedural wood `CanvasTexture` | Original (Project) |
| Falling Snow Particles (900 flakes) | `client/src/scene/shaders.ts`, `environment.ts` | GPU-animated `Points` + radial soft flake `ShaderMaterial` | Original (Project) |
| 4-Band Toon Gradient Ramp | `client/src/scene/materials.ts` | `DataTexture` (`RedFormat`, `NearestFilter`) | Original (Project) |
| Screen FX & Vignette Pass | `client/src/scene/shaders.ts`, `index.ts` | Custom `ShaderPass` (vignette, goggles, splat, sleep, hit flash, white-out) | Original (Project) |

## Three.js Skill Mapping

| Skill | Guided Parts |
|---|---|
| `threejs-fundamentals` | Renderer setup (`ACESFilmicToneMapping`, `SRGBColorSpace`, DPR clamp), `PerspectiveCamera`, `Object3D` hierarchy, `Clock`, resize/dispose lifecycle (`client/src/scene/index.ts`) |
| `threejs-geometry` | `InstancedMesh` pines & string-light bulbs, `TubeGeometry` cables, `mergeGeometries` & `mergeColoredParts` attribute normalization (`client/src/scene/environment.ts`, `materials.ts`) |
| `threejs-materials` | `MeshToonMaterial` with 4-band `gradientMap`, vertex-colored toon material, cached material library (`client/src/scene/materials.ts`) |
| `threejs-lighting` | Dusk `HemisphereLight`, cold moonlight `DirectionalLight` with tight `1024x1024` `PCFSoftShadowMap`, warm string-light & backdrop `PointLight`s (`client/src/scene/environment.ts`) |
| `threejs-textures` | `DataTexture` toon ramp, `CanvasTexture` wood planks, chalk slate, North Pole sign, and MYSELF badge (`client/src/scene/materials.ts`) |
| `threejs-loaders` | `AssetLoader` wrapping `LoadingManager`, `TextureLoader`, `GLTFLoader`, and `THREE.Cache` (`client/src/scene/loaders.ts`) |
| `threejs-animation` | Frame clock loop, idle head-sway, string-light flicker, and `Spring`/`AnimationMixer` clip system (`client/src/scene/index.ts`, `animation.ts`) |
| `threejs-interaction` | Raycast hit-boxes, hover feedback, click callbacks, and clamped mouse look-around (`client/src/scene/interaction.ts`) |
| `threejs-shaders` | Custom GLSL sky dome, GPU falling snow `Points`, and unified screen-FX `ShaderPass` (`client/src/scene/shaders.ts`) |
| `threejs-postprocessing` | `EffectComposer` -> `RenderPass` -> half-res `UnrealBloomPass` -> `ShaderPass(ScreenFxVignetteShader)` -> `OutputPass` (`client/src/scene/index.ts`) |

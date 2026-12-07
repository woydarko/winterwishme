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

## Procedural Asset Inventory (S2 Props)

| Asset / Group | File | Method / Notes | License |
|---|---|---|---|
| Brass Snowball Cannon + Lazy-Susan Cake Stand | `client/src/scene/props.ts` | `LatheGeometry` barrel & pedestal, red ribbon & bow, funnel hopper, rope fuse + ember/sparks | Original (Project) |
| Snowballs, Rock Reveal & Particle Burst Pool | `client/src/scene/props.ts` | `IcosahedronGeometry` snowball, `DodecahedronGeometry` hidden rock, 28-instance burst pool, 8-ball reload lineup | Original (Project) |
| 6 Tabletop Item Models (Goggles, Compress, Carrot, Hair Dryer, Music Box, Mitten) | `client/src/scene/props.ts` | Merged vertex-colored low-poly shapes (`mergeColoredParts`) + `TubeGeometry` cord + dancing mini-reindeer | Original (Project) |
| Chalk Slate & "MYSELF" Table Plaque | `client/src/scene/props.ts`, `materials.ts` | Dynamic `CanvasTexture` with distinct rock & snow icons + numeric counts | Original (Project) |
| Decorated Christmas Tree & Present Pile | `client/src/scene/props.ts` | 4-tier stylized tree, star topper, `InstancedMesh` glowing ornaments, merged wrapped gift pile | Original (Project) |
| Crooked Sleigh in Snowbank & "NORTH POLE 2 km" Sign | `client/src/scene/props.ts`, `materials.ts` | `TubeGeometry` curled runners, pitched sleigh in snow mound, tilted wooden signpost (`CanvasTexture`) | Original (Project) |

## Procedural Asset Inventory (S3 Characters)

| Asset / Group | File | Method / Notes | License |
|---|---|---|---|
| Santa Rig (belly, rosy nose, droopy hat, eggnog mug, eyelids, swirl eyes, snore bubble, KO stars) | `client/src/scene/characters.ts`, `spring.ts` | Merged low-poly toon body/head/hat, `LatheGeometry` eggnog mug, `CanvasTexture` KO swirl eyes & Zzz, 0-4 `Spring`-wobbling pink head bumps | Original (Project) |
| First-Person Player Mittened Hands & Dizzy Stars | `client/src/scene/characters.ts` | Knitted crimson/navy mittens with cream cuffs, held-item anchor, peripheral dizzy stars ring | Original (Project) |

## Animation System (S4)

- `client/src/scene/animation.ts` implements all 16 `ClipId`s (`0.7s–2.1s`, promise resolves on completion or `dispose()`) and all 8 `LoopId`s (`stop()` blends out smoothly within `250ms` <= `300ms`).
- Uses `THREE.AnimationMixer` + `VectorKeyframeTrack` for keyframed cannon barrel recoil (`B03_fire`) and Santa belly laugh (`A08_santaVictory`), combined with procedural `Spring` / easing curves and `ScreenFxVignetteShader` uniforms for player-side screen effects (`C07_gogglesFog`, `C09_gogglesReveal`, `D01_playerHitRock`, `D02_playerHitPlain`, `D03_playerAsleep`, `D04_playerKO`).
- `setReducedMotion(true)` suppresses camera shake, idle head-sway, cannon fuse tremble, wobble, and chromatic aberration while keeping all clip timings and visual cues intact.

## Interaction & Performance Budget Verification (S5)

- **Interaction (`client/src/scene/interaction.ts`)**:
  - Throttled raycast hover (`40ms`) + click picking (`< 8px` pointer travel) on simplified invisible hit-boxes: 4 player item trays, 4 Santa item trays (active only when occupied), Santa body/head (`'santa'`), cannon when aimed at `'player'` (`'player'`), and always-available `"MYSELF"` front table plaque (`'player'`).
  - First-person mouse look-around smoothly damped and clamped to `±30°` yaw and `±15°` pitch.
- **Measured Static / Worst-Case Scene Budget** (verified via `client/src/scene/scene.test.ts` with all 8 trays occupied, 4 Santa bumps, and dizzy stars active):
  - **Draw Calls (scene meshes)**: `56 / 60` (`<= 60` limit)
  - **Triangles (including all 48 instanced pines & 42 bulbs)**: `26,082 / 150,000` (`<= 150k` limit)
  - **External Asset Size**: `0 MB / 15 MB` (100% procedural geometry, `DataTexture`, and `CanvasTexture`)
- **Production Vite Build Output** (`cd client && npx vite build`):
  - `dist/index.html`: `0.44 kB` (`gzip: 0.28 kB`)
  - `dist/scene-sandbox.html`: `4.14 kB` (`gzip: 1.49 kB`)
  - `dist/assets/main-*.js`: `0.09 kB` (`gzip: 0.11 kB`)
  - `dist/assets/sandbox-*.js`: `3.50 kB` (`gzip: 1.43 kB`)
  - `dist/assets/scene-*.js`: `747.56 kB` (`gzip: 191.01 kB`)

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

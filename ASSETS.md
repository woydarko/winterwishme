# Winter Wish Me — 3D Assets, Scene V3 & Skill Log

Scene V3 combines **10 rebuilt faceted low-poly Blender 5.1 hero models** (watertight meshes verified by `art/blender/validate.py`, authored via headless Python scripts under `art/blender/`, packed with Meshopt via `@gltf-transform/cli` `--simplify false --weld false`) with **12 CC0 background props** from Kenney's Holiday Kit and **original procedural Three.js** shaders, particles, springs, curves, and canvas textures.

Total shipped 3D model footprint (`client/public/assets/models/`, 22 GLBs): **760.68 KB (0.743 MB)** against the **25 MB** budget.

## Dependencies

No extra runtime npm dependencies were added beyond `three` (`^0.187.0`) and `@types/three` (`^0.187.0`) already in `client/package.json`. (`@gltf-transform/cli` is invoked via `npx` at asset build time in `art/blender/build_all.ps1`.)

## Blender 5.1 Hero Models (`art/blender/`)

Rebuilt reproducibly with `art/blender/build_all.ps1` (`& "C:/Program Files/Blender Foundation/Blender 5.1/blender.exe" --background --factory-startup --python-exit-code 1 --python art/blender/<script>.py`) and gated by `art/blender/validate.py`.

| Model | Script | Key Techniques | Optimized Size | License |
|---|---|---|---|---|
| `table.glb` | `art/blender/table.py` | Watertight beveled timber planks with wood-grain bevel grooves, mortised A-frame legs, hex bolts & washers, 8 wooden-rim trays with brass corner pins, faceted snow clusters | `102.46 KB` | Original (Project) |
| `cannon.glb` | `art/blender/cannon.py` | 18-lobe scalloped cake-stand platter & pedestal, 4 spoked wheels, stepped carriage, 16-sided brass barrel with 3 rivet bands, hopper rivets, ribbon bow + forked tails, twisted fuse | `98.41 KB` | Original (Project) |
| `santa.glb` | `art/blender/santa.py` | Faceted low-poly pear-bellied Santa (`10,264` tris), 12 long layered beard tufts reaching the gold belt buckle, curly mustache, droopy hat + pom-pom, short boots, eggnog mug, 17-bone `SantaArmature` (`Belly`, `BeardUpper`, `BeardLower`), 9 Actions | `304.61 KB` | Original (Project) |
| `mittens.glb` | `art/blender/mittens.py` | Faceted crimson palms, separate curved thumbs, solid scalloped 14-rib knit cuffs & deep-overlapping solid sleeves (zero wrist gap), `Mitten_L`/`Mitten_R` + `HeldItemAnchor_*` | `23.23 KB` | Original (Project) |
| `item_goggles.glb` | `art/blender/items.py` | Flat leather strap with buckle & keeper, brass nose bridge, beveled cups, glowing faceted ruby `Lenses` | `16.86 KB` | Original (Project) |
| `item_compress.glb` | `art/blender/items.py` | Pleated 12-rib faceted cloth ice bag, string neck tie & bow, raised sloped cream snowflake cross | `12.56 KB` | Original (Project) |
| `item_carrot.glb` | `art/blender/items.py` | Ridged hexagonal tapered carrot split into `CarrotMain` + `CarrotTipBite` (hidden on bite), 8 flat green leaf fronds, diamond sparkles | `16.04 KB` | Original (Project) |
| `item_hairdryer.glb` | `art/blender/items.py` | Stepped chrome barrel & muzzle, recessed slotted intake vents, side switch buttons, contoured handle, helical coiled power cord & 2-prong plug | `18.79 KB` | Original (Project) |
| `item_musicbox.glb` | `art/blender/items.py` | Hollow beveled mahogany box + corner feet, 2 rear barrel hinges, front clasp, brass `WindKey`, spinning faceted `MusicReindeer` with branched antlers | `27.44 KB` | Original (Project) |
| `item_mitten.glb` | `art/blender/items.py` | Giant crimson packing mitten, separate thumb, 12-rib solid knit cuff, 6-point white snowflake emblem | `10.55 KB` | Original (Project) |

## Mesh Integrity Gate (`art/blender/validate.py`)

Exact output of `& "C:/Program Files/Blender Foundation/Blender 5.1/blender.exe" --background --factory-startup --python-exit-code 1 --python art/blender/validate.py`:

| Model | Meshes | Tris | Boundary (Holes) | Non-Manifold | Flipped Faces | Loose Verts | Zero-Area | Status |
|---|---|---|---|---|---|---|---|---|
| `cannon.glb` | 3 | 6916 | 0 | 0 | 0 | 0 | 0 | PASS |
| `item_carrot.glb` | 3 | 656 | 0 | 0 | 0 | 0 | 0 | PASS |
| `item_compress.glb` | 1 | 696 | 0 | 0 | 0 | 0 | 0 | PASS |
| `item_goggles.glb` | 2 | 844 | 0 | 0 | 0 | 0 | 0 | PASS |
| `item_hairdryer.glb` | 1 | 1224 | 0 | 0 | 0 | 0 | 0 | PASS |
| `item_mitten.glb` | 1 | 460 | 0 | 0 | 0 | 0 | 0 | PASS |
| `item_musicbox.glb` | 4 | 1476 | 0 | 0 | 0 | 0 | 0 | PASS |
| `mittens.glb` | 2 | 1160 | 0 | 0 | 0 | 0 | 0 | PASS |
| `santa.glb` | 2 | 10264 | 0 | 0 | 0 | 0 | 0 | PASS |
| `table.glb` | 1 | 7596 | 0 | 0 | 0 | 0 | 0 | PASS |

## CC0 Environment Props (`client/public/assets/models/cc0/`)

All CC0 models were downloaded from **Kenney — Holiday Kit (2.0)** (`https://kenney.nl/assets/holiday-kit`), licensed under **Creative Commons Zero (CC0 1.0 Universal)** (`http://creativecommons.org/publicdomain/zero/1.0/`), and compressed with Meshopt.

| File | Usage | Source URL | License | Optimized Size |
|---|---|---|---|---|
| `tree-decorated-snow.glb` | Hero decorated Christmas tree behind Santa | `https://kenney.nl/assets/holiday-kit` | CC0 1.0 Universal | `19.53 KB` |
| `tree-snow-a.glb` | 48 instanced snow-covered forest pines (`InstancedMesh`) | `https://kenney.nl/assets/holiday-kit` | CC0 1.0 Universal | `11.54 KB` |
| `tree-snow-b.glb` | Secondary snow pine asset in catalog | `https://kenney.nl/assets/holiday-kit` | CC0 1.0 Universal | `12.12 KB` |
| `present-a-cube.glb` | Present pile prop under Christmas tree | `https://kenney.nl/assets/holiday-kit` | CC0 1.0 Universal | `7.61 KB` |
| `present-b-rectangle.glb` | Present pile prop under Christmas tree | `https://kenney.nl/assets/holiday-kit` | CC0 1.0 Universal | `8.08 KB` |
| `present-a-round.glb` | Present pile prop under Christmas tree | `https://kenney.nl/assets/holiday-kit` | CC0 1.0 Universal | `7.64 KB` |
| `snowman-hat.glb` | Snowman prop in snowy clearing left | `https://kenney.nl/assets/holiday-kit` | CC0 1.0 Universal | `14.04 KB` |
| `sled-long.glb` | Crooked sleigh parked in snowbank right | `https://kenney.nl/assets/holiday-kit` | CC0 1.0 Universal | `8.05 KB` |
| `snow-pile.glb` | Snowbank mound beside crooked sleigh | `https://kenney.nl/assets/holiday-kit` | CC0 1.0 Universal | `7.35 KB` |
| `lantern.glb` | Cozy lantern prop beside table/tree | `https://kenney.nl/assets/holiday-kit` | CC0 1.0 Universal | `7.98 KB` |
| `candy-cane-red.glb` | Tilted candy cane prop beside North Pole sign | `https://kenney.nl/assets/holiday-kit` | CC0 1.0 Universal | `6.28 KB` |
| `reindeer.glb` | Reindeer prop peeking behind North Pole sign | `https://kenney.nl/assets/holiday-kit` | CC0 1.0 Universal | `19.52 KB` |

## Procedural Assets (`client/src/scene/`)

- **Dusk Sky Dome & GPU Falling Snow** (`shaders.ts:createSkyDomeMaterial`, `createSnowParticlesMaterial`): procedural twilight gradient, moon halo, twinkling stars, and 900 GPU-driven snow flakes.
- **Snow Clearing, Catenary String Lights & Bulbs** (`environment.ts:buildEnvironment`): displaced snow terrain, `CatmullRomCurve3` + `TubeGeometry` overhead cables, 42 `InstancedMesh` warm bulbs.
- **Chalk Slate, North Pole Sign, MYSELF Plaque, Reload Lineup & Particles** (`materials.ts:drawChalkSlate`, `createNorthPoleSignTexture`, `createMyselfBadgeTexture`; `props.ts:buildProps`): 2 `InstancedMesh`es for `B05_reload` lineup, 32-instance burst pool, 6-sprite musical notes pool, and additive heat-haze plume cone.

## Measured Performance & Build Verification (Chrome 1920x1080)

Measured in headless Chrome (`1920x1080`) on `client/scene-sandbox.html` with `renderer.info.autoReset = false` and `renderer.info.reset()` once per frame (counting shadow, main, bloom, vignette, and output passes):

| State | FPS (1080p) | Total GPU Draw Calls | Triangles | Geometries | Textures |
|---|---|---|---|---|---|
| Idle (`Fresh Round 6/3`) | `63 FPS` | `59 / 120` | `85.1k / 200k` | `46` | `31` |
| Full 8 Slots (`All 6 Items`) | `64 FPS` | `71 / 120` | `89.7k / 200k` | `56` | `31` |
| Player Item Mid-Clip (`item=5`, `t~1.9s`) | `64 FPS` | `73 / 120` | `90.3k / 200k` | `56` | `32` |
| Santa Item Mid-Clip (`item=3`, `t~1.7s`) | `66 FPS` | `70 / 120` | `88.6k / 200k` | `57` | `33` |

- Console errors: `0` | Page exceptions: `0` | Failed HTTP requests: `0` (verified across idle, all 6 items, player item, and Santa item choreography).
- TypeScript check (`npx tsc --noEmit`): exit `0`.
- Unit tests (`npx vitest run`): `14 passed (14)` files, `118 passed (118)` tests (including strict single-visible-mesh invariant across all phases of `C_playerUseItem`/`A03_santaUseItem` and `2.5–4.0 s` choreography duration + timeout tests).
- Production Vite build (`npx vite build`):
  - `dist/index.html`: `1.07 kB` (`gzip: 0.43 kB`)
  - `dist/assets/main-D2U6Qqhv.css`: `5.82 kB` (`gzip: 2.03 kB`)
  - `dist/assets/main-BZLoFcyZ.js`: `867.51 kB` (`gzip: 228.46 kB`)
  - Total shipped 3D models (`client/public/assets/models/**`): `760.68 KB` (`0.743 MB / 25 MB`)

## Three.js Skill Mapping

| Skill | Concrete Techniques & Exact Locations (`file:function`) |
|---|---|
| `threejs-fundamentals` | WebGLRenderer setup (`ACESFilmicToneMapping`, `SRGBColorSpace`, DPR clamp, `PCFShadowMap`, `renderer.info.autoReset = false`), aspect-aware `PerspectiveCamera` (`computeBaseFov` for 16:9 and 4:3), `ResizeObserver`, and full resource `dispose()` (`client/src/scene/index.ts:createScene`) |
| `threejs-geometry` | `InstancedMesh` for 48 CC0 forest pines, 42 string-light bulbs, 32 burst chunks, and 2x8 `B05_reload` balls (`environment.ts:buildEnvironment`, `props.ts:buildProps`); `CatmullRomCurve3` + `TubeGeometry` cables & pickup arcs (`environment.ts:buildEnvironment`, `itemChoreography.ts:buildPickupCurve`); `mergeColoredParts` attribute normalization (`materials.ts:mergeColoredParts`) |
| `threejs-materials` | `MeshToonMaterial` with shared 4-band `gradientMap` + `THREE.FrontSide` enforcement on closed Blender hero meshes, selective flat-shaded `MeshPhysicalMaterial` clearcoat on brass/goggles lenses, and `polygonOffset` anti-z-fighting on overlaid badges (`assetCatalog.ts:applyStylizedMaterials`, `materials.ts:MaterialLibrary`) |
| `threejs-lighting` | Dusk `HemisphereLight`, cold moonlight `DirectionalLight` with `1024x1024` `PCFShadowMap`, tuned `shadow.bias = -0.00025` / `normalBias = 0.018` / `radius = 2.0` (`±5.0` frustum), selective `castShadow` budget, warm overhead & backdrop `PointLight`s (`environment.ts:buildEnvironment`) |
| `threejs-textures` | `DataTexture` 4-band toon ramp, `CanvasTexture` chalk slate / North Pole sign / MYSELF badge / musical notes / swirl eyes / Zzz (`materials.ts:drawChalkSlate`, `props.ts:createMusicNoteTexture`, `characters.ts:createSwirlEyeTexture`), `SRGBColorSpace` + `anisotropy` on GLTF textures (`loaders.ts:AssetLoader.loadGLTF`, `loadTexture`) |
| `threejs-loaders` | `GLTFLoader` + `MeshoptDecoder` + `LoadingManager` progress hook + `SkeletonUtils.clone` for skinned `santa.glb` + parallel preload catalog with `normalizePropBounds` (`loaders.ts:AssetLoader`, `assetCatalog.ts:loadAssetCatalog`, `normalizePropBounds`) |
| `threejs-animation` | Skeletal `AnimationMixer` with `crossFadeTo` across 9 Blender actions + additive breathing layer + spring-driven belly/beard/hat secondary motion (`characters.ts:buildSanta`, `impulseSecondary`, `updateIdleBumps`); `VectorKeyframeTrack` recoil/laugh/KO (`animation.ts:SceneAnimator`); damped `Spring` wobble (`spring.ts:Spring`); multi-phase `2.5–4.0 s` easing choreography (`itemChoreography.ts:ItemChoreographyRunner`) |
| `threejs-interaction` | Throttled raycast hover + `onItemHover` CSS px tooltip + `onTargetClick` 450 ms debounce on explicit widened Santa/MYSELF/cannon hitboxes + clamped yaw/pitch look-around + zero-pass `uHoverGlow` highlight (`interaction.ts:SceneInteraction`, `computeLookOffsets`, `setHoverGlow`) |
| `threejs-shaders` | Custom GLSL dusk sky dome (`shaders.ts:createSkyDomeMaterial`), GPU falling snow `Points` (`createSnowParticlesMaterial`), `onBeforeCompile` moonlight Fresnel rim + `uHoverGlow` + `snowHash` sparkle (`injectToonRimAndSparkle`), additive heat-haze plume (`createHeatHazeMaterial`), and unified screen-FX `ShaderPass` (`ScreenFxVignetteShader`) |
| `threejs-postprocessing` | `EffectComposer` -> `RenderPass` -> half-res `UnrealBloomPass` -> `ShaderPass(ScreenFxVignetteShader)` -> `OutputPass` with per-frame `renderer.info.reset()` (`index.ts:createScene`) |

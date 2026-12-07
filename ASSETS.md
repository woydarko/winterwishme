# Winter Wish Me — 3D Assets, Scene V2 & Skill Log

Scene V2 combines **10 custom Blender 5.1 hero models** (authored via headless Python scripts under `art/blender/`, optimized with Meshopt via `@gltf-transform/cli`) with **12 CC0 background props** from Kenney's Holiday Kit and **original procedural Three.js** shaders, particles, curves, and canvas textures.

Total shipped 3D model footprint (`client/public/assets/models/`): **556.15 KB (0.543 MB)** against the **25 MB** budget.

## Dependencies

No extra runtime npm dependencies were added beyond `three` (`^0.187.0`) and `@types/three` (`^0.187.0`) already in `client/package.json`. (`@gltf-transform/cli` is invoked via `npx` at asset build time in `art/blender/build_all.ps1`.)

## Blender 5.1 Hero Models (`art/blender/`)

Rebuilt reproducibly with `& "C:/Program Files/Blender Foundation/Blender 5.1/blender.exe" --background --factory-startup --python art/blender/<script>.py` or `art/blender/build_all.ps1`.

| Model | Script | Key Techniques | Optimized Size | License |
|---|---|---|---|---|
| `table.glb` | `art/blender/table.py` | 2x wider picnic table (`2.30 m` depth), beveled timber planks, mortised A-frame legs, 8 recessed felt trays, metaball snow pillows, unified vertex-color gradient | `24.07 KB` | Original (Project) |
| `cannon.glb` | `art/blender/cannon.py` | Scalloped lathe cake-stand pedestal & platter, beveled carriage, revolved flared brass barrel & hopper, Bezier ribbon bow & twisted fuse, named `Turret`/`Barrel`/`MuzzleAnchor`/`HopperAnchor`/`FuseTip` | `64.18 KB` | Original (Project) |
| `santa.glb` | `art/blender/santa.py` | Metaball belly/head/beard/mittens, Bezier mustache/eyebrows/hat/cuffs, lathe eggnog mug, 15-bone `SantaArmature`, 9 Blender Actions (`Idle`, `SipMug`, `Hiccup`, `Laugh`, `Thinking`, `HitStagger`, `FallKO`, `Doze`, `ItemReach`), unified `SantaBody` skinned mesh | `204.14 KB` | Original (Project) |
| `mittens.glb` | `art/blender/mittens.py` | Sculpted metaball palms + separate thumbs, lathe ribbed cream cuffs, procedural knit bump texture, `Mitten_L`/`Mitten_R` + `HeldItemAnchor_*` | `24.45 KB` | Original (Project) |
| `item_goggles.glb` | `art/blender/items.py` | Bezier leather strap, revolved brass lens cups, glowing ruby dome `Lenses` | `25.11 KB` | Original (Project) |
| `item_compress.glb` | `art/blender/items.py` | Pleated metaball+displace cloth bag, lathe ruffle, Bezier red bow, embossed snowflake cross | `20.17 KB` | Original (Project) |
| `item_carrot.glb` | `art/blender/items.py` | Spiral-ridged lathe carrot split into `CarrotMain` + `CarrotTipBite` (hidden on bite), Bezier leafy crown, `MagicSparkles` | `15.54 KB` | Original (Project) |
| `item_hairdryer.glb` | `art/blender/items.py` | Lathe retro teal barrel, chrome grille, Bezier contoured handle, long curling Bezier power cord + plug, `NozzleAnchor` | `19.23 KB` | Original (Project) |
| `item_musicbox.glb` | `art/blender/items.py` | Beveled mahogany box + brass trim, pivoted `BoxLid`, pivoted `WindKey`, spinning metaball/Bezier `MusicReindeer` | `16.89 KB` | Original (Project) |
| `item_mitten.glb` | `art/blender/items.py` | Oversized quilted metaball crimson mitten + curved thumb, ribbed cream cuff, stitched snowflake motif | `12.64 KB` | Original (Project) |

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

## Measured Performance & Build Verification (Chrome 1920x1080 + 1280x960)

Measured in headless Chrome (`1920x1080`) on `client/scene-sandbox.html` with `renderer.info.autoReset = false` and `renderer.info.reset()` once per frame (counting shadow, main, bloom, vignette, and output passes):

| State | FPS (1080p) | Total GPU Draw Calls | Triangles | Geometries | Textures |
|---|---|---|---|---|---|
| Idle (`Fresh Round 6/3`) | `67 FPS` | `59 / 120` | `123.1k / 200k` | `46` | `31` |
| Full 8 Slots (`All 6 Items`) | `68 FPS` | `71 / 120` | `134.2k / 200k` | `56` | `31` |
| Hover Item (shader rim glow) | `77 FPS` | `71 / 120` | `134.2k / 200k` | `56` | `31` |
| `B05_reload` (mid-clip) | `50 FPS` | `73 / 120` | `136.7k / 200k` | `58` | `31` |

- Console errors: `0` | JS exceptions: `0` | Asset HTTP errors: `0` (only `/favicon.ico` 404).
- All 6 item animations (`1.5–2.7 s`) verified on both Player (`C_playerUseItem`) and Santa (`A03_santaUseItem`) sides, plus `C09_gogglesReveal`, `B06_eject`, `A04_santaHitRock`, and `D01_playerHitRock`, and `16:9` + `4:3` framing screenshots inspected.
- Unit tests (`cd client && npx vitest run src/scene/scene.test.ts`): `9/9` passed.
- Production Vite build (`cd client && npx vite build`, sandbox excluded in production mode):
  - `dist/index.html`: `1.07 kB` (`gzip: 0.43 kB`)
  - `dist/assets/main-*.css`: `5.90 kB` (`gzip: 2.07 kB`)
  - `dist/assets/main-*.js`: `862.03 kB` (`gzip: 226.82 kB`)
  - Total shipped 3D models (`client/public/assets/models/**`): `556.15 KB` (`0.543 MB / 25 MB`)

## Three.js Skill Mapping

| Skill | Concrete Techniques & Exact Locations (`file:function`) |
|---|---|
| `threejs-fundamentals` | WebGLRenderer setup (`ACESFilmicToneMapping`, `SRGBColorSpace`, DPR clamp, `PCFShadowMap`, `renderer.info.autoReset = false`), aspect-aware `PerspectiveCamera` (`computeBaseFov` for 16:9 and 4:3), `ResizeObserver`, and full resource `dispose()` (`client/src/scene/index.ts:createScene`) |
| `threejs-geometry` | `InstancedMesh` for 48 CC0 forest pines, 42 string-light bulbs, 32 burst chunks, and 2×8 `B05_reload` balls (`environment.ts:buildEnvironment`, `props.ts:buildProps`); `CatmullRomCurve3` + `TubeGeometry` cables & pickup/carrot spiral arcs (`environment.ts:buildEnvironment`, `itemChoreography.ts:buildPickupCurve`, `ItemChoreographyRunner.start`); `mergeColoredParts` attribute normalization (`materials.ts:mergeColoredParts`) |
| `threejs-materials` | Cohesive `MeshToonMaterial` conversion with shared 4-band `gradientMap` + selective `MeshPhysicalMaterial` clearcoat on brass/goggles lenses (`assetCatalog.ts:applyStylizedMaterials`, `materials.ts:MaterialLibrary`) |
| `threejs-lighting` | Dusk `HemisphereLight`, cold moonlight `DirectionalLight` with `1024x1024` `PCFShadowMap` shadow camera tight to clearing, selective `castShadow` budget, warm overhead & backdrop `PointLight`s with subtle flicker (`environment.ts:buildEnvironment`) |
| `threejs-textures` | `DataTexture` 4-band toon ramp, `CanvasTexture` chalk slate / North Pole sign / MYSELF badge / musical notes / swirl eyes / Zzz (`materials.ts:drawChalkSlate`, `props.ts:createMusicNoteTexture`, `characters.ts:createSwirlEyeTexture`), `SRGBColorSpace` + `anisotropy` configuration on loaded GLTF textures (`loaders.ts:AssetLoader.loadGLTF`, `loadTexture`) |
| `threejs-loaders` | `GLTFLoader` + `MeshoptDecoder` + `LoadingManager` progress hook + `SkeletonUtils.clone` for skinned `santa.glb` + parallel preload catalog with `normalizePropBounds` (`loaders.ts:AssetLoader`, `assetCatalog.ts:loadAssetCatalog`, `normalizePropBounds`) |
| `threejs-animation` | Skeletal `AnimationMixer` with `crossFadeTo` across 9 Blender actions + `AnimationUtils.makeClipAdditive` breathing layer (`characters.ts:buildSanta`), keyframed `VectorKeyframeTrack` recoil & belly laugh (`animation.ts:SceneAnimator`), damped `Spring` wobble (`spring.ts:Spring`), fallback clip timeouts (`animation.ts:SceneAnimator.play`), and `CatmullRomCurve3` pickup/use/consume choreography for all 6 items (`itemChoreography.ts:ItemChoreographyRunner`) |
| `threejs-interaction` | Throttled raycast hover + `onItemHover` CSS px tooltip hook + `onTargetClick` 450 ms debounce on explicit Santa torso/MYSELF/cannon hitboxes + clamped ±30° yaw / ±15° pitch look-around + zero-pass `uHoverGlow` highlight (`interaction.ts:SceneInteraction`, `computeLookOffsets`, `setHoverGlow`) |
| `threejs-shaders` | Custom GLSL dusk sky dome (`shaders.ts:createSkyDomeMaterial`), GPU falling snow `Points` (`createSnowParticlesMaterial`), `onBeforeCompile` moonlight Fresnel rim + `uHoverGlow` + `snowHash` sparkle (`injectToonRimAndSparkle`), additive heat-haze plume (`createHeatHazeMaterial`), and unified screen-FX `ShaderPass` (`ScreenFxVignetteShader`) |
| `threejs-postprocessing` | `EffectComposer` -> `RenderPass` -> half-res `UnrealBloomPass` -> `ShaderPass(ScreenFxVignetteShader)` -> `OutputPass` with per-frame `renderer.info.reset()` (`index.ts:createScene`) |

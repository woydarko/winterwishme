# Review: feat/scene S1–S5 (+ merge of main Revision 1)

- Reviewer: Workstream R
- Date: 2026-12-07
- Range: `61a4a94..432292e` (worktree `winterwishme-wt/scene`). Builder: Antigravity.
- Checked against: plan Workstream S, plan Revision 1 item 7, GDD §12–§13, §15.3
- **Verdict: PASS.** The branch is safe to merge for I1. Two scene follow-ups (I-1, I-2) are needed before S5 is signed off, and one interface item (I-3) is for the lead. Nothing is Critical.

## Evidence (real runs)

| Check | Result |
|---|---|
| `npm install` | OK, 0 vulnerabilities |
| `npx tsc --noEmit` | exit 0, no output |
| `npx vite build` | exit 0. `scene-*.js` **747.56 kB (gzip 191.01 kB)**, `sandbox-*.js` 3.50 kB, `main-*.js` 0.09 kB, html 0.44 + 4.14 kB. `dist/` is 746 KB in total. Warnings: chunk > 500 kB, and `__dirname` in `vite.config.ts` (that file is lead-owned) |
| `npx vitest run` | 1 file, **6/6 passed** |
| Sandbox in a browser (`vite` dev, `/scene-sandbox.html`) | Renders the dusk clearing, Santa, cannon, slate, items and tree. **0 console errors.** One warning: `PCFSoftShadowMap has been removed. Using PCFShadowMap instead.` |
| All 16 `ClipId` clicked in the sandbox | **All 16 resolved.** Wall time was about 9× the nominal duration because the pane was hidden and throttled to about 1.5 fps (see I-2) |
| All 8 `LoopId` start and stop | OK. `stop()` blends out linearly over **250 ms** (≤300 ms ✓). Fade-in is 200 ms |
| Ownership (`git diff --stat main 432292e`) | Only `ASSETS.md`, `client/scene-sandbox.html` and `client/src/scene/**` changed ✓. `types.ts` is identical to main ✓. No `public/assets` (fully procedural) |
| Reference-game check | `git grep` for the reference title, shotgun, shell, roulette, dealer, beer, cigarette, handcuff, magnifying, saw, and CC0 pack names: **no hits**. The text drawn on canvases is limited to "CANNON LOAD", "ROCK", "SNOW", "NORTH POLE 2 km", "MYSELF" and "Z". Visual style is original ✓ |

## Checklist

1. **SceneAPI contract** ✓
   - `export const createScene: CreateScene` is the frozen factory.
   - All 16 ClipIds, including `B06_eject` and `C09_gogglesReveal`, and all 8 LoopIds have dedicated cases (`animation.ts` `applyClip`/`applyLoop`).
   - `ClipOpts.n/r` drive the `B05_reload` lineup (clamped to 2..8 and 1..n-1).
   - `play()` resolves when the clip ends, and also on `dispose()`. `play()` before `mount()` resolves immediately.
   - Secret aim works: stop `B01b_wildSpin`, then `B01_aim {target}` lerps from the current spin angle. This matches the types.ts comment.
   - Durations are 0.7–2.1 s; `B04_flight` lasts 1.35 s when aimed at the player. All are within the plan's 0.6–2.5 s.
2. **Build:** see the table above.
3. **Budgets:** about 0 MB of external assets ✓ (procedural geometry, `DataTexture` and `CanvasTexture`). Triangles: 26k by static count ✓. **The draw-call claim does not hold** (I-1). 60 fps has not been verified (I-1).
4. **Ownership:** ✓
5. **Skills and licenses:**
   - All ten `threejs-*` skills are credited in `ASSETS.md` §"Three.js Skill Mapping" ✓.
   - All assets are "Original (Project)" procedural ✓.
   - Weak spot: the `threejs-loaders` credit points at `AssetLoader`, which is constructed but never used (M-1).
6. **Commercial look-alike:** none found ✓
7. **GDD §15.3:**
   - `setReducedMotion` suppresses camera shake, head-sway, fuse tremble, KO tilt and sleep sway ✓.
   - Rock and snow differ by shape and label, not only colour: icosahedron vs dodecahedron, and "ROCK"/"SNOW" icons on the slate ✓.
   - Look-around is clamped to ±30° yaw / ±15° pitch, and a unit test covers it ✓.

## Critical
None.

## Important

**I-1. The budget evidence is wrong, and the real per-frame GPU call count is above the cap.**
- The sandbox HUD shows `Calls: 1/60 | Tris: 0.0k/150k`. The cause is that `getSceneStats` (`index.ts`) reads `renderer.info.render`, and that counter is cleared on every render pass the post-processing chain (`EffectComposer`) runs. What remains is only the last fullscreen pass.
- `ASSETS.md`'s "56/60 draw calls" comes from the vitest static traversal. That count leaves out:
  - the shadow pass (26 meshes are set to `castShadow`),
  - the bloom and post-processing passes,
  - meshes that appear only during clips: `B05_reload` shows up to 15 extra meshes, because each of its 8 balls is a separate snow mesh plus a rock mesh.
- I counted real WebGL draw calls per frame by temporarily patching `drawElements`/`drawArrays`:

  | Scene state | Draw calls per frame |
  |---|---|
  | Idle | **80** |
  | All 8 item slots filled | **97** |
  | During `B05_reload` (n=8, r=7) | **~120** |

- This is harmless on desktop WebGL2. It is still over GDD §12.7's "≤60 draw calls", and the plan's S5 step "Verify 60 fps on a mid laptop" has no evidence behind it.
- **Fix (scene):**
  - Set `renderer.info.autoReset = false` and call `renderer.info.reset()` once at the start of each `tick`, so the HUD shows true per-frame numbers.
  - Make the reload lineup 2 `InstancedMesh`es (snow and rock) instead of 16 meshes.
  - Turn off `castShadow` on small props (items, reload balls, bumps).
  - Record one fps reading from a visible window (Chrome performance panel, mid laptop) in `ASSETS.md`.
- **Lead:** decide whether the GDD budget counts only scene meshes (then the scene is 56 ✓ at idle) or every GPU call per frame (then the budget needs re-baselining to about 120, or the fixes above).

**I-2. Clip promises only advance while the browser keeps drawing frames.**
- `play()` resolves only inside the frame loop's `update()`, and each step is capped at `dt ≤ 0.1 s`.
- In a background tab the browser stops drawing frames, so every pending `play()` hangs until the tab is visible again.
- Below 10 fps, clips run in slow motion. I saw about 9× wall time in the hidden pane.
- Players tab away during 20 s chain waits, so this will happen.
- **Fix (scene, ~5 lines):** in `play()`, also start a fallback timer `setTimeout(resolve, duration*1000 + 250)`. Resolving twice is harmless.
- **Director contract (C2):** never gate a chain transaction (sending `resolve` or the next action) on a scene promise. Gate only visuals.

**I-3. There is no hover event for item tooltips.** (GDD §15.1: "hover = tooltip")
- The scene already raycasts hovered items (`interaction.ts` `handlePointerMove` → `setItemHighlight`), but `SceneAPI` has no hook for the client to place the HTML tooltip.
- **Fix (lead-owned types):** add `onItemHover(cb: (side: Side, slot: number, screen: {x:number,y:number}) | null => void)` to `SceneAPI`. After that, wiring it up is a one-line change in `interaction.ts`.

## Minor

- **M-1** `loaders.ts` `AssetLoader` is created and disposed but never loads anything. It pulls `GLTFLoader` into the 747 kB chunk only to satisfy a skill credit. Delete it, or use it for one real asset. Either way, keep the `ASSETS.md` credit honest.
- **M-2** `PCFSoftShadowMap` was removed in three r187 (console warning). Use `THREE.PCFShadowMap` (`index.ts:80`).
- **M-3** `setTable()` before `mount()` is silently dropped (`index.ts:211`). Cache the last state and apply it in `mount`. Today `main.ts` awaits `mount` first, so this is latent.
- **M-4** Director ordering needs writing down for C2. `A04_santaHitRock` pops the springs of whatever bumps are already visible at t≈0.28. So call `setTable` with the new bump count **just before** `A04`/`D01`, not after, or the new bump will appear without the BONK.
- **M-5** Clicking Santa's body fires at Santa straight away (`interaction.ts:225`). The GDD allows this (§15.1), but the hitbox is large and the mouse is always over the scene for look-around. C2 should either accept target clicks only on `AWAIT_PLAYER`, or use a click-to-aim (`B01_aim` preview) and a second click to confirm.
- **M-6** Per-frame allocations inside loops (`new THREE.Vector3(...)` in `C07`/`C08`/`C_playerUseItem` lerps and in burst spawns) cause GC churn. Hoist them to module scratch vectors. Low priority.
- **M-7** In the first-person framing, the cannon hopper hides Santa's belly and his left-arm item area (screenshot). The `A03_santaUseItem` "tells" (GDD §7.3) could be hard to read. Consider lowering the cannon or the camera a little, or raising Santa's held-item anchor.
- **M-8** `vite.config.ts` (lead-owned) ships `scene-sandbox.html` in the production `dist/`, and it uses `__dirname`, which Vite 8 warns about. Exclude the sandbox from production builds and switch to `import.meta.dirname`.
- **M-9** `scene.test.ts`'s budget test passes by construction, because it skips hidden clip meshes and every render pass. Once I-1 is done, either rename it "static mesh budget" or extend it to show the reload lineup.

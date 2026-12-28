# PromptRig3D – Session Handoff

## Quick-Start for New Chat
Paste this into a new chat to resume immediately:
> `Les HANDOFF.md og ROADMAP.md så vi kan fortsette arbeidet med PromptRig3D.`

## Current Status (2026-12-28)
- **App Version:** `v1.0.3` (commit `887161f`, tag `v1.0.3` pushed to `origin`). GitHub Actions (`.github/workflows/release.yml`) builds and auto-publishes the Windows installer directly as **Latest**.
- **GitHub Repository:** `https://github.com/havardhogden-cmd/PromtRig3D.git` *(exact spelling: `PromtRig3D`, missing the second `p`)*.
- **Build & Tests:** `npm run typecheck`, `npm test` (**36/36** passing across 7 files), and `npm run build` are all green.
- **Live UniRig Verification:** `patchComfyEnvMetadataIfNeeded()` was verified live against the user's installed engine and recovered **16/16** nodes (`MIAAutoRig`, `MIALoadModel`, `UniRigAutoRig`, `UniRigPreviewRiggedMesh`, etc.) despite `comfy-env`'s teardown exit code `1`.

## Release & Git Workflow
- **Commit Author Convention** *(no global git user configured)*:
  ```powershell
  git -c user.name="PromptRig3D" -c user.email="local@promptrig3d.dev" commit -m "..."
  ```
- **Publishing a New Release (`v1.0.x`):**
  1. Bump `version` in `package.json`.
  2. Run `npm run typecheck`, `npm test`, and `npm run build`.
  3. Commit, run `git tag v1.0.x`, and run `git push origin main v1.0.x`.
  4. GitHub Actions automatically builds NSIS + Portable `.exe` and publishes directly as **Latest** (no manual Draft click needed thanks to `"releaseType": "release"`).
- **Docs-Only Updates:** Commit and push to `main` *without* a tag so Actions does not trigger a redundant installer build.

## Environment & Architecture Facts
- **Dev Workspace:** `c:\VSProjects\Antigravity\3dGameArtist` *(contains gitignored `local-3d-engine/`).*
- **User's Installed App:** `C:\Program Files\PromptRig3D\PromptRig3D.exe` (engine at `C:\Users\havar\AppData\Roaming\promptrig3d\local-3d-engine`).
- **Colleague Lars's Installed Engine:** `C:\Users\lars\AppData\Local\Programs\PromptRig3D\local-3d-engine`.
- **Active 100% Local AI Stack:**
  - `Z-Image-Turbo` (Step 1 front + automatic matching back view, toggleable in *Advanced*)
  - `BiRefNet` (AI background cutout)
  - `Pixal3D INT8` (primary 3D mesh + 2K/4K PBR — **do NOT delete `mesh-pixal3d` or shared VAEs**)
  - Optional `Direct3D-V3 1.1 INT8` (geometry refiner)
  - `ComfyUI-UniRig` (`MIA` + `UniRig` auto-rigging)
  - *`TRELLIS.2` was intentionally removed.*

## Key Technical Gotchas Already Solved (Do Not Regress)
- **`comfy-env 0.4.1` `0xC0000005` teardown crash discarding UniRig nodes:** `bpy`/`torch` crashes during process teardown *after* `pickle.dump` writes all 16 nodes. `patchComfyEnvMetadataIfNeeded()` in `electron/local3DEngineManager.ts` recovers and caches the valid payload automatically on startup and after pack install.
- **Pixelated / disco-ball shading on rigged `MIA` FBX meshes:** `smoothSplitVertexNormals(geom)` in `src/utils/glbImporter.ts` recomputes area-weighted smooth normals across welded 3D positions without altering vertex order, UVs, bones, or skin weights. Never force fake-index `computeTangents()` on non-indexed FBX meshes.
- **`0 tris` / invisible GLB after import:** `pushHistory()` must run atomically with committing `nodes` *before* `pruneExternalGeometries` in `src/store/useEditorStore.ts`.
- **Rigged `.GLB` export crash (`isBone`):** Detach `SkeletonHelper` and viewport helpers before `SkeletonUtils.clone()` in `src/utils/exportUtils.ts` and reattach in `finally`.
- **Floating side triangle shards:** `RemeshMesh` `drop_small_components` is raised to `0.05` in `src/utils/comfyUIClient.ts`.
- **ANSI-clean Copyable Logs:** `SettingsModal.tsx` (`v1.0.2+`) includes **«Kopier logg»**, `select-text`, ANSI escape stripping, and 200-line history.
- **Splash Auto-Update Banner:** `StartupSplash.tsx` (`v1.0.3+`) displays live update download progress (`app:updateStatus` IPC) for `v1.0.4+` updates.

## Next Priorities for Next Session
1. Confirm **`v1.0.3` auto-update + `UniRig`/`MIA` rigging** works on both the user's and Lars's PCs (and verify **«Kopier logg»** + 16/16 loaded nodes).
2. Replace `git clone` with a **GitHub `.zip` download** for `ComfyUI-UniRig` so new users do not need Git for Windows.
3. **3D Quality Polish:**
   - Rigged foot grounding & heel angle (`Y = 0`).
   - Residual orange-peel / back-side texture polish (`BakeTextureFromViews` or multi-view Pixal3D).
   - Eye-socket lighting / front-lit prompt tuning in Step 1/2.
   - Remove leftover `"TRELLIS.2"` copy in Step 2's `StepGuideCard`.
   - Optional default `180 cm` character scale on import and optional `--disable-dynamic-vram` toggle in Settings.

## User Preferences
- Respond concisely in **Norwegian** with clickable `file://` links for referenced files.
- Never claim a command, build, push, or app launch succeeded until verified with exit code `0`.

# PromptRig3D – Session Handoff

## Quick-Start for New Chat
Paste this into a new chat to resume immediately:
> `Les HANDOFF.md og ROADMAP.md så vi kan fortsette arbeidet med PromptRig3D.`

## Current Status (2026-12-31)
- **App Version:** `v1.0.7` (commit `487fa67`, tag `v1.0.7` pushed to `origin` for GitHub Actions auto-build & **Latest** release). Includes the **Game / Crowd (17-bone)** Unity Humanoid skeleton preset with extended arms/hand finger coverage, 1-click rig optimization, and upgraded live progress + completion summary UI across Steps 2–5.
- **GitHub Repository:** `https://github.com/havardhogden-cmd/PromtRig3D.git` *(exact spelling: `PromtRig3D`, missing the second `p`)*.
- **Build & Tests:** `npm run typecheck`, `npm test` (**39/39** passing across 8 files), and `npm run build` are all green.
- **Live Verification:** Verified locally in Electron (`npx electron .`): 17-bone Game/Crowd rig preset, 1-click rig optimization, and upgraded live/completed progress UI. Installed Windows app previously verified live on `v1.0.4 → v1.0.6` auto-update, auto-restart, embedded icon, Amiga splash cube, 16/16 UniRig/MIA nodes, and end-to-end MIA rigging.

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
- **`UniRigLoadMesh: Value not in list` rejecting newly uploaded `.glb` files:** Upstream `ComfyUI-UniRig/nodes/mesh_io.py` defines `file_path` as `io.Combo.Input(options=mesh_files)`, which `comfy-env` freezes at first-scan time to the 5 sample meshes. `patchUniRigLoadMeshIfNeeded()` in `electron/local3DEngineManager.ts` automatically patches it to `io.String.Input("file_path", default="")` (invalidating `comfy-env`'s mtime cache automatically) on startup and pack install.
- **Per-user NSIS updates wiping AI models (`%LOCALAPPDATA%\Programs\PromptRig3D\local-3d-engine`):** `getDefaultLocal3DDir()` in `electron/local3DEngineManager.ts` now ALWAYS stores `local-3d-engine` in `%APPDATA%\promptrig3d\local-3d-engine` for packaged NSIS installs (and auto-migrates any legacy sibling folder), reserving sibling storage strictly for dev mode and true Portable `.exe` (`PORTABLE_EXECUTABLE_DIR`).
- **Clean NSIS uninstall without touching user projects:** `build/installer.nsh` (`customUnInstall` guarded by `${ifNot} ${isUpdated}`) deletes `$APPDATA\promptrig3d` and `$LOCALAPPDATA\promptrig3d-updater` on genuine uninstall only, preserves models on updates, and never touches user project folders.
- **Seamless Auto-Update + Auto-Restart:** `electron/main.ts` uses `autoUpdater.checkForUpdates()` + stops ComfyUI and calls `autoUpdater.quitAndInstall(true, true)` automatically after `update-downloaded`; `src/App.tsx` keeps `StartupSplash` visible while `isUpdating` is true.
- **Embedded Windows App Icon on CI:** `.github/workflows/release.yml` passes `--config.win.signAndEditExecutable=true` (full `--config` flag required for PowerShell; `-c.` fails in PowerShell!) and `package.json` sets NSIS `installerIcon`/`uninstallerIcon`/`installerHeaderIcon` to `build/icon.ico` while keeping local `signAndEditExecutable: false`.
- **Pixelated / disco-ball shading on rigged `MIA` FBX meshes:** `smoothSplitVertexNormals(geom)` in `src/utils/glbImporter.ts` recomputes area-weighted smooth normals across welded 3D positions without altering vertex order, UVs, bones, or skin weights. Never force fake-index `computeTangents()` on non-indexed FBX meshes.
- **`0 tris` / invisible GLB after import:** `pushHistory()` must run atomically with committing `nodes` *before* `pruneExternalGeometries` in `src/store/useEditorStore.ts`.
- **Rigged `.GLB` export crash (`isBone`):** Detach `SkeletonHelper` and viewport helpers before `SkeletonUtils.clone()` in `src/utils/exportUtils.ts` and reattach in `finally`.
- **Floating side triangle shards:** `RemeshMesh` `drop_small_components` is raised to `0.05` in `src/utils/comfyUIClient.ts`.
- **ANSI-clean Copyable Logs:** `SettingsModal.tsx` (`v1.0.2+`) includes **«Kopier logg»**, `select-text`, ANSI escape stripping, and 200-line history.
- **Amiga Demoscene Splash Screen & Auto-Update Banner:** `StartupSplash.tsx` (`v1.0.6+`) features a 3-axis (`X`/`Y`/`Z`) tumbling glass cube around a centered upright logo and holds open with live progress during auto-updates.
- **Game / Crowd 17-Bone Skeleton Optimizer (`v1.0.7+`):** `optimizeHumanoidSkeleton()` in `src/utils/skeletonOptimizer.ts` reduces 22-bone (or 52-bone) Mixamo/MIA rigs to 17 Unity Humanoid-compatible bones, merges weights into kept ancestors, extends `LeftHand`/`RightHand` over finger vertices, and recomputes `boneInverses` with zero rest-pose distortion. When optimizing an already-loaded rig in `useEditorStore.ts`, `moveRiggedSceneKey()` moves the cache entry to a fresh `riggedSceneId` without disposing the scene so `SceneNodeRenderer`'s `SkeletonHelper` rebuilds cleanly.

## Next Priorities for Next Session
1. Confirm **`v1.0.7` auto-update + 17-bone Game/Crowd rig + extended finger coverage** on colleague Lars's PC *(tip for Lars if updating from v1.0.3: move `C:\Users\lars\AppData\Local\Programs\PromptRig3D\local-3d-engine` to `C:\Users\lars\AppData\Roaming\promptrig3d\local-3d-engine` once so he skips re-downloading models; after v1.0.6+ it will never happen again)*.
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

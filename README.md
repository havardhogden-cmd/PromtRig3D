# PromptRig3D

**PromptRig3D** is a **100% local AI 3D asset studio** for Windows (Electron + React + TypeScript + Three.js), built for game developers and beginners creating game-ready and Blender-ready 3D assets directly on their own GPU — powered solely by local **ComfyUI**.

## Architecture & Hardware Target
- **Target Hardware:** Optimized for **NVIDIA RTX 4070 / 4070 Ti (12 GB VRAM)** using INT8/FP8 models in local **ComfyUI** (zero cloud APIs).
- **Lifecycle & VRAM:** ComfyUI auto-starts behind an animated **Startup Splash Screen** (preloading Settings, model packs, and storage info while the GPU engine initializes) and stops cleanly on exit. Only one GPU job runs at a time, with `POST /free` VRAM clearing and live VRAM monitoring in the bottom status bar.
- **Self-Contained Project Folders:** Every project lives in a chosen folder on disk (`project.prig.json`, `concepts/`, `models/`, `exports/`). Reopening a project auto-reloads both `concepts/` images and the saved `.glb` from `models/`.
- **Engine Storage & Pack Manager:** Installed NSIS builds store `local-3d-engine/` safely in `%APPDATA%\promptrig3d\local-3d-engine` so auto-updates never wipe downloaded AI models (Portable `.exe` and dev builds store it alongside the app). Settings lists only real, installable packs grouped into `REQUIRED` / `RECOMMENDED & OPTIONAL`, with live GB totals and one-click **Uninstall All**.
- **Windows Installer, Auto-Updates & Clean Uninstall:** Packaged NSIS + Portable releases use `electron-updater` against GitHub Releases with an embedded app icon (`build/icon.ico`), live download progress on the Amiga-style 3D `StartupSplash`, and automatic silent install & relaunch when an update finishes. Genuine Windows uninstalls cleanly remove `%APPDATA%\promptrig3d` (ComfyUI + models) while leaving user project folders untouched. Settings also includes in-app **Uninstall App** (`Avinstaller app`), **Uninstall All Packs**, and selectable ANSI-clean ComfyUI logs with 1-click **Copy Log**.

## 5-Step Guided Local Studio Pipeline
Every step includes a live **EN / NO** **StepGuideCard**, live completion checkmarks in `PipelineBar`, and a beginner 1-click **"What are you making?"** selector (`Character`, `Hero/Boss`, `Prop/Item`, `Creature`):

1. **2D Concept (Full-Viewport 2D Canvas + Edit Chat)**
   - Optional local **Z-Image-Turbo** text-to-image + img2img Edit Chat (English prompts), with automatic **Front + matching Back view** generation saved to `concepts/` (toggleable in *Advanced*).
   - **Style selector** (`realistic` default, `dark`, `stylized`, `raw`) and **Pose selector** (**`a-pose` default** for clean separated shoulders/armpits, `t-pose`, `free`).
   - **BiRefNet AI Background Removal** (`~0.44 GB`, native ComfyUI nodes).
   - Drag & drop, `Ctrl+V`, *BiRefNet Cutout*, *Import*, *Clear*, and version history strip.
2. **3D Mesh & Refiners (Official Comfy-Org Pixal3D INT8 + optional Direct3D-V3 1.1)**
   - **Pixal3D INT8** (primary model, pixel-aligned faces/clothing, full 2K/4K PBR textures).
   - Official Comfy-Org pipeline: `CFGOverride` + `RescaleCFG` + `ModelSamplingSD3` → Structure / Shape / Upsample → **Watertight Solid `RemeshMesh` (`512` / `768`, Taubin `smooth_iters: 5`)** → `DecimateMesh(midpoint)` → `MeshSmoothNormals(180°)`.
   - **Full 2048px / 4096px PBR UV Bake:** `UnwrapMesh` → `BakeTextureFromVoxel` (Albedo + ORM Metallic/Roughness) + `BakeNormalMapFromMesh` + `BakeAmbientOcclusion` (baked from smoothed solid remesh) → `ApplyTextureToMesh` → `SaveGLB`.
   - Optional **Direct3D-V3 1.1 INT8** refiner (`512³` / `1024³`, zero custom nodes).
   - All imported and generated `.glb` meshes are automatically centered (`X/Z = 0`) and grounded at **`Y = 0`** (`box.min.y = 0`).
   - Seed control (Random / Fixed / Lock last seed) in *Advanced*, live step progress log, and a **Saved Versions (`models/*.glb`)** switcher.
3. **Topology, Scale & Export**
   - **Game-Readiness Inspector:** Triangles, vertices, poly-tier badge (`MOBILE ≤25k`, `GAME ≤80k`, `HERO ≤250k`, `HIGH >250k`), and status checks for UVs, Normals, Tangents, Albedo, Normal Map, Rough/Metal, AO, and `Grounded (Y=0)`.
   - **Inspector Real-World Scale:** Bounding-box dimensions in `m` and `cm` plus 1-click height presets (`Prop 0.5m`, `Weapon 1.1m`, `Human 1.8m`, `Boss 2.2m`, `Giant 2.8m`).
   - **LOD / Decimate Optimizer:** Runs native ComfyUI `WeldVertices` → optional `FillHoles` → `DecimateMesh` → `MeshSmoothNormals` and saves a separate **geometry-only** `lod_*.glb` copy (original full-PBR `.glb` stays untouched, with a 1-click return button).
   - **Export Formats:** **`.GLB` (Recommended — full PBR, skeleton & animations)** for Blender, Unity, Godot, and Unreal. Legacy ASCII `.FBX` and `.OBJ` are available for geometry-only workflows with clear in-app limitations notes.
4. **Auto-Rigging (UniRig / MIA + Mixamo Bridge)**
   - Optional **experimental** `ComfyUI-UniRig` custom-node pack (supports **MIA** for humanoids with `no_fingers` ON by default, and **UniRig** for creatures). Requires Git, `install.py` dependencies, and a ComfyUI restart. Automatically patches `comfy-env 0.4.1` metadata recovery on Windows so teardown crashes (`0xC0000005`) do not drop loaded nodes.
   - Live `/object_info` verification: Step 4 only shows ready when the nodes are actually loaded in ComfyUI — otherwise displays `Nodes missing in ComfyUI` + **Restart ComfyUI**.
   - **Built-in Mixamo Bridge:** 1-click *Export .GLB* → Mixamo.com → *Import Rig* right back into the viewport.
5. **Animation & Live Preview** *(Coming Soon — the step is disabled in the pipeline bar)*
   - AI text-to-animation (`ComfyUI-HyMotion`, **HY-Motion 1.0 Lite**) is not yet installable; the pack is marked `COMING SOON` in Settings. Planned presets: `Idle`, `Walk`, `Run`, `Attack`, `Jump`, `Wave`.
   - Built-in **3D Rig & Animation Player** (`SkeletonHelper` bones toggle, Play/Pause, Restart, Clip selector, Speed `0.5x / 1x / 1.5x`).
   - Final `.GLB` export preserves skeletons, skin weights, PBR maps, and animation clips.

## 3D Viewport Tools
- Floating **Shading & Camera Bar**: `PBR | Clay | Albedo | Normal | Wire`, `Focus (F)`, `Front (1)`, `Side (3)`, `Top (7)`, and `LMB Orbit / Blender MMB` toggle.
- 1.80 m human scale reference silhouette, transform gizmo (`W/E/R`), grid toggle, and WebGL context-lost recovery.

## Commands
```bash
npm run electron:dev    # Start Vite + Electron in dev mode
npm run typecheck       # TypeScript check
npm test                # Run Vitest unit tests
npm run build           # Build TypeScript, Vite, and Electron
npm run electron:start  # Build and launch Electron locally
npm run dist:win        # Package Windows .exe (portable + NSIS) in release/
```

See [ROADMAP.md](./ROADMAP.md) for development status and next steps, and [HANDOFF.md](./HANDOFF.md) for a fresh-chat handoff summary.

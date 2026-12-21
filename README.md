# PromptRig3D

**PromptRig3D** is a **100% local AI 3D asset studio** for Windows (Electron + React + TypeScript + Three.js), built for game developers and 3D artists creating game-ready and Blender-ready 3D assets directly on their own GPU — with no cloud APIs or Ollama required.

## Vision & Hardware Target
- **Target Hardware:** Optimized for local GPU workflows on **NVIDIA RTX 4070 / 4070 Ti (12 GB VRAM)** using **ComfyUI** (plus optional local **Effigy**).
- **100% Local Pipeline:** Cloud AI providers (DeepSeek, Gemini, Puter.js, OpenRouter, NVIDIA NIM, Pollinations, Zhipu) and Ollama have been removed. ComfyUI auto-starts in the background when the app opens (if installed) and stops cleanly on exit.
- **Real Project Folders:** Creating a project requires choosing a folder on disk (`project.prig.json`, with a configurable **Default Projects Folder** in Settings), automatically saving `concepts/*_raw.png`, `concepts/*_cutout.png`, `models/*.glb`, and `exports/`. Reopening a project auto-reloads the saved `.glb` from `models/`. Deleting a project permanently deletes its entire folder after confirmation.
- **Portable App-Folder Engine & Pack Manager:** Fresh writable installs store `local-3d-engine/` next to the app (while preserving existing `AppData/Roaming/promptrig3d/local-3d-engine` installs). Settings groups packs into `REQUIRED` / `RECOMMENDED` / `OPTIONAL` / `COMING SOON` with checkboxes, live total GB, batch install, and shared-VAE uninstall protection between **Pixal3D** and **TRELLIS.2**. Every pack can be removed individually or wiped completely via **Uninstall All**.

## 5-Step Guided Local Studio Pipeline
Every step includes a live **EN / NO** translated **StepGuideCard** (flag toggle in the toolbar), live completion checkmarks in `PipelineBar`, and collapsible *Advanced* settings:

1. **2D Concept (Full-Viewport 2D Canvas + Edit Chat)**
   - Optional local **Z-Image-Turbo** text-to-image + **img2img Edit Chat** (`buildZImageEditWorkflow`, `basePromptMemory`, `denoise: 0.80` / `0.90` on pose change) with an English-only prompt notice (or Settings install link when not installed).
   - **Style selector** (`realistic` default, `dark`, `stylized`, `raw`) and **Pose selector** (`t-pose` default, `a-pose`, `free`).
   - **Official BiRefNet AI Background Removal** (`Comfy-Org/BiRefNet`, ~0.44 GB, native ComfyUI nodes) for clean cutouts without eating shiny armor or leaving floor shadows/leg gaps.
   - Full-viewport `Concept2DViewport` with drag & drop, `Ctrl+V`, *Remove BG*, *Import*, *Clear*, and version strip.
2. **3D Mesh & Refiners (Official Comfy-Org Pixal3D / TRELLIS.2 Pipeline + Direct3D-V3 1.1)**
   - **Auto Cutout & Exact Framing:** Native **BiRefNet** `RemoveBackground` → `ImageCropToMask(1024, 1024, pad_factor: 1.1, background: '#000000')` on opaque images, and matching `paddingRatio: 0.0455` canvas framing for transparent cutouts.
   - **Base Mesh (Pixal3D Default / TRELLIS.2 Optional):** Matches official **Comfy-Org** `3d_pixal3d_trellis2_image_to_model.json`:
     - `CFGOverride(1.0, 0.667, 1.0)` → `RescaleCFG(0.7)` → `ModelSamplingSD3(shift: 5.0)` → Structure `KSampler` (`steps: 12, cfg: 7.5, euler, normal`) → `VaeDecodeStructureTrellis2('32')`
     - `CFGOverride(1.0, 0.769, 1.0)` → `RescaleCFG(0.5)` → Shape `KSampler` (`steps: 20–44, cfg: 7.5, euler, normal`)
     - `Trellis2UpsampleStage(1024)` → Upsample `KSampler` (`steps: 12, cfg: 7.5, euler, simple`) *(for Game & Hero presets)*
     - **`RemeshMesh(resolution: 512 | 768, sign_mode: 'solid', fill: 20.0, smooth_iters: 2 | 4)`** → removes double shells, normalizes non-manifold voxel soup, and smooths Dual Contouring ridges *before* decimation.
     - `DecimateMesh(midpoint)` (`50k` Fast / `120k` Game / `500k` Hero, customizable in *Advanced*) → `MeshSmoothNormals(180°)`
     - **Texture `KSampler` (`steps: 12, cfg: 1.0, euler, normal`)** → `VaeDecodeTextureTrellis`
     - **Full 2048px / 4096px PBR UV Bake (Default ON, Hero auto-sets 4K):** `UnwrapMesh(pec)` → `BakeTextureFromVoxel` + `BakeNormalMapFromMesh` + `BakeAmbientOcclusion(1024, 64)` → `ApplyTextureToMesh(base_color + ORM + normal_map + tangents)` → `MeshSmoothNormals(180°)` → `SaveGLB`
   - **Live Progress & AI Activity Log:** Shows real-time ComfyUI step progress and timestamped node status inside Step 2.
   - **GLB Rendering Fixes:** Preserves `flipY = false` for glTF textures, deduplicates packed ORM PNG textures (`WeakMap`), extracts & renders `map`, `roughnessMap`, `metalnessMap`, `normalMap`, and `aoMap` (`channel = 0`), disables `vertexColors` when `colorMap` is present, and auto-computes vertex normals if missing.
   - **Direct3D-V3 1.1 INT8 Refiner (Optional Pack):** Native `Comfy-Org/Direct3D-v3` (`512` + `1024` INT8, ~4.5 GB) with both standalone geometry-only refine (`Load3DAdvanced` → `Get3DComponents` → `Direct3DV3Conditioning` + `MeshSmoothNormals(180°)`) and optional inline refine (default OFF; best for grey-clay / hard-surface inputs).
   - **Geometry Refiner (Hi3D v1.0 / Sparc3D):** `buildHi3DRefineWorkflow` *(Coming Soon — pending custom nodes)*.
3. **Topology & Export** – Scene triangle/mesh summary, wireframe inspection, and `.GLB` / `.OBJ (Quads)` / `.FBX` export.
4. **Rigging** – Automatic skeleton and skinning via **MIA (Make It Animatable)** *(pending custom nodes & weights)*.
5. **Animation & Export** – Text-to-animation via **HY-Motion 1.0 Lite** *(pending custom nodes & weights)* + `.FBX` export.

## Commands
```bash
# Start dev server (Vite + Electron)
npm run electron:dev

# Build TypeScript, Vite, and Electron
npm run build

# Build and launch Electron locally
npm run electron:start

# Package standalone Windows .exe (portable + NSIS) in release/
npm run dist:win
```

See [ROADMAP.md](./ROADMAP.md) for detailed status and next steps.

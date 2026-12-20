# PromptRig3D

**PromptRig3D** is a **100% local AI 3D asset studio** for Windows (Electron + React + TypeScript + Three.js), built for game developers and 3D artists creating game-ready and Blender-ready 3D assets directly on their own GPU — with no cloud APIs or Ollama required.

## Vision & Hardware Target
- **Target Hardware:** Optimized for local GPU workflows on **NVIDIA RTX 4070 / 4070 Ti (12 GB VRAM)** using **ComfyUI** (plus optional local **Effigy**).
- **100% Local Pipeline:** Cloud AI providers (DeepSeek, Gemini, Puter.js, OpenRouter, NVIDIA NIM, Pollinations, Zhipu) and Ollama have been removed. ComfyUI auto-starts in the background when the app opens (if installed) and stops cleanly on exit.
- **Real Project Folders:** Creating a project requires choosing a folder on disk (`project.prig.json`), with automatic saving of `concepts/*_raw.png`, `concepts/*_cutout.png`, and `models/*.glb`. Deleting a project permanently deletes its entire folder after confirmation.
- **Clean Uninstall:** Every on-demand model pack (including `BiRefNet` and `Hi3D v1.0`) can be removed individually or wiped completely via **Uninstall All** in Settings.

## 5-Step Guided Local Studio Pipeline
Every step includes an English **StepGuideCard**, live completion checkmarks in `PipelineBar`, and collapsible *Advanced* settings:

1. **2D Concept (Full-Viewport 2D Canvas + Edit Chat)**
   - Local **Z-Image-Turbo** text-to-image + **img2img Edit Chat** (`buildZImageEditWorkflow`, default `denoise: 0.68`) to iterate on the same image before 3D.
   - Built-in game-asset prompt rules (rich vibrant PBR colors, neutral light-gray studio backdrop, negative rules blocking white clay renders, floor planes, shadows, and cropped limbs).
   - **Official BiRefNet AI Background Removal** (`Comfy-Org/BiRefNet`, ~0.44 GB, native ComfyUI nodes) for clean cutouts without eating shiny armor or leaving floor shadows/leg gaps.
   - Full-viewport `Concept2DViewport` with drag & drop, `Ctrl+V`, *Remove BG*, *Import*, *Clear*, and version strip.
2. **3D Mesh & Refiners (Official Comfy-Org TRELLIS.2 Pipeline + Direct3D-V3 1.1 Builder)**
   - **Auto Cutout in ComfyUI:** Native **BiRefNet** `RemoveBackground` → `ImageCropToMask(1024, 1024, pad_factor: 1.1, background: '#000000')` runs automatically on opaque imported images so gray skin/metallic armor is never nibbled by flood-fill.
   - **Base Mesh (Trellis 2):** Exact official **Comfy-Org** `3d_pixal3d_trellis2_image_to_model.json` pipeline:
     - `ModelSamplingSD3(shift: 5.0)` → Structure `KSampler` (`steps: 12, cfg: 7.5, euler, normal`) → `VaeDecodeStructureTrellis2('32')`
     - `RescaleCFG(multiplier: 0.5)` → Shape `KSampler` (`steps: 20, cfg: 7.5, euler, normal`)
     - `Trellis2UpsampleStage(1024)` → Upsample `KSampler` (`steps: 12, cfg: 7.5, euler, simple`) *(for Game & Hero presets)*
     - **`RemeshMesh(resolution: 512 | 768, sign_mode: 'solid', fill: 20.0)`** → removes double shells and normalizes non-manifold voxel soup *before* decimation (prevents missing limbs/holes!).
     - `DecimateMesh(midpoint)` (`50k` Fast / `120k` Game / `500k` Hero, customizable in *Advanced*) → `MeshSmoothNormals(180°)`
     - **Texture `KSampler` (`steps: 12, cfg: 1.0, euler, normal`)** → `VaeDecodeTextureTrellis`
     - **Full 2048px PBR UV Bake (Default ON):** `UnwrapMesh(pec, 2048, padding: 1)` → `BakeTextureFromVoxel(2048, reference_mesh)` + **`BakeNormalMapFromMesh(2048, 0.05, true)`** + **`BakeAmbientOcclusion(1024, 64)`** → `ApplyTextureToMesh(base_color + ORM + normal_map + tangents)` → `MeshSmoothNormals(180°)` → `SaveGLB` *(or optional fast vertex-color `PaintMesh` fallback)*
   - **GLB Rendering Fixes:** Preserves `flipY = false` for glTF textures, extracts & renders `map`, `roughnessMap`, `metalnessMap`, `normalMap`, and `aoMap` (`channel = 0`), uses `DoubleSide` on external GLB meshes, and auto-computes vertex normals if missing.
   - **Direct3D-V3 1.1 Refiner Builder:** `buildDirect3DV3Workflow` wired against ComfyUI's built-in `nodes_direct3d_v3.py` (`512` / `1024` / `1536` cascade + grey-clay reference image input; weights pending install).
   - **Geometry Refiner (Hi3D v1.0 / Sparc3D):** `buildHi3DRefineWorkflow` (`1024³ · fp8` default / `512³ · fp16` safe; `1536³` blocked for 12 GB GPUs) + verified HuggingFace download manifest (`hi3d-official/Hi3Dv1.0`).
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

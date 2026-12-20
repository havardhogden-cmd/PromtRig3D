# PromptRig3D – Architecture & Phase Roadmap

## Hardware Target & Architecture
- **Primary GPU Profile:** 12 GB VRAM (**RTX 4070 / 4070 Ti**).
- **100% Local Stack:** Exclusively local **ComfyUI** (with optional local **Effigy**). All cloud providers and **Ollama** have been removed.
- **Lifecycle & VRAM Discipline:** ComfyUI auto-starts silently in the background when the app opens (if installed) and stops on `before-quit`. Only one GPU job runs at a time, with automatic `POST /free` VRAM clearing between jobs and live VRAM status in the bottom `StatusBar`.
- **Storage & Uninstall:** Every project requires a real folder on disk (`project.prig.json`, `concepts/`, `models/`). Deleting a project permanently deletes its folder with a confirmation warning. Every model pack can be uninstalled individually or wiped via **Uninstall All** in Settings.

---

## Completed
- [x] **100% Local Cleanup:** Removed all cloud providers (DeepSeek, Gemini, Puter.js, OpenRouter, NVIDIA NIM, Pollinations, Zhipu) and Ollama across `types/`, `store/`, `utils/`, and UI components.
- [x] **Real Project Folders & Auto-Save:** Required folder selection in `ProjectHub`, auto-saves `project.prig.json`, `concepts/*_raw.png`, `concepts/*_cutout.png`, and `models/*.glb`, open-folder shortcut, permanent folder deletion with warning, and legacy `v1` project cache cleanup.
- [x] **Guided English UI & Full-Viewport 2D Switcher:**
  - `StepGuideCard` on every step, live checkmarks in `PipelineBar`, collapsible *Advanced* sections.
  - Full-viewport `Concept2DViewport` on Step 1 (with drag & drop, `Ctrl+V`, *Remove BG*, *Import*, *Clear*, version strip) and full 3D viewport + Outliner/Inspector on Steps 2–5.
- [x] **Step 1 – 2D Concept Chat & Official BiRefNet Cutout:**
  - `Z-Image-Turbo` text-to-image + **img2img Edit Chat** (`buildZImageEditWorkflow`, default `denoise: 0.68`) with rich-color PBR rules and neutral light-gray studio backdrop (fixed white-clay bleed).
  - Official **BiRefNet** (`Comfy-Org/BiRefNet/resolve/main/background_removal/birefnet.safetensors`, ~0.44 GB) using native ComfyUI nodes (`LoadBackgroundRemovalModel` → `RemoveBackground` → `InvertMask` → `JoinImageWithAlpha`). Verified crisp cutouts with zero armor holes and zero floor shadows.
  - Safe non-destructive canvas fallback + official TRELLIS.2 neutral gray (`#808080`) padding in `prepareReferenceImageFor3D`.
- [x] **Step 2 – Official Comfy-Org TRELLIS.2 Pipeline:**
  - Rebuilt `buildImageTo3DWorkflow` to match `Comfy-Org/workflow_templates/templates/3d_pixal3d_trellis2_image_to_model.json`:
    - `ModelSamplingSD3(5.0)` → Structure `KSampler(12, cfg: 7.5, euler, normal)` → `VaeDecodeStructureTrellis2('32')`
    - `RescaleCFG(0.5)` → Shape `KSampler(20, cfg: 7.5, euler, normal)`
    - `Trellis2UpsampleStage(1024)` → Upsample `KSampler(12, cfg: 7.5, euler, simple)`
    - `DecimateMesh(midpoint)` (`25k` / `80k` / `150k`) → `MeshSmoothNormals(180°)`
    - Fixed pitch-black vertex colors (`colorAvg: 0.00009`) by setting **Texture `KSampler` to `cfg: 1.0, euler, normal`**.
  - Fixed GLB rendering (`flipY = false`, `ClampToEdgeWrapping`, `DoubleSide` on external GLB meshes, auto `computeVertexNormals()` fallback).
- [x] **Step 2 – Hi3D v1.0 (Sparc3D) Wiring:**
  - Verified HuggingFace URLs (`hi3d-official/Hi3Dv1.0`: `transformer_512`, `transformer_1024`, `vae`) in `electron/local3DEngineManager.ts` (fully uninstallable).
  - Added `buildHi3DRefineWorkflow` (`1024³ · fp8` default / `512³ · fp16` safe; `1536³` guarded for 24 GB+ GPUs).

- [x] **Step 2 – 2048px PBR UV Texture Bake:**
  - Wired native ComfyUI `UnwrapMesh(pec, 2048, padding=1)` → `BakeTextureFromVoxel(2048, reference_mesh)` → `BakeNormalMapFromMesh(2048, 0.05, true)` + `BakeAmbientOcclusion(1024, 64)` → `ApplyTextureToMesh(base_color + ORM + normal_map + tangents)` → `MeshSmoothNormals(180°)` → `SaveGLB` (default ON, with toggle to fast vertex-color `PaintMesh`).
  - Updated `glbImporter.ts` and `SceneNodeRenderer.tsx` to extract & render `normalMap`, `metalnessMap`, and `aoMap` (`channel = 0`) in the Three.js viewport.

- [x] **Step 2 – Official TRELLIS.2 Geometry + Full PBR Bake (VERIFIED End-to-End):**
  - Diagnosed shredded missing limbs (`PromptRig3D_game-ready_PBR_00003_.glb`: 50 verts on shins, 35 on knees, 56% micro-triangles) caused by skipping `RemeshMesh` before `DecimateMesh(35k)` on a 6–15M-tri raw voxel soup, plus local flood-fill nibbling gray zombie forearms.
  - Wired exact ComfyUI V3 DynamicCombo API format for `RemeshMesh(resolution=512|768, sign_mode='solid', 'sign_mode.fill'=20, 'sign_mode.qef'=false)` right before `DecimateMesh`.
  - Wired native `RemoveBackground` (BiRefNet) → `ImageCropToMask(1024, 1024, pad_factor=1.1, background='#000000')` directly inside the TRELLIS.2 workflow whenever an opaque image is passed and BiRefNet is installed (skips destructive local flood-fill).
  - Updated Step 2 presets to `Fast (50k)` / `Game (120k)` / `Hero (500k)` with custom `Remesh Grid` (`512` / `768`) & `Target Faces` in Advanced.
  - **Verified on `test-assets/zombie_game_concept.jpg` (`PromptRig3D_game-ready_PBR_00004_.glb`):**
    - `119,994` triangles, `0` degenerate triangles, `16.55 MB`
    - Full PBR maps: `baseColorTexture`, ORM `metallicRoughnessTexture` + `occlusionTexture`, `normalTexture`, and `TANGENT` attribute
    - Shins jumped from `50` → `3,558` verts (71×), knees from `35` → `4,385` verts (125×), boots `1,517` → `8,025` verts
    - Visually confirmed solid limbs, hands, cargo pockets, straps, boots, and crisp fabric/leather PBR folds!
    - *(Minor polish noted: single thin stretched spike near zipper/waist + hair slightly brighter/grayer than 2D reference.)*

- [x] **Step 2 – Native Direct3D-V3 1.1 Workflow Builder:**
  - Verified built-in `nodes_direct3d_v3.py` is already present in local ComfyUI (`Direct3DV3Conditioning`, `Direct3DV3UpsampleStage`, `Direct3DV3Decode`).
  - Added `buildDirect3DV3Workflow` in `src/utils/comfyUIClient.ts` supporting `512` / `1024` / `1536` cascade stages and grey-clay reference image input.

---

## Next Steps (When Continuing)
- [ ] **Install Direct3D-V3 1.1 Weights (or MostAadTech INT8 Nodes for 12 GB VRAM):** Add downloadable pack entry + grey-clay reference image toggle in Step 2 UI to sharpen faces, hair & fine folds (avoid non-commercial `FLUX.2 klein` / `Qwen Image 2.1` by default).
- [ ] **Polish Hair Color / Rare Spike:** Test `RemeshMesh(768)` + `Hero (500k)` and check `BakeTextureFromVoxel` / hair color fidelity + clean any stray single-triangle spike (e.g. `drop_small_components` or outlier-edge cleanup).
- [ ] **Step 3 – Auto-Retopo to Clean Quads:** Add optional 1-click retopology from high-poly triangle mesh to clean animation-ready quad edge-flow (e.g. Blender `QuadriFlow` CLI, `Instant Meshes`, or `LATO.2`), plus normal-map bake from the raw high-poly mesh.
- [ ] **Asset-Type Base Selector (PixelArtistry takeaway):** Support `VecShape` (hard-surface / mech, INT8 ~4.7 GB, MIT) and `Pixal3D` (realistic faces & 4-view multiview) alongside `TRELLIS.2`.
- [ ] **Hi3D v1.0 Custom Nodes (AeroX 6 GB INT8):** Install `Aero-Ex-ComfyUI-Hi3D` into `ComfyUI/custom_nodes/` for monster/creature detail refinement.
- [ ] **Step 4 – Rigging:** Wire **MIA (Make It Animatable)** custom nodes & weights in ComfyUI.
- [ ] **Step 5 – Animation:** Wire **HY-Motion 1.0 Lite** custom nodes & weights in ComfyUI + `.FBX` export.

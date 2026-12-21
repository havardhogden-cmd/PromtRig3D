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
  - Safe non-destructive canvas fallback + official TRELLIS.2 black (`#000000`) padding in `prepareReferenceImageFor3D`.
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

- [x] **Step 2 – Native Direct3D-V3 1.1 INT8 Pack, Inline Refine & 4K PBR Upgrade:**
  - Verified exact HuggingFace URLs on `Comfy-Org/Direct3D-v3` (`direct3d_v3_1.1_512_int8_convrot.safetensors` 1509 MB, `direct3d_v3_1.1_1024_int8_convrot.safetensors` 1509 MB, `dino_v3_vit_h_bf16.safetensors` 1603 MB — ~4.5 GB total, 12 GB VRAM safe!).
  - Verified local built-in `nodes_direct3d_v3.py`, `nodes_ultratex.py`, and `nodes_mesh_postprocess.py` (`FillHoles`, `UnwrapMesh` 4096, `BakeTextureFromVoxel` 4096, `BakeNormalMapFromMesh` 4096).
  - Added downloadable `refiner-direct3dv3` pack in `SettingsModal` / `local3DEngineManager.ts` (zero custom nodes required!).
  - Upgraded `buildImageTo3DWorkflow` with `shapeSteps` (`20`/`28`/`36`/`44`), `textureResolution` (`2048` / `4096` auto-enabled on Hero), `FillHoles` after `RemeshMesh`, and optional **inline Direct3D-V3 1.1 INT8 pass** that keeps TRELLIS.2's full 2K/4K PBR textures while baking normals/AO from the sharpened Direct3D-V3 mesh!
  - Also wired standalone Direct3D-V3 1.1 INT8 refine button in Step 2 Card 2.
  - Added **Default Projects Folder** setting (`projects-config.json` + `SettingsModal`) so new project dialogs stop defaulting to the last `exports/` folder.

- [x] **Step 2 – Native Pixal3D INT8 (Pixel-Aligned Faces & Clothing — VERIFIED Clean):**
  - Verified exact HuggingFace URLs on `Comfy-Org/Pixal3D` (`pixal3d_int8_convrot.safetensors` 5326 MB + `dino_v3_L_naf_fp32.safetensors` 1159 MB; shares `trellis_2_shape_vae_bf16.safetensors` & `trellis_2_texture_vae_bf16.safetensors` with TRELLIS.2).
  - Enabled `mesh-pixal3d` as the **Primary / Required** default base model (~8.2 GB with shared VAEs, zero custom nodes) and made `mesh-trellis2` **Optional** (~6.1 GB) with shared-file uninstall protection and skip-existing-file download checks in `local3DEngineManager.ts`.
  - Wired `Pixal3DConditioning(camera_angle_x: 49.13)` into `buildImageTo3DWorkflow` with a **Pixal3D | TRELLIS.2** base-model selector in Step 2 Card 1 and `pixal3dFov` in *Advanced*.
  - **Fixed symmetrical hand-box / curved grey wing artifacts (VERIFIED visually):** Matched Comfy-Org's official `3d_pixal3d_trellis2_image_to_model.json` pipeline by adding:
    - `CFGOverride(cfg=1.0, start=0.667, end=1.0)` → `RescaleCFG(0.7)` → `ModelSamplingSD3(5.0)` before the Structure `KSampler`
    - `CFGOverride(cfg=1.0, start=0.769, end=1.0)` → `RescaleCFG(0.5)` before both Shape and Upsample `KSampler`s
    - `RemeshMesh` `smooth_iters: 2` (`Fast`) / `4` (`Game` & `Hero`) to remove Dual Contouring staircase ridges without blurring facial/gear detail
    - `paddingRatio: 0.0455` in `AIChatPanel.tsx` (`(1 - 1 / 1.1) / 2`, exact match to ComfyUI's `ImageCropToMask(pad_factor=1.1)`)
  - Added live step progress bar + timestamped AI activity log in Step 2 (`AIChatPanel.tsx` + `ComfyJobProgress` in `comfyUIClient.ts`).

- [x] **Audit Fixes, Self-Contained Projects, Clean Installer UX & EN/NO Toggle:**
  - Removed remaining dead Ollama installer/launcher/VRAM-eject code from `electron/main.ts`, `electron/local3DEngineManager.ts`, `electron/preload.ts`, and `src/utils/comfyUIClient.ts` (kept `nvidia-smi` VRAM polling).
  - Standardized `window.promptrig3d`, `PromptRig3DAPI`, and `PromptRig3DMcpServer` (migrating settings from `forge3d_studio_settings_v1` to `promptrig3d_settings_v2`).
  - Made project folders self-contained (`concepts/`, `models/`, `exports/`, `project.prig.json`): imported/generated images & `.glb`s are saved into the folder, `ExportModal` defaults to `exports/`, and reopening a project automatically reloads the saved `.glb` from `models/`.
  - Fixed Step 1 version history strip (`pushConcept2DImage`), wired BiRefNet onto the 2D viewport Remove BG button, switched Step 1 to `prepareVRAMForLocalJob` (keeps Z-Image-Turbo hot across edits), and renamed `compositeOntoWhite` → `compositeOntoNeutralGray`.
  - Added Step 1 **Style selector** (`realistic` default, `dark`, `stylized`, `raw`), **Pose selector** (`t-pose` default, `a-pose`, `free`), and `Edit` mode `basePromptMemory` (`denoise: 0.80` / `0.90` on pose change) in `Concept2DPanel.tsx`.
  - Fixed Direct3D-V3 standalone workflow (`Load3DAdvanced` → `Get3DComponents` → `Direct3DV3Conditioning` + `MeshSmoothNormals(180°)`), fixed `queueComfyWorkflow` validation error reporting, labeled standalone pass as geometry-only, and defaulted inline Direct3D-V3 to `false` (best for grey-clay / hard-surface inputs).
  - Deduplicated packed glTF ORM PNG encoding (`WeakMap` in `glbImporter.ts`), shared `THREE.Texture` instances across identical ORM URLs in `SceneNodeRenderer.tsx`, and disabled `vertexColors` when `colorMap` is present.
  - Added clear `REQUIRED` / `RECOMMENDED` / `OPTIONAL` / `COMING SOON` pack grouping with **checkboxes + live total GB + batch `Install Selected`** in `SettingsModal.tsx`, marking `Z-Image-Turbo` optional with an English-only note & Settings link in chat, disabling Install on unready packs, and labeling Steps 4–5 as Coming Soon.
  - Added portable sibling folder detection (`<exeDir>/local-3d-engine`) for fresh writable packaged installs (while preserving existing `AppData/Roaming/promptrig3d/local-3d-engine` installs) and added `local-3d-engine/` to `.gitignore`.
  - Added a live **EN / NO** language toggle with inline SVG flags (`src/components/Toolbar/LanguageToggle.tsx`, `src/utils/i18n.ts`) across all UI views.

---

## Next Steps (When Continuing)
- [ ] **Step 3 – Auto-Retopo to Clean Quads:** Add optional 1-click retopology from high-poly triangle mesh to clean animation-ready quad edge-flow (e.g. `AutoRemesher` CLI / Blender `QuadriFlow` / `ReQuad`), plus normal-map bake from the raw high-poly mesh.
- [ ] **Optional Multi-View Pixal3D:** Consider adding `pixal3d_multiview_int8_convrot.safetensors` (~5.3 GB) for 4-view reconstruction when higher back/side fidelity is needed.
- [ ] **Hi3D v1.0 Custom Nodes (AeroX 6 GB INT8):** Install `Aero-Ex-ComfyUI-Hi3D` into `ComfyUI/custom_nodes/` for monster/creature detail refinement.
- [ ] **Step 4 – Rigging:** Wire **MIA (Make It Animatable)** or `ComfyUI-UniRig` custom nodes & weights in ComfyUI.
- [ ] **Step 5 – Animation:** Wire **HY-Motion 1.0 Lite** custom nodes & weights in ComfyUI + `.FBX` export.

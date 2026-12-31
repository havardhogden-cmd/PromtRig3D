# PromptRig3D – Architecture & Phase Roadmap

## Hardware Target & Architecture
- **Primary GPU Profile:** 12 GB VRAM (**RTX 4070 / 4070 Ti**).
- **100% Local Stack:** Exclusively local **ComfyUI**. Cloud providers, Ollama, and legacy proxy handlers have been removed.
- **Lifecycle & VRAM Discipline:** ComfyUI auto-starts silently in the background when the app opens (if installed) and stops on `before-quit`. Only one GPU job runs at a time, with automatic `POST /free` VRAM clearing between jobs and live VRAM status in the bottom `StatusBar`.
- **Storage & Uninstall:** Every project requires a real folder on disk (`project.prig.json`, `concepts/`, `models/`, `exports/`). Deleting a project permanently deletes its folder with a confirmation warning. Every model pack can be uninstalled individually or wiped via **Uninstall All** in Settings.

---

## Completed
- [x] **End-to-End Mutant Test Fixes:**
  - Fixed static `.glb` import grounding bug (`rootInv` in `glbImporter.ts` undid scale normalization and `box.min.y = 0` grounding). All generated & imported meshes now rest cleanly on `Y = 0`.
  - Updated `buildAutoRigWorkflow` to match real `ComfyUI-UniRig` MIA schemas (`UniRigLoadMesh` + `MIALoadModel` + `MIAAutoRig`), added `install.py` execution to custom-node installer (`local3DEngineManager.ts`), and added live `/object_info` verification (`detectComfyNodeCapabilities`) so Steps 4 & 5 never show false "Pack installed" status when nodes are not loaded in ComfyUI.
  - Added honest experimental descriptions for `rig-mia` / `anim-hymotion`, removed the unused `refiner-hi3d` placeholder from Settings, and hid empty `Coming Soon` sections.
  - Added real-world `m` + `cm` display and 1-click height presets (`Prop 0.5m`, `Weapon 1.1m`, `Human 1.8m`, `Boss 2.2m`, `Giant 2.8m`) in `InspectorPanel`.
  - Clarified geometry-only LOD warning in Step 3 + added 1-click **Back to original PBR** button when viewing an `lod_*.glb` file.
  - Adjusted poly-tier thresholds (`MOBILE ≤25k`, `GAME ≤80k`, `HERO ≤250k`, `HIGH >250k`) with an explanatory tooltip.
  - Cleaned up `README.md` and `ROADMAP.md` to reflect a single source of truth.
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

- [x] **Professional Polish Pass (Stability, Viewport, Step 3 LOD, Branding & Tests):**
  - Fixed `externalGeometryCache` GPU/RAM leak (`pruneExternalGeometries` / `disposeExternalGeometry` wired into `useEditorStore`).
  - Removed leftover `/api/proxy` handler from `electron/main.ts` static server (strictly local).
  - Added React `ErrorBoundary` (app & viewport scopes) plus WebGL `webglcontextlost`/`webglcontextrestored` recovery UI.
  - Updated outdated `TRELLIS.2`/`Hi3D` labels in `StatusBar`, `PipelineBar`, and `AIChatPanel`, added EN/NO OOM/timeout diagnostics + one-click **Restart ComfyUI Engine** button.
  - Added floating **Shading & Camera Bar** (`PBR | Clay | Albedo | Normal | Wire`, `Focus (F)`, `Front (1)`, `Side (3)`, `Top (7)`, and `LMB Orbit / Blender MMB` toggle).
  - Added Step 2 **Seed control** (Random / Fixed + Lock last seed) and **Saved Versions (`models/*.glb`) Switcher** in Steps 2 & 3.
  - Upgraded Step 3 with **Game-Readiness Inspector** (`inspectGameReadiness`) and **Local ComfyUI LOD / Decimate Optimizer** (`buildMeshOptimizeWorkflow`: `WeldVertices` → `FillHoles` → `DecimateMesh` → `MeshSmoothNormals`).
  - Made `ExportModal` and `TopToolbar` honest about formats (`.GLB` **Best** PBR badge, `.FBX` ASCII no-texture/Blender warning, `.OBJ` geometry+UV note).
  - Generated PromptRig3D app icon (`build/icon.png` / `build/icon.ico`), wired into `package.json` & `BrowserWindow`.
  - Added Vitest unit tests in `src/utils/__tests__/` (`comfyUIClient`, `projectManager`, `meshValidator`, `i18n`).

- [x] **Full 5-Step Pipeline, Rig/Animation Player & Beginner 1-Click Experience:**
  - Added live **Skeleton (`SkeletonHelper`) + Animation playback (`AnimationMixer`)** in `glbImporter.ts`, `SceneNodeRenderer.tsx`, and a floating bottom-center player bar in `Viewport3D.tsx` (Show Bones, Play/Pause, Restart, Clip selector, Speed toggle), plus `animations` export in `exportUtils.ts`.
  - Made **Step 4 (`ComfyUI-UniRig` — MIA + UniRig)** and **Step 5 (`ComfyUI-HyMotion` — HY-Motion 1.0 Lite)** installable custom-node packs in `local3DEngineManager.ts` (Git clone + embedded Python `pip install`).
  - Replaced stub `buildAutoRigWorkflow` and `buildMotionWorkflow` with dynamic `/object_info` node discovery + friendly install/restart guidance.
  - Added beginner-first **"What are you making?"** 1-click goal presets (`Character` / `Hero/Boss` / `Prop/Item` / `Creature`) across Steps 1–2, defaulted Step 1 characters to **A-Pose** (community best practice for Pixal3D/TRELLIS.2), added 1-click Mixamo bridge in Step 4, and 1-click animation presets (`Idle`, `Walk`, `Run`, `Attack`, `Jump`, `Wave`) in Step 5.

- [x] **Full Audit Fixes, GLB→FBX PBR Preservation, Timeline Scrubber & Modular Panels:**
  - Fixed the 5 root causes of GLB→FBX quality degradation: converted `ImageBitmap` donor PBR maps to `CanvasTexture` so WebGL honors `flipY`, preserved full `1.0` metalness (removed `0.65` clamp in `builderRunner.ts`), sanitized `.GLB` exports so selection glow / wireframe / shading overrides never leak into exported files or rigging uploads, always re-attached the latest pristine original `.glb` PBR donor (including on project reopen & Step 4 auto-rig), computed missing tangents on FBX meshes, and scaled UniRig `target_face_count` to match the model (50k–200k).
  - Eliminated 4-second recursive `local-3d-engine/` disk scan in `StatusBar` (`getLocal3DDiskFreeGb`), removed dead `/api/proxy` fallback in `comfyUIClient.ts`, enforced `prepareVRAMForLocalJob` across Steps 1–5 (including BiRefNet), and added live material slider updates for rigged meshes plus live `MeshStandardMaterial` inspection in `inspectGameReadiness`.
  - Fixed Electron backend & security: single-instance lock, awaited `before-quit` ComfyUI shutdown, dynamic ComfyUI port + no killing external ComfyUI, strict HTTP `206` range download fallback, `git checkout -- .` before `git pull` on patched custom nodes, localhost-only CORS/Host/Origin enforcement in `mcpServer.ts` (MCP persisted & off by default), `project.prig.json` safety guard in `deleteFolder`, `electron:dev --dev` flag, direct `zod` dep, and `build/icon.ico` in `build.files`.
  - Fixed memory leaks (`URL.revokeObjectURL`, `donorSceneToDispose`, `resultGeom.dispose`, shallow `cloneSnapshot` sharing immutable base64 textures, stripping base64 textures on `riggedSceneId` nodes).
  - Added Animation Timeline Scrubber in `Viewport3D.tsx`, Cancel button for pack downloads in `SettingsModal.tsx`, floating toast banner in `App.tsx`, `SavedModelsList` in Steps 2–5, strict `mia`/`unirig` node checks, complete `Shape Steps` options, and split `AIChatPanel.tsx` into `Step2MeshPanel`, `Step3TopoPanel`, `Step4RigPanel`, `Step5AnimPanel`, and `SavedModelsList`.
  - Removed dead code (`aiClient.ts`, `importUtils.ts`, `buildHi3DRefineWorkflow`, `Effigy`, `captureMultiViewSnapshot`, `chatSessions`, `mesh3DTrack`, `refiner-hi3d`, `QUICK_PROMPTS`) and expanded Vitest coverage.

---

## Audit Handoff (2026-12-27 – Klar for Helium)

Full 4-spors kodegjennomgang er ferdig. Følgende endringer er lagt inn i arbeidskatalogen. **Verifisert 2026-12-27:** `npm run typecheck` OK, `npm test` 33/33 bestått, `dist/` og `dist-electron/` er nyere enn siste kildeendring (Step 5 / HY-Motion er bevisst «Coming Soon»).

### Fullført i denne revisjonen (Phase 1 + delvis Phase 2)
- [x] **`src/utils/exportUtils.ts`:** Fikset Three.js r176 `Object3D.clone` / `SkeletonUtils.clone` krasj (`JSON.parse(JSON.stringify(userData))` ødela `originalMaterials` og `pbrTextures`), stripper interne `userData`-nøkler, dedupliserer `selectedIds`, nullstiller `SkinnedMesh` til bind pose før `pivotBottomCenter`, og kaster feil ved 0 synlige meshes (hindrer tom eksport fra Steg 1).
- [x] **`src/utils/glbImporter.ts`:** Fikset VRAM-lekkasjer i `disposeObjectTree` (`originalMaterials`, alle texture slots, `ImageBitmap.close()`), `registerExternalGeometry` dispoing, delt `CanvasTexture`-cache for FBX donor ORM-maps (3× mindre VRAM), opprydding av erstattede FBX-teksturer, `computeTangents()` på ikke-indekserte FBX-meshes via sekvensiell indeks, støtte for `MeshPhongMaterial`/`MeshLambertMaterial` + donor i statisk FBX-import, `seenGeoms`-kloning mot use-after-free, og `disposeMaterialsOnly` på statisk GLB.
- [x] **`src/utils/sceneRegistry.ts` & `src/utils/meshValidator.ts`:** `computeObjectBoundingBox` returnerer `null` på skjulte røtter, hopper over `SkeletonHelper`/`isViewportHelper`, og bruker transformert `geometry.boundingBox` (eller `SkinnedMesh.computeBoundingBox()`). `computeTotalTriangles` og `inspectGameReadiness` respekterer full foreldresynlighet, dedupliserer meshes, og leser `userData.originalMaterials` for PBR-badges i Clay/Albedo/Normal-modus.
- [x] **`src/components/Viewport/SceneNodeRenderer.tsx` & `src/components/Viewport/Viewport3D.tsx`:** Unike `key` på material-branches (`clay`/`albedo`/`normal`/`pbr`) for ren shader-rekompilering (PBR↔Clay og Flat Shading), direkte `wireframe` på statisk `<meshStandardMaterial>` (fjernet `isHeavyMesh`/`edgesGeometry`-hack), memoized `setObjectRef`, scoped `animationSeekTime` selector, sync av `node.material` til rigged `originalMaterials` for Undo/Redo, `wireframe`-cleanup og `mixer.update(0)` + clamped seek. `Viewport3D`: `lastHandledCameraNonceRef` (fikser kamera-snap på klikk), `computeObjectBoundingBox` for `F/1/3/7`, og skjuler gizmo/selection-box på skjulte noder.
- [x] **`src/utils/fbxExporter.ts`, `src/utils/objQuadExporter.ts`, `src/utils/builderRunner.ts`, `src/utils/builderHelpers.ts`, `src/utils/csgUtils.ts`:**
  - `fbxExporter`: Guard mot manglende `position`, dekomponerer `matrixWorld` ved `parentModelId === 0`, ingen lekket fallback-material, lagt til `LayerElementMaterial`.
  - `objQuadExporter`: UV-seam-sjekk og konveksitetssjekk før quad-sammenslåing, winding-flip ved negativ determinant.
  - `builderRunner`: `sanitizeBuilderCode` stripper bare TS-typer i funksjon/arrow-parameterlister (ødelegger ikke `{ side: THREE.DoubleSide }`); world-space grounding på `result.position`; disponerer midlertidige geometrier/materialer/teksturer i `finally`.
  - `builderHelpers`: Fikset invertert cap-winding i `organicCurve`; hevet `createPBRMaterial` metalness-cap fra `0.65` til `1.0`.
  - `csgUtils`: Beregner manglende normaler, reverserer winding ved negativ determinant, returnerer feil ved tomt CSG-resultat, `finally`-dispose.
- [x] **`src/utils/comfyUIClient.ts` (delvis):** `AbortSignal.any` for `timeoutMs`+`signal` i `comfyFetch`, retry på `TimeoutError` og avbrudd ved 10/15 feil i `pollComfyJob`, `interruptComfyJob` ved abort i sleep/fetch, fikset absolutt `/output/`-parsing for UniRig FBX, `cache: 'no-store'` i `downloadComfyOutput`, unik timestamp i `fbx_name` i `buildAutoRigWorkflow`, `useFillHoles` flyttet ut av `if (useRemeshSolid)`, og `UniRigPreviewRiggedMesh` lagt til i `detectComfyNodeCapabilities`/`buildAutoRigWorkflow`.
- [x] **`src/utils/vramGuard.ts`:** Støtte for `comfyOpts: { pids, rootDir }` og `python_embeded\python`-matching (nøytralt navn `'ComfyUI'`), clamp av `externalAppsUsedMb` mot diskret GPU-bruk (iGPU-beskyttelse), og headroom-sjekk før `'tight'`-varsel.
- [x] **`src/types/scene.ts` & `electron/mcpServer.ts`:** Fikset `sendMcpExportModelResponse` til `{ success, base64Data?, error? }` (rydd opp cast i `src/App.tsx`!), `closeAllConnections()` i `stop()`, `.glb`-only i `validateGlbOutputPath`, 10 MB body limit + HTTP 400 på ugyldig JSON, og Zod-validering på `/api/execute` og `/api/transform`.

### Fullført i Phase 2–5 (verifisert)
- [x] **`src/utils/comfyUIClient.ts`:** Legg til `useComfyBiRefNet?: boolean` i `buildDirect3DV3Workflow` (`LoadBackgroundRemovalModel` → `RemoveBackground` → `front_mask` til `Direct3DV3Conditioning`).
- [x] **`electron/local3DEngineManager.ts`:**
  - Eksporter `getManagedComfyPid()`.
  - `startLocal3DEngine`: `startingPromise`-mutex, `proc.on('error')`, per-prosess `stoppedIntentionally` + identitetssjekk i `on('exit')`, bryt polling ved tidlig exit, returner `success: running && !lastComfyExitError`.
  - `streamDownloadFile`/`streamSingleDownload`: per-nedlasting `AbortController` + `Promise.allSettled(workers)` før `fh.close()`/sletting/fallback, og valider `offset === end + 1` og `downloadedBytes === totalBytes` før `rename`.
  - Serialisert manifest-skriving med unik temp-fil og fersk lesing i `installLocal3DPack`; strengere pakke-kompletthetssjekk (`downloadFiles` + `customNodeDir`); `spawn('tar', ...)` med abort; slett delvis klonet mappe uten `.git`; vent på aktive install-promises i `uninstall*`.
- [x] **`electron/main.ts`:**
  - Send `{ pids, rootDir }` fra `local3DEngineManager` inn i `buildGpuVramReport`.
  - `dialog:chooseProjectFolder`: auto-suffix (`_2`, `_3`, ...) hvis mappen allerede finnes.
  - `project:openFolder`: valider `path.isAbsolute` + `isDirectory()`; `try/catch` i `dialog:saveProject`/`openProject`; flytt `mcpServer.stop()` + `staticServer.close()` til `before-quit` (under `gotSingleInstanceLock`); fjern oppstarts-`error`-lytter i `startStaticDistServer` og `decodeURIComponent`.
- [x] **`src/store/useEditorStore.ts`:**
  - Bevar `conceptFileMap` i `removeProjectModelRefs` (active-deleted) og `newScene`.
  - `importGlbBufferToScene`: legg til `recordHistory` (`false` ved `openProjectObject`) og `expectedProjectId` (sjekk etter async parse, rydd opp ved mismatch); fiks `split(/[/\\]/).pop()` i `openProjectObject`.
  - Nullstill `animationSeekTime: null` ved clip/modell/prosjekt-bytte.
  - `updateNodeMaterial`: muter kun `userData.originalMaterials` (ikke Clay override).
  - Kall `pruneExternalGeometries` / `pruneRiggedScenes` ved `pushHistory`-eviction og `performCSG` (inkluder descendants i `toRemove`).
  - `duplicateSelected`: filtrer til top-level røtter og `SkeletonUtils.clone` + ny `riggedSceneId` for rigged noder.
  - `deleteProjectFromHub`: `await api.deleteProjectFolder` + feil-toast; `renameProjectInHub`: oppdater også `project.prig.json`.
  - `scaleObjectToHeightCm`: respekter `locked`, og håndter child-mesh (skaler/ground rotgruppe).
  - `setPipelineStage`: ikke sett `hasUnsavedChanges` / no-op på samme steg; `deleteSelected`: nullstill `importedGlbName`/`Url` når scenen blir tom.
- [x] **`src/utils/projectManager.ts`:** Skaler ned `captureProjectThumbnail` (≤256px JPEG), dropp duplisert `referenceImage`/`historyImages` i `localStorage` for disk-prosjekter, og progressiv `QuotaExceededError`-fallback.
- [x] **`src/utils/modelLineage.ts`:** Tidsstempel-vakt (`childTs < parentTs`) i single-base/single-rig fallbacks i `findDerivedModels` og `findParentModel`; fjern duplikatgren (linje 218–219).
- [x] **`src/components/Chat/AIChatPanel.tsx` & Steg 2–5 / `SavedModelsList`:**
  - Sjekk `{ success, error }` på **alle 7** `importGlbBufferToScene`-kall.
  - Synkron `isStartingRef` + `let lockedGpu = false` i alle 5 GPU-handlers + `assertNotAborted` etter pre-queue `await`s + ikke-stale `vramWarning.action`.
  - Captur `startedProjectId` og `sourceParentName` før jobben starter; nullstill lokal UI-state ved prosjektbytte; hold `<Concept2DPanel />` mounted med `hidden`.
  - Abonner på `localEngineHealth.comfyui` for auto-refresh av pakker/noder; tillat Steg 4/5-klikk når `liveComfyNodes === null` (booting/offline).
  - Send `useComfyBiRefNet: hasBiRefNet` i `handleRefineDirect3DV3`.
  - Fiks `handleImportGlb`-filnavn (trailing timestamp), `replaceScene` på starter crate, `kind: 'rigged'` i Steg 4/5.
  - Fiks lineage-kjeder (Steg 4 → base `.glb`, Steg 5 → `rigged_*.fbx`, Steg 3 "Back to original PBR" via `findParentModel`, prefix `fast_` for uteksturerte previews, sjekk `rootNode.name === filename` i Steg 4 shortcut).
  - Reaktiv `gameReadiness` via `subscribeSceneRegistry`; auto-sync `assetGoal` presets og fallback `baseMeshModel` til `'trellis2'`; default `pixal3dFov` = `35`; clamp `targetTriangles` (5k–700k); monoton `jobPercent`.
  - Deaktiver `SavedModelsList` (Load + Delete), Import og Restart-knapper under `isRunning`; send `onRestartEngine`/`isRestartingEngine` til `Step3TopoPanel`; fiks Mixamo copy (`.FBX`/`.OBJ`) i `Step4RigPanel` og `(.FBX / .GLB)` i `Step5AnimPanel`.
- [x] **`src/components/Chat/Concept2DPanel.tsx`:** Kast `AbortError` videre i BiRefNet `catch`; synkron `isStartingRef`/`lockedGpu` + `AbortController`/`vramGuard`/Cancel i `handleRemoveBg`; tøm `prompt` etter `VramWarningModal`; sanitize `seed`; oppdater `basePromptMemory` først etter suksess; vis `statusText` under `isRemovingBg`; disable knapper under `isRemovingBg`/`activeLocalGpuJob`; reset lokal state ved prosjektbytte.
- [x] **App Shell, Viewports, Modals & Toolbars:**
  - `src/App.tsx`: Gate snarveier bak `activeProjectId`/åpne modaler/`pipelineStage !== 'concept_2d'` + `!ctrl && !alt` på `Shift+D`; StrictMode-guard på ComfyUI auto-start; synk MCP-status uten å kalle `setMcpConfig`; rydd opp `sendMcpExportModelResponse`-cast.
  - `ProjectHub.tsx` & `TopToolbar.tsx`: **Viktig sikkerhetsfiks** — sett `projectFolder` kun når åpnet fil heter `project.prig.json`; bekreft `hasUnsavedChanges` før `openProject`; bytt til `mesh_3d` ved 3D-import; disable 3D-knapper i `concept_2d`; match PBR-donor etter lineage; `setTimeout` før `URL.revokeObjectURL`.
  - `SettingsModal.tsx`: Behold `onLocal3DProgress`-abonnement når lukket; ikke scan disk per tastetrykk i `comfyuiUrl`; kall `refreshAvailableModelsAndEngines()` etter uninstall; disable knapper ved `busyAction !== null`.
  - `VramWarningModal.tsx`: `disabled={isChecking}` på Proceed; håndter `!report.available` i stedet for grønn `"Ready to run!"`.
  - `ExportModal.tsx`: Strip ext + sanitize `defaultName`, reset `error`/`selectedOnly` ved åpning, blokker/advar i `concept_2d`, `setTimeout` før `URL.revokeObjectURL`.
  - `StatusBar.tsx`: Vis ekte `localEngineHealth.comfyui`-status, vis `diskFreeGb`, in-flight mutex i `pollVram`, skjul 3D-dims i `concept_2d`.
  - `Concept2DViewport.tsx`: `window` `paste`-lytter, `AbortController` + `activeProjectId`-vakt i `handleRemoveBg`, fallback kun når `hasBiRefNet`.
  - `InspectorPanel.tsx` & `OutlinerPanel.tsx`: Respekter `locked`, ikke overskriv `targetHeightInput` under fokus, `recordHistory = true` for material-sliders, `Object.keys(...).length > 0` på `parameters`; klikk utenfor/`Escape` på primitive-meny og `stopPropagation` på `onDoubleClick` i `OutlinerPanel`.
- [x] **Phase 5 – Tester, bygg & oppstart:** Lagt til regresjonstester (`coreFixes.test.ts`, `vramGuard.test.ts`, `modelLineage.test.ts`, `comfyUIClient.test.ts`), rettet `csgUtils.ts` + testene, og verifisert `npm run typecheck`, `npm test` (33/33 bestått), `npm run build` og oppstart med `npx electron .`.

---

## Session Summary & Handoff (2026-12-28)

### Completed Today
- [x] **Rehydrate `concepts/` on project reopen (`282bbb7`):** Fixed bug where Project Hub showed the thumbnail from `localStorage` while opening the project cleared `referenceImage` to `null`. Now loads real concept images in parallel directly from the chosen project folder's `concepts/` directory (preferring `_cutout` over `_raw`).
- [x] **Compressed thumbnails, slim `project.prig.json`, & Vite chunk splitting (`282bbb7`):** Scaled 2D thumbnails to max `256px` JPEG for `localStorage`, stopped duplicating base64 concept images inside disk-backed `project.prig.json`, and split the bundle with `manualChunks` (`index` chunk dropped from `1.77 MB` → `356 kB`).
- [x] **Fixed invisible / `0 tris` GLB import bug (`daadb43`):** `importGlbBufferToScene` and `importExternalModel` previously called `pushHistory()` *before* committing newly parsed nodes to `state.nodes`, immediately evicting fresh geometries from `externalGeometryCache`. Now records history atomically with `nodes` and prunes *afterward* (with regression test).
- [x] **Fixed rigged `.GLB` export crash (`6e940e2`):** Detached `SkeletonHelper` and viewport helpers *before* `SkeletonUtils.clone()` in `exportUtils.ts` and reattached in `finally`, eliminating `Cannot read properties of undefined (reading 'isBone')` (verified in Blender 5.1.1 with 22 Mixamo bones + 3 embedded PBR PNG maps).
- [x] **Animated PromptRig3D startup splash screen & Settings preload (`da3daf4`, `a41a851`):** Added `StartupSplash.tsx` with `public/logo.png`, rotating ring, 3D grid backdrop, stage pills, and Skip button. Preloads `SettingsModal` packs/status/storage/logs during the splash screen so Settings opens instantaneously.
- [x] **ComfyUI startup optimization (`2a8eac2`):** Disabled `COMFY_ENV_AUTO_INSTALL` on normal startup, added `--disable-auto-launch`, and raised readiness polling to `60s` so the splash waits until port `8188` truly responds.
- [x] **Balanced `RemeshMesh` smoothing & normal/AO bake (`f7c5d45`, `4c04a85`):** Switched `BakeNormalMapFromMesh` and `BakeAmbientOcclusion` on Pixal3D to bake from the smoothed solid remesh instead of raw voxel soup, and balanced `smooth_iters` to `5` (full PBR) / `3` (fast) with `fix_poles: false` to preserve eyes/face/hair detail.
- [x] **Removed optional `TRELLIS.2` from Settings & Step 2 UI (`e795312`):** Kept `Pixal3D INT8` + shared VAEs + optional `Direct3D-V3 1.1` refiner.
- [x] **Auto-generate matching Front + Back view in Step 1 (`fe584dc`):** New 2D concepts now generate a full-res `1024×1024` front view followed automatically by a matching `1024×1024` back view (both BiRefNet cut out, saved in `concepts/`, Front stays active for Pixal3D, toggleable in *Advanced*).
- [x] **Tests:** All `7/7` test files (`36/36` tests), `npm run typecheck`, and `npm run build` pass.

### Completed (2026-12-28 – Afternoon Polish Pass)
- [x] **Spinning 3D glass cube on Startup Splash (`2611074`, `76c758c`, `0296330`):** Replaced the flat conic ring with a translucent CSS 3D glass cube rotating steadily upright (`rotateX(-18deg)`) with the PromptRig3D logo centered inside at `Z=0`.
- [x] **Removed floating side triangle shards (`15d6f4b`):** Raised `RemeshMesh` `drop_small_components` from `0.01` → `0.05`, eliminating detached ~1.6% corner shards on both sides of generated models.
- [x] **Fixed pixelated/faceted shading on rigged FBX models (`2ec46ec`, `4f0be78`):** Removed forced fake-index `computeTangents()` on non-indexed rigged meshes and added `smoothSplitVertexNormals(geom)` to compute smooth area-weighted normals across welded 3D positions (without altering vertex order, UVs, bones, or skin weights). Verified on Hero-quality medieval knight + Mia rig (`36/36` tests passing).

### Completed (2026-12-28 – Evening Release & UniRig Pass: v1.0.0 → v1.0.3)
- [x] **Windows Installer & GitHub Releases Auto-Update (`0d05009`, `61b318e`):** Configured `electron-updater` targeting `havardhogden-cmd/PromtRig3D` with `.github/workflows/release.yml` building NSIS + Portable Windows installers on `v*` tags and auto-publishing directly as `Latest` (`"releaseType": "release"`).
- [x] **In-App Uninstall App Button (`abee91a`):** Added **«Avinstaller app»** in `SettingsModal.tsx` wired to `app:uninstallSelf` IPC launching `Uninstall PromptRig3D.exe`.
- [x] **`v1.0.1` – First-Boot UniRig Environment Setup (`f61e22b`):** Enabled `COMFY_ENV_AUTO_INSTALL=1` during `ComfyUI-UniRig` install and first ComfyUI startup until `MIAAutoRig` loads (`.prig_unirig_env_ready` marker).
- [x] **`v1.0.2` – Copyable, Clean ComfyUI Logs (`6cc5435`):** Added **«Kopier logg»** button, `select-text`, ANSI escape stripping, 200-line history in `SettingsModal.tsx`, and `"releaseType": "release"` in `package.json`.
- [x] **`v1.0.3` – Permanent UniRig Teardown Recovery & Splash Update Banner (`887161f`):** Added `patchComfyEnvMetadataIfNeeded()` in `electron/local3DEngineManager.ts` to recover all 16 `ComfyUI-UniRig`/`MIA` nodes when `bpy`/`torch` hits teardown crash `0xC0000005` after `pickle.dump` (live-verified recovering `16/16` nodes), plus a live auto-update status/progress banner on `StartupSplash.tsx` (`app:updateStatus` IPC + downloaded toast).

### Completed (2026-12-29 – v1.0.4 → v1.0.6: Live Rigging Fix, Persistent Models, Clean Uninstall, Auto-Restart & Icon)
- [x] **`v1.0.4` – Automated `UniRigLoadMesh` Patch, Persistent NSIS Engine Storage & Clean Uninstall (`dedb98c`):**
  - Added `patchUniRigLoadMeshIfNeeded()` in `electron/local3DEngineManager.ts` to automatically convert `ComfyUI-UniRig/nodes/mesh_io.py`'s `file_path` from static `io.Combo.Input` to `io.String.Input` (auto-invalidating `comfy-env`'s mtime cache), fixing `Value not in list` on freshly uploaded `.glb` files — verified live with successful MIA rigging on the installed app.
  - Updated `getDefaultLocal3DDir()` so all packaged NSIS installs (including per-user `%LOCALAPPDATA%\Programs\PromptRig3D`) store `local-3d-engine` safely in `%APPDATA%\promptrig3d\local-3d-engine` (with automatic migration of legacy sibling folders), preventing updates from wiping downloaded models.
  - Added `build/installer.nsh` (`customUnInstall` with `${ifNot} ${isUpdated}`) so genuine Windows uninstalls remove `$APPDATA\promptrig3d` (ComfyUI + AI models) and `$LOCALAPPDATA\promptrig3d-updater`, while updates preserve all models and user project folders are never touched.
  - Wired automatic silent install & relaunch (`autoUpdater.quitAndInstall(true, true)` after `stopLocal3DEngine()`) in `electron/main.ts`.
- [x] **`v1.0.5` → `v1.0.6` – Embedded Windows App Icon, Amiga 3D Splash Cube & Splash Hold During Updates (`b9911d5`, `ff1209d`, `22f36cb`, `1f3bcad`):**
  - Enabled `--config.win.signAndEditExecutable=true` in `.github/workflows/release.yml` and configured NSIS `installerIcon`/`uninstallerIcon`/`installerHeaderIcon` in `package.json`, embedding `build/icon.ico` into `PromptRig3D.exe`, desktop shortcuts, Start menu, and installer.
  - Upgraded `StartupSplash.tsx` with a 3-axis (`X`/`Y`/`Z`) Amiga demoscene tumbling glass cube around a centered upright logo.
  - Updated `src/App.tsx` and `StartupSplash.tsx` to keep the splash screen open (and hide *Skip*) while an update is downloading/restarting, verified live on `v1.0.4` → `v1.0.6`.

### Completed (2026-12-31 – v1.0.7: 17-Bone Game/Crowd Rig Preset, Finger Arm Extension & Live Progress/Completion UI)
- [x] **`v1.0.7` – Game / Crowd 17-Bone Humanoid Rig & Finger Coverage (`487fa67`):**
  - Added `src/utils/skeletonOptimizer.ts` (`optimizeHumanoidSkeleton`, `RigSkeletonPreset = 'standard' | 'game17'`) with unit tests (`src/utils/__tests__/skeletonOptimizer.test.ts`, **39/39** passing across 8 files).
  - Reduces 22-bone (or 52-bone) Mixamo/MIA humanoid rigs to **17 Unity Humanoid-compatible bones** (`Hips`, `Spine`, `Head`, `Left/RightShoulder`, `Left/RightArm`, `Left/RightForeArm`, `Left/RightHand`, `Left/RightUpLeg`, `Left/RightLeg`, `Left/RightFoot`) by merging `Spine1`, `Spine2`, `Neck`, `LeftToeBase`, `RightToeBase`, and any finger weights into their kept ancestors while preserving rest-pose `boneInverses`.
  - Extends `LeftHand` / `RightHand` outward into the palm/finger region and enforces clean hand weights on finger vertices beyond the wrist (directly addressing Lars's enemy crowd performance & finger coverage feedback).
  - Wired **Standard (22 bones)** vs. **Game / Crowd (17 bones)** selector + 1-click **Optimize current rig (22 → 17 bones + longer arms)** button into `Step4RigPanel.tsx`, `AIChatPanel.tsx`, `glbImporter.ts`, and `useEditorStore.ts`.
- [x] **`v1.0.7` – Live Progress & Completion Summary UI (`487fa67`):**
  - Upgraded `src/components/Chat/JobProgressLog.tsx` across Steps 2–5 with a live elapsed timer, non-truncated active step description, checkmarked step history (`✓` / `▸`), and a persistent emerald **Done / Ferdig** completion card with duration and collapsible completed-steps log.
  - Added a dedicated **Game / Crowd Rig ready (22 → 17 bones)** summary card in `Step4RigPanel.tsx` showing merged/removed bones and finger-arm extension confirmation, plus explicit `1/4` → `4/4` Auto-Rig progress logging.

### Still Open / Next Steps
- [ ] **Confirm `v1.0.7` auto-update + 17-bone Game/Crowd rig & finger coverage on Lars's PC** *(note: if Lars is still on v1.0.3, move `C:\Users\lars\AppData\Local\Programs\PromptRig3D\local-3d-engine` to `C:\Users\lars\AppData\Roaming\promptrig3d\local-3d-engine` once before updating so he skips re-downloading models)*.
- [ ] **Git-free custom-node install:** Replace `git clone` with GitHub `.zip` download for `ComfyUI-UniRig` so new users do not need Git for Windows.
- [ ] **Eye-socket shadow polish in Step 1/2:** Lighter straight-on front lighting prompts / optional check to prevent dark eye cavities on realistic characters.
- [ ] **Residual surface / back-side polish:** Connect saved Step 1 back view to `BakeTextureFromViews` (with matching `RenderMesh` camera rig) or evaluate true multi-view geometry (`pixal3d_multiview_int8_convrot.safetensors`).
- [ ] **Rigged foot grounding & heel angle:** Investigate why rigged characters can stand slightly tilted on the heel / toes angled up above `Y = 0`.
- [ ] **Remove leftover `"TRELLIS.2"` copy** in Step 2's `StepGuideCard` (still says *"med Pixal3D eller TRELLIS.2"*).
- [ ] **Default character scale option:** Consider optional auto-scale to `180 cm` (`1.8 m`) on character import (currently keeps Pixal3D's raw ~`0.87 m` unless `< 0.25 m` or `> 8 m`).
- [ ] **Review Direct3D-V3 1.1 vs Pixal3D-only workflow** and decide whether to simplify Box 1 / Box 2 copy or add a `--disable-dynamic-vram` toggle in Settings.

---

## Next Steps (External Tools / Optional Future Upgrades)
- [ ] **Step 3 – Auto-Retopo to Clean Quads:** Add optional 1-click retopology from high-poly triangle mesh to clean animation-ready quad edge-flow (e.g. `AutoRemesher` CLI / Blender `QuadriFlow` / `ReQuad`), plus normal-map bake from the raw high-poly mesh.
- [ ] **Optional Multi-View Pixal3D:** Consider adding `pixal3d_multiview_int8_convrot.safetensors` (~5.3 GB) for 4-view reconstruction when higher back/side fidelity is needed.
- [ ] **Binary `.FBX` Export with Rig & Animations:** Currently `.GLB` is the full-fidelity export format; add binary FBX export (e.g. via Blender/bpy bridge) if needed for legacy pipelines.

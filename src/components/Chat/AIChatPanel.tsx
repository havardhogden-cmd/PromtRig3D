import React, { useEffect, useRef, useState } from 'react'
import {
  Bone,
  Box,
  ChevronDown,
  ChevronRight,
  Download,
  Film,
  Layers,
  Loader2,
  Settings,
  Sparkles,
  Upload,
  Wand2
} from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import { Hi3DResolution, Hi3DWeightDtype, Local3DPackId } from '../../types/scene'
import {
  buildAutoRigWorkflow,
  buildHi3DRefineWorkflow,
  buildImageTo3DWorkflow,
  buildMotionWorkflow,
  downloadComfyOutput,
  freeComfyUIMemory,
  interruptComfyJob,
  pollComfyJob,
  queueComfyWorkflow,
  uploadBinaryToComfyUI,
  uploadImageToComfyUI
} from '../../utils/comfyUIClient'
import { prepareReferenceImageFor3D } from '../../utils/imageConceptClient'
import { exportSceneToArrayBuffer } from '../../utils/exportUtils'
import { refreshAvailableModelsAndEngines } from '../../utils/modelDiscovery'
import { Concept2DPanel } from './Concept2DPanel'
import { StepGuideCard } from '../Toolbar/StepGuideCard'

type TrellisPreset = 'fast' | 'game-ready' | 'max-detail'

export const AIChatPanel: React.FC = () => {
  const pipelineStage = useEditorStore((s) => s.pipelineStage)
  const setPipelineStage = useEditorStore((s) => s.setPipelineStage)
  const referenceImage = useEditorStore((s) => s.referenceImage)
  const settings = useEditorStore((s) => s.settings)
  const updateSettings = useEditorStore((s) => s.updateSettings)
  const setSettingsModalOpen = useEditorStore((s) => s.setSettingsModalOpen)
  const setExportModalOpen = useEditorStore((s) => s.setExportModalOpen)
  const nodes = useEditorStore((s) => s.nodes)
  const rootIds = useEditorStore((s) => s.rootIds)
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const totalTriangles = useEditorStore((s) => s.totalTriangles)
  const importedGlbName = useEditorStore((s) => s.importedGlbName)
  const importGlbBufferToScene = useEditorStore((s) => s.importGlbBufferToScene)
  const activeLocalGpuJob = useEditorStore((s) => s.activeLocalGpuJob)
  const setActiveLocalGpuJob = useEditorStore((s) => s.setActiveLocalGpuJob)
  const setLastLocalComfyJobType = useEditorStore((s) => s.setLastLocalComfyJobType)
  const activeProjectFolder = useEditorStore((s) => s.activeProjectFolder)
  const saveCurrentProject = useEditorStore((s) => s.saveCurrentProject)

  const saveModelToProjectFolder = async (buffer: ArrayBuffer, filename: string) => {
    const api = window.promptrig3d ?? window.forge3d
    if (!activeProjectFolder || !api?.saveProjectAsset) return
    try {
      await api.saveProjectAsset(activeProjectFolder, 'models', filename, buffer)
    } catch {
      // Non-fatal
    }
  }

  const [trellisPreset, setTrellisPreset] = useState<TrellisPreset>('game-ready')
  const [targetTriangles, setTargetTriangles] = useState<number>(120000)
  const [bakePbrUv, setBakePbrUv] = useState<boolean>(true)
  const [bakeNormalAndAo, setBakeNormalAndAo] = useState<boolean>(true)
  const [useRemeshSolid, setUseRemeshSolid] = useState<boolean>(true)
  const [remeshResolution, setRemeshResolution] = useState<512 | 768>(512)
  const [showAdvanced3D, setShowAdvanced3D] = useState(false)
  const [hi3dResolution, setHi3dResolution] = useState<Hi3DResolution>(settings.hi3dResolution || '1024')
  const [hi3dWeightDtype, setHi3dWeightDtype] = useState<Hi3DWeightDtype>(
    settings.hi3dWeightDtype || 'fp8'
  )
  const [hi3dDecimate, setHi3dDecimate] = useState(true)
  const [isRunning, setIsRunning] = useState(false)
  const [statusText, setStatusText] = useState('')
  const [errorText, setErrorText] = useState<string | null>(null)
  const [installedPacks, setInstalledPacks] = useState<Set<Local3DPackId>>(new Set())
  const [engineRunning, setEngineRunning] = useState(false)
  const [motionPrompt, setMotionPrompt] = useState('Idle breathing animation, subtle arm movement')

  const abortRef = useRef<AbortController | null>(null)
  const glbInputRef = useRef<HTMLInputElement | null>(null)

  const checkPacks = async () => {
    const api = window.promptrig3d ?? window.forge3d
    if (!api?.getLocal3DEngineStatus) return
    try {
      const status = await api.getLocal3DEngineStatus(settings.comfyuiUrl)
      setEngineRunning(status.running)
      setInstalledPacks(new Set(status.installedPacks.map((p) => p.id)))
    } catch {
      // Ignore if running without Electron
    }
  }

  useEffect(() => {
    void checkPacks()
  }, [settings.comfyuiUrl, pipelineStage])

  const ensureEngineRunning = async () => {
    const api = window.promptrig3d ?? window.forge3d
    if (api?.startLocal3DEngine && !engineRunning) {
      setStatusText('Starting local ComfyUI engine...')
      const res = await api.startLocal3DEngine({ comfyuiUrl: settings.comfyuiUrl })
      if (!res.success) {
        throw new Error(res.error || 'Could not start ComfyUI.')
      }
      setEngineRunning(true)
      void refreshAvailableModelsAndEngines()
    }
  }

  const handleGenerateTrellis = async () => {
    if (!referenceImage) {
      setErrorText('No reference image yet. Go back to Step 1 and create or import an image first.')
      return
    }
    if (activeLocalGpuJob) {
      setErrorText(`GPU is busy with "${activeLocalGpuJob.label}".`)
      return
    }

    setErrorText(null)
    setIsRunning(true)
    const abort = new AbortController()
    abortRef.current = abort

    try {
      await ensureEngineRunning()
      setActiveLocalGpuJob({
        source: 'comfy-3d',
        label: `Image → 3D (Trellis 2 · ${trellisPreset})`,
        startedAt: Date.now()
      })

      setStatusText('Clearing VRAM before Trellis 2...')
      await freeComfyUIMemory(settings.comfyuiUrl)

      const hasBiRefNet = installedPacks.has('img2d-birefnet')
      setStatusText(
        hasBiRefNet
          ? 'Preparing image for official BiRefNet cutout...'
          : 'Preparing clean centered cutout (prevents box artifacts)...'
      )
      const prepared = await prepareReferenceImageFor3D(referenceImage, {
        outputSize: 1024,
        paddingRatio: 0.05,
        skipLocalBgRemoval: hasBiRefNet
      })

      const useComfyBiRefNet = hasBiRefNet && !prepared.alreadyTransparent

      setStatusText(
        useComfyBiRefNet
          ? 'Uploading image (BiRefNet cutout runs inside ComfyUI)...'
          : 'Uploading clean cutout to ComfyUI...'
      )
      const uploaded = await uploadImageToComfyUI(
        settings.comfyuiUrl,
        prepared.dataUrl,
        `concept_${Date.now()}.png`,
        abort.signal
      )

      const workflow = buildImageTo3DWorkflow(uploaded.filename, trellisPreset, {
        targetTriangles,
        bakePbrUv,
        bakeNormalAndAo,
        useRemeshSolid,
        remeshResolution,
        useComfyBiRefNet
      })

      const clientId = `promptrig3d-${Date.now()}`
      const promptId = await queueComfyWorkflow(settings.comfyuiUrl, workflow, clientId, abort.signal)
      setStatusText('Generating 3D mesh on GPU (Trellis 2)...')

      const outputs = await pollComfyJob(
        settings.comfyuiUrl,
        promptId,
        (p) => setStatusText(p.statusText || 'Generating 3D mesh...'),
        abort.signal,
        clientId
      )

      const glbOut = outputs.find((o) => /\.glb$/i.test(o.filename)) ?? outputs[0]
      if (!glbOut) {
        throw new Error('Trellis 2 finished, but returned no .GLB file.')
      }

      setStatusText('Downloading, saving to project folder & importing .GLB...')
      const { arrayBuffer } = await downloadComfyOutput(settings.comfyuiUrl, glbOut, abort.signal)
      await saveModelToProjectFolder(arrayBuffer, `trellis2_${Date.now()}.glb`)
      await importGlbBufferToScene(arrayBuffer, glbOut.filename)
      saveCurrentProject()
      setLastLocalComfyJobType('comfy-3d')
      setStatusText('Saved in models/! You can now refine with Hi3D v1.0 or go to Step 3.')
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setStatusText('Cancelled.')
      } else {
        setErrorText(err instanceof Error ? err.message : String(err))
      }
    } finally {
      setIsRunning(false)
      abortRef.current = null
      setActiveLocalGpuJob(null)
    }
  }

  const handleRefineHi3D = async () => {
    if (!referenceImage) {
      setErrorText('Hi3D v1.0 needs the matching reference image from Step 1 (same orientation).')
      return
    }
    if (rootIds.length === 0) {
      setErrorText('Generate or import a coarse 3D mesh first before refining with Hi3D v1.0.')
      return
    }
    if (activeLocalGpuJob) {
      setErrorText(`GPU is busy with "${activeLocalGpuJob.label}".`)
      return
    }

    setErrorText(null)
    setIsRunning(true)
    const abort = new AbortController()
    abortRef.current = abort

    try {
      await ensureEngineRunning()
      setActiveLocalGpuJob({
        source: 'comfy-refine',
        label: `Hi3D v1.0 Refine (${hi3dResolution}³ · ${hi3dWeightDtype})`,
        startedAt: Date.now()
      })

      setStatusText('Freeing VRAM so Hi3D v1.0 fits cleanly...')
      await freeComfyUIMemory(settings.comfyuiUrl)

      setStatusText('Exporting current coarse mesh...')
      const coarseBuffer = await exportSceneToArrayBuffer(nodes, rootIds, selectedIds, {
        format: 'glb',
        pivotBottomCenter: false,
        selectedOnly: false
      })
      const coarseBlob = new Blob([coarseBuffer], { type: 'model/gltf-binary' })

      setStatusText('Preparing clean centered reference cutout for Hi3D v1.0...')
      const prepared = await prepareReferenceImageFor3D(referenceImage, {
        outputSize: 1024,
        paddingRatio: 0.1
      })

      setStatusText('Uploading coarse mesh + reference cutout to ComfyUI...')
      const [imgFile, meshFile] = await Promise.all([
        uploadImageToComfyUI(
          settings.comfyuiUrl,
          prepared.dataUrl,
          `hi3d_ref_${Date.now()}.png`,
          abort.signal
        ),
        uploadBinaryToComfyUI(
          settings.comfyuiUrl,
          coarseBlob,
          `hi3d_coarse_${Date.now()}.glb`,
          abort.signal
        )
      ])

      const workflow = buildHi3DRefineWorkflow(imgFile.filename, meshFile.filename, {
        resolution: hi3dResolution,
        weightDtype: hi3dWeightDtype,
        targetFaceCount: hi3dDecimate ? targetTriangles : undefined
      })

      const clientId = `promptrig-hi3d-${Date.now()}`
      const promptId = await queueComfyWorkflow(settings.comfyuiUrl, workflow, clientId, abort.signal)
      setStatusText(`Refining geometry with Hi3D v1.0 (${hi3dResolution}³ · ${hi3dWeightDtype})...`)

      const outputs = await pollComfyJob(
        settings.comfyuiUrl,
        promptId,
        (p) => setStatusText(p.statusText || 'Refining mesh with Hi3D v1.0...'),
        abort.signal,
        clientId
      )

      const glbOut = outputs.find((o) => /\.glb$/i.test(o.filename)) ?? outputs[0]
      if (!glbOut) {
        throw new Error('Hi3D v1.0 finished, but returned no refined .GLB file.')
      }

      setStatusText('Saving refined .GLB to project folder & importing...')
      const { arrayBuffer } = await downloadComfyOutput(settings.comfyuiUrl, glbOut, abort.signal)
      await saveModelToProjectFolder(arrayBuffer, `hi3d_${hi3dResolution}_${Date.now()}.glb`)
      await importGlbBufferToScene(arrayBuffer, glbOut.filename)
      saveCurrentProject()
      setLastLocalComfyJobType('comfy-refine')
      setStatusText('Hi3D v1.0 mesh saved in models/ and loaded in viewport!')
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setStatusText('Cancelled.')
      } else {
        setErrorText(err instanceof Error ? err.message : String(err))
      }
    } finally {
      setIsRunning(false)
      abortRef.current = null
      setActiveLocalGpuJob(null)
    }
  }

  const handleCancel = async () => {
    abortRef.current?.abort()
    await interruptComfyJob(settings.comfyuiUrl).catch(() => {})
  }

  const handleImportGlb = async (file: File) => {
    try {
      const buf = await file.arrayBuffer()
      await importGlbBufferToScene(buf, file.name)
      setStatusText(`Imported ${file.name}`)
      setErrorText(null)
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err))
    }
  }

  const trellisInstalled = installedPacks.has('mesh-trellis2')
  const hi3dInstalled = installedPacks.has('refiner-hi3d')
  const miaInstalled = installedPacks.has('rig-mia')
  const hymotionInstalled = installedPacks.has('anim-hymotion')

  return (
    <aside className="w-[340px] shrink-0 bg-slate-900 border-r border-slate-800 flex flex-col h-full min-h-0">
      {/* Compact panel header */}
      <div className="h-10 px-3 border-b border-slate-800 flex items-center justify-between shrink-0 bg-slate-950/60">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-100 truncate">Local GPU Studio</span>
        </div>
        <button
          type="button"
          onClick={() => setSettingsModalOpen(true)}
          className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100 transition"
          title="Local Models & GPU Settings"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Step 1: 2D Concept */}
      {pipelineStage === 'concept_2d' && <Concept2DPanel />}

      {/* Step 2: 3D Mesh (Trellis 2 + Hi3D v1.0) */}
      {pipelineStage === 'mesh_3d' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          <StepGuideCard
            step={2}
            title="Generate 3D Mesh & Refine"
            description="Turn your Step 1 reference image into a 3D mesh with Trellis 2, then optionally sharpen fine geometry with Hi3D v1.0 (Sparc3D)."
            tips={[
              'Always generate the coarse base mesh with Trellis 2 first.',
              'Then run Hi3D v1.0 with the exact same reference image for crisp details.'
            ]}
            statusLabel={importedGlbName ? 'Mesh ready' : referenceImage ? 'Ready to run' : 'Needs Step 1 image'}
            ready={Boolean(importedGlbName) || rootIds.length > 0}
            nextLabel="Next: Topology & Export"
            onNext={() => setPipelineStage('texture_topo')}
          />

          {/* Trellis 2 base generator */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-100 flex items-center gap-1.5">
                <Box className="w-3.5 h-3.5 text-sky-400" />
                1. Base Mesh (Trellis 2)
              </span>
              {!trellisInstalled && (
                <button
                  type="button"
                  onClick={() => setSettingsModalOpen(true)}
                  className="text-[10px] text-amber-300 underline"
                >
                  Install
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1">
              {(['fast', 'game-ready', 'max-detail'] as TrellisPreset[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setTrellisPreset(preset)
                    if (preset === 'fast') {
                      setTargetTriangles(50000)
                      setRemeshResolution(512)
                    } else if (preset === 'max-detail') {
                      setTargetTriangles(500000)
                      setRemeshResolution(768)
                    } else {
                      setTargetTriangles(120000)
                      setRemeshResolution(512)
                    }
                  }}
                  className={`py-1.5 px-1 rounded text-[10px] font-medium border transition ${
                    trellisPreset === preset
                      ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {preset === 'fast' ? 'Fast (50k)' : preset === 'game-ready' ? 'Game (120k)' : 'Hero (500k)'}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-[10px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useRemeshSolid}
                  onChange={(e) => setUseRemeshSolid(e.target.checked)}
                  className="accent-sky-500"
                />
                Watertight Solid Remesh before Decimate (prevents holes & missing limbs)
              </label>
              <label className="flex items-center gap-2 text-[10px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bakePbrUv}
                  onChange={(e) => setBakePbrUv(e.target.checked)}
                  className="accent-sky-500"
                />
                Bake 2048px UV PBR Texture (albedo + metallic + roughness)
              </label>
              {bakePbrUv && (
                <label className="flex items-center gap-2 text-[10px] text-slate-300 cursor-pointer pl-4">
                  <input
                    type="checkbox"
                    checked={bakeNormalAndAo}
                    onChange={(e) => setBakeNormalAndAo(e.target.checked)}
                    className="accent-sky-500"
                  />
                  Also bake Normal Map (2048px) + Ambient Occlusion (1024px)
                </label>
              )}
            </div>

            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={isRunning || !referenceImage || !trellisInstalled}
                onClick={() => void handleGenerateTrellis()}
                className="flex-1 py-2 px-3 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
              >
                {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Box className="w-3.5 h-3.5" />}
                {trellisInstalled ? 'Generate Base 3D Mesh' : 'Install Trellis 2 first'}
              </button>

              <input
                ref={glbInputRef}
                type="file"
                accept=".glb"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void handleImportGlb(file)
                  e.target.value = ''
                }}
              />
              <button
                type="button"
                onClick={() => glbInputRef.current?.click()}
                className="px-2.5 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10px] flex items-center gap-1"
                title="Import existing .GLB mesh"
              >
                <Upload className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Hi3D v1.0 Refiner */}
          <div className="rounded-lg border border-indigo-900/60 bg-indigo-950/20 p-2.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-indigo-200 flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5 text-indigo-400" />
                2. Refine Details (Hi3D v1.0)
              </span>
              {!hi3dInstalled && (
                <button
                  type="button"
                  onClick={() => setSettingsModalOpen(true)}
                  className="text-[10px] text-amber-300 underline"
                >
                  Install
                </button>
              )}
            </div>

            <p className="text-[10px] text-slate-300 leading-relaxed">
              Multi-pass Sparc3D refiner that sharpens silhouettes, removes holes, and adds crisp
              surface detail. Uses your current mesh + matching Step 1 image.
            </p>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setHi3dResolution('1024')
                  setHi3dWeightDtype('fp8')
                  updateSettings({ hi3dResolution: '1024', hi3dWeightDtype: 'fp8' })
                }}
                className={`p-1.5 rounded text-left border transition ${
                  hi3dResolution === '1024'
                    ? 'bg-indigo-600/25 border-indigo-400 text-indigo-100'
                    : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="text-[10px] font-semibold">1024³ · Best Quality</div>
                <div className="text-[9px] opacity-80">2-pass · fp8 (~12 GB safe)</div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setHi3dResolution('512')
                  setHi3dWeightDtype('fp16')
                  updateSettings({ hi3dResolution: '512', hi3dWeightDtype: 'fp16' })
                }}
                className={`p-1.5 rounded text-left border transition ${
                  hi3dResolution === '512'
                    ? 'bg-indigo-600/25 border-indigo-400 text-indigo-100'
                    : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="text-[10px] font-semibold">512³ · Fast & Safe</div>
                <div className="text-[9px] opacity-80">1-pass · fp16</div>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowAdvanced3D((v) => !v)}
              className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-slate-200"
            >
              {showAdvanced3D ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              Advanced
            </button>

            {showAdvanced3D && (
              <div className="rounded bg-slate-900/80 border border-slate-800 p-2 space-y-2 text-[10px]">
                <label className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Weight Precision</span>
                  <select
                    value={hi3dWeightDtype}
                    onChange={(e) => setHi3dWeightDtype(e.target.value as Hi3DWeightDtype)}
                    className="rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-200"
                  >
                    <option value="fp8">fp8 (Lower VRAM)</option>
                    <option value="fp16">fp16 (Higher precision)</option>
                  </select>
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Remesh Grid</span>
                  <select
                    value={remeshResolution}
                    onChange={(e) => setRemeshResolution(Number(e.target.value) as 512 | 768)}
                    className="rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-200"
                  >
                    <option value={512}>512 (Fast & Clean · 12 GB safe)</option>
                    <option value={768}>768 (Official Hero Quality)</option>
                  </select>
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Target Faces (Decimate)</span>
                  <input
                    type="number"
                    step={10000}
                    min={10000}
                    max={700000}
                    value={targetTriangles}
                    onChange={(e) => setTargetTriangles(Number(e.target.value))}
                    className="w-24 rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-200"
                  />
                </label>
                <label className="flex items-center gap-2 text-slate-300">
                  <input
                    type="checkbox"
                    checked={hi3dDecimate}
                    onChange={(e) => setHi3dDecimate(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  Auto-decimate after Hi3D refinement
                </label>
                <p className="text-[9px] text-amber-300/80">
                  Note: 1536³ (Pass 3) is disabled because it requires 24 GB+ VRAM.
                </p>
              </div>
            )}

            <button
              type="button"
              disabled={isRunning || !hi3dInstalled || !referenceImage || rootIds.length === 0}
              onClick={() => void handleRefineHi3D()}
              className="w-full py-2 px-3 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <Wand2 className="w-3.5 h-3.5" />
              {hi3dInstalled
                ? `Refine Mesh (${hi3dResolution}³ · ${hi3dWeightDtype})`
                : 'Install Hi3D v1.0 in Settings first'}
            </button>
          </div>

          {isRunning && (
            <div className="flex gap-2">
              <div className="flex-1 rounded bg-sky-950/60 border border-sky-700/60 px-2.5 py-2 text-[10px] text-sky-200 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span className="truncate">{statusText}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleCancel()}
                className="px-2.5 rounded bg-rose-950/80 border border-rose-700/60 text-rose-200 text-[10px]"
              >
                Cancel
              </button>
            </div>
          )}

          {!isRunning && statusText && !errorText && (
            <p className="text-[10px] text-emerald-300">{statusText}</p>
          )}
          {errorText && (
            <div className="rounded bg-rose-950/60 border border-rose-800/70 px-2.5 py-2 text-[10px] text-rose-200">
              {errorText}
            </div>
          )}
        </div>
      )}

      {/* Step 3: Topology & Export */}
      {pipelineStage === 'texture_topo' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          <StepGuideCard
            step={3}
            title="Check Topology & Export"
            description="Inspect triangle count and silhouette in the 3D viewport. Export a game-ready .GLB or quad-preserving .OBJ for Blender."
            tips={[
              'Toggle wireframe in the top toolbar to inspect mesh flow.',
              'If details look soft, jump back to Step 2 and run Hi3D v1.0 at 1024³.'
            ]}
            statusLabel={`${totalTriangles.toLocaleString('en-US')} tris`}
            ready={rootIds.length > 0}
            nextLabel="Next: Auto-Rigging"
            onNext={() => setPipelineStage('rigging')}
          />

          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-100">
              <Layers className="w-3.5 h-3.5 text-sky-400" />
              Scene Summary
            </div>
            <div className="grid grid-cols-2 gap-2 text-[10px]">
              <div className="rounded bg-slate-900 border border-slate-800 p-2">
                <div className="text-slate-500">Triangles</div>
                <div className="text-slate-100 font-mono font-semibold">
                  {totalTriangles.toLocaleString('en-US')}
                </div>
              </div>
              <div className="rounded bg-slate-900 border border-slate-800 p-2">
                <div className="text-slate-500">Active Mesh</div>
                <div className="text-slate-100 truncate font-medium">
                  {importedGlbName ?? (rootIds.length > 0 ? 'Scene Mesh' : 'None')}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setExportModalOpen(true, 'glb')}
              className="w-full py-2 px-3 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" />
              Export (.GLB / .OBJ Quads / .FBX)
            </button>
          </div>
        </div>
      )}

      {/* Step 4: Rigging (MIA) */}
      {pipelineStage === 'rigging' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          <StepGuideCard
            step={4}
            title="Auto-Rig Character (MIA)"
            description="Automatically generates a skeleton and skin weights inside your character mesh using Make It Animatable (MIA) locally in ComfyUI."
            tips={[
              'Works best with humanoid characters in an A-pose or T-pose.',
              'Export your mesh first if you prefer manual rigging in Blender.'
            ]}
            statusLabel={miaInstalled ? 'Pack installed' : 'Needs install'}
            ready={miaInstalled}
            nextLabel="Next: Animation & FBX"
            onNext={() => setPipelineStage('animation')}
          />
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2">
            <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-200">
              <Bone className="w-3.5 h-3.5 text-sky-400" />
              MIA – Make It Animatable
            </div>
            <p className="text-[10px] text-slate-400 leading-relaxed">
              Status: {miaInstalled ? 'Ready once custom nodes are wired.' : 'Not installed yet.'}
            </p>
            <button
              type="button"
              onClick={() => {
                try {
                  buildAutoRigWorkflow('mesh.glb')
                } catch (err) {
                  setErrorText(err instanceof Error ? err.message : String(err))
                }
              }}
              className="w-full py-1.5 px-3 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium"
            >
              Check Auto-Rig Status
            </button>
            {errorText && (
              <p className="text-[10px] text-amber-300 bg-amber-950/30 border border-amber-800/60 rounded p-2">
                {errorText}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Step 5: Animation (HY-Motion) */}
      {pipelineStage === 'animation' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          <StepGuideCard
            step={5}
            title="Animate & Export (.FBX)"
            description="Generate walk, idle, or attack animations from simple English text with HY-Motion 1.0 Lite, then export directly for Unity/Unreal/Blender."
            tips={[
              'Short, clear prompts like "slow walk cycle" or "wave hello" work best.'
            ]}
            statusLabel={hymotionInstalled ? 'Pack installed' : 'Needs install'}
            ready={hymotionInstalled}
          />
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2">
            <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-200">
              <Film className="w-3.5 h-3.5 text-sky-400" />
              HY-Motion 1.0 Lite
            </div>
            <textarea
              rows={2}
              value={motionPrompt}
              onChange={(e) => setMotionPrompt(e.target.value)}
              className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-100"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  try {
                    buildMotionWorkflow('rigged.glb', motionPrompt)
                  } catch (err) {
                    setErrorText(err instanceof Error ? err.message : String(err))
                  }
                }}
                className="flex-1 py-1.5 px-2.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium"
              >
                Check Motion Status
              </button>
              <button
                type="button"
                onClick={() => setExportModalOpen(true, 'fbx')}
                className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold"
              >
                Export .FBX
              </button>
            </div>
            {errorText && (
              <p className="text-[10px] text-amber-300 bg-amber-950/30 border border-amber-800/60 rounded p-2">
                {errorText}
              </p>
            )}
          </div>
        </div>
      )}
    </aside>
  )
}

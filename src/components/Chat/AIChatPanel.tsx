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
  buildDirect3DV3Workflow,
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
import { t } from '../../utils/i18n'

type TrellisPreset = 'fast' | 'game-ready' | 'max-detail'

export const AIChatPanel: React.FC = () => {
  const pipelineStage = useEditorStore((s) => s.pipelineStage)
  const setPipelineStage = useEditorStore((s) => s.setPipelineStage)
  const referenceImage = useEditorStore((s) => s.referenceImage)
  const settings = useEditorStore((s) => s.settings)
  const lang = settings.language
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

  const saveModelToProjectFolder = async (
    buffer: ArrayBuffer,
    filename: string
  ): Promise<string | undefined> => {
    const api = window.promptrig3d
    if (!activeProjectFolder || !api?.saveProjectAsset) return undefined
    try {
      const res = await api.saveProjectAsset(activeProjectFolder, 'models', filename, buffer)
      return res.success ? `models/${filename}` : undefined
    } catch {
      return undefined
    }
  }

  const [baseMeshModel, setBaseMeshModel] = useState<'trellis2' | 'pixal3d'>('pixal3d')
  const [trellisPreset, setTrellisPreset] = useState<TrellisPreset>('game-ready')
  const [targetTriangles, setTargetTriangles] = useState<number>(120000)
  const [shapeSteps, setShapeSteps] = useState<number>(24)
  const [textureResolution, setTextureResolution] = useState<2048 | 4096>(2048)
  const [pixal3dFov, setPixal3dFov] = useState<number>(49.13)
  const [bakePbrUv, setBakePbrUv] = useState<boolean>(true)
  const [bakeNormalAndAo, setBakeNormalAndAo] = useState<boolean>(true)
  const [useRemeshSolid, setUseRemeshSolid] = useState<boolean>(true)
  const [useDirect3DV3Inline, setUseDirect3DV3Inline] = useState<boolean>(false)
  const [remeshResolution, setRemeshResolution] = useState<512 | 768>(512)
  const [showAdvanced3D, setShowAdvanced3D] = useState(false)
  const [hi3dResolution, setHi3dResolution] = useState<Hi3DResolution>(settings.hi3dResolution || '1024')
  const [hi3dWeightDtype, setHi3dWeightDtype] = useState<Hi3DWeightDtype>(
    settings.hi3dWeightDtype || 'fp8'
  )
  const [hi3dDecimate, setHi3dDecimate] = useState(true)
  const [isRunning, setIsRunning] = useState(false)
  const [statusText, setStatusText] = useState('')
  const [jobPercent, setJobPercent] = useState<number>(0)
  const [activityLog, setActivityLog] = useState<Array<{ time: string; text: string }>>([])
  const [errorText, setErrorText] = useState<string | null>(null)
  const [installedPacks, setInstalledPacks] = useState<Set<Local3DPackId>>(new Set())
  const [engineRunning, setEngineRunning] = useState(false)
  const [motionPrompt, setMotionPrompt] = useState('Idle breathing animation, subtle arm movement')

  const describe3DNode = (nodeId: string | undefined, step?: number, totalSteps?: number): string => {
    const stepSuffix = step !== undefined && totalSteps ? ` (${step}/${totalSteps})` : ''
    switch (nodeId) {
      case '1':
        return t(lang, 'Loading reference image', 'Laster referansebilde')
      case '1a':
      case '1b':
      case '1c':
        return t(lang, 'Removing background with BiRefNet AI', 'Klipper ut bakgrunn med BiRefNet AI')
      case '2':
      case '2a':
      case '2b':
      case '3':
      case '4':
      case '5':
        return t(lang, 'Loading 3D AI model weights into GPU', 'Laster 3D AI-modell inn på grafikkortet')
      case '6':
        return t(lang, 'Analyzing image & projecting features to 3D', 'Analyserer bildet og tilpasser til 3D')
      case '8':
        return t(lang, 'Building coarse 3D structure', 'Bygger grov 3D-struktur') + stepSuffix
      case '9':
        return t(lang, 'Decoding 3D voxel structure', 'Dekoder 3D voksel-struktur')
      case '11':
        return t(lang, 'Sculpting detailed 3D geometry', 'Former detaljert 3D-geometri') + stepSuffix
      case '11a':
      case '11b':
        return t(lang, 'Upsampling 3D shape to 1024³', 'Oppskalerer 3D-form til 1024³') + stepSuffix
      case '12':
        return t(lang, 'Extracting high-poly surface mesh', 'Henter ut høyoppløst 3D-overflate')
      case 'd1':
      case 'd2':
      case 'd3':
      case 'd4':
      case 'd5':
      case 'd6':
      case 'd7':
      case 'd8':
        return t(lang, 'Refining geometry with Direct3D-V3 1.1', 'Forfiner geometri med Direct3D-V3 1.1') + stepSuffix
      case '12r':
        return t(lang, 'Watertight Solid Remesh (removing holes/shells)', 'Solid Remesh (fjerner hull og doble vegger)')
      case '12f':
        return t(lang, 'Filling small surface holes', 'Tetter små hull i overflaten')
      case '13':
        return t(lang, 'Optimizing triangle count (Decimate)', 'Optimaliserer antall trekanter (Decimate)')
      case '14':
      case '21':
      case '14s':
        return t(lang, 'Smoothing surface normals', 'Jevner ut normaler')
      case '16':
        return t(lang, 'Painting PBR colors & materials', 'Maler PBR-farger og materialer') + stepSuffix
      case '17':
        return t(lang, 'Decoding 3D PBR texture volume', 'Dekoder 3D PBR-tekstur')
      case '18':
        return t(lang, 'Unwrapping UV atlas', 'Lager UV-kart (Unwrap)')
      case '19':
        return t(lang, 'Baking albedo, metallic & roughness maps', 'Baker farge, metall og roughness')
      case '19n':
        return t(lang, 'Baking tangent-space Normal Map', 'Baker Normal Map')
      case '19a':
        return t(lang, 'Baking Ambient Occlusion (AO)', 'Baker Ambient Occlusion (AO)')
      case '20':
        return t(lang, 'Applying PBR textures to mesh', 'Legger PBR-teksturer på modellen')
      case '22':
        return t(lang, 'Saving game-ready .GLB file', 'Lagrer spillklar .GLB-fil')
      default:
        return nodeId
          ? `${t(lang, 'Running step', 'Kjører steg')} ${nodeId}${stepSuffix}`
          : t(lang, 'Working on GPU', 'Jobber på GPU') + stepSuffix
    }
  }

  const pushLog = (text: string) => {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    setActivityLog((prev) => {
      if (prev.length > 0 && prev[prev.length - 1].text === text) return prev
      // Avoid spamming consecutive step updates for the same node
      const lastPrefix = prev[prev.length - 1]?.text.split(' (')[0]
      const nextPrefix = text.split(' (')[0]
      if (prev.length > 0 && lastPrefix === nextPrefix && text.includes('(')) {
        return [...prev.slice(0, -1), { time, text }]
      }
      return [...prev.slice(-19), { time, text }]
    })
  }

  const abortRef = useRef<AbortController | null>(null)
  const glbInputRef = useRef<HTMLInputElement | null>(null)

  const checkPacks = async () => {
    const api = window.promptrig3d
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
    const api = window.promptrig3d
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
    setActivityLog([])
    setJobPercent(5)
    pushLog(t(lang, 'Starting 3D generation job...', 'Starter 3D-generering...'))
    setIsRunning(true)
    const abort = new AbortController()
    abortRef.current = abort

    try {
      await ensureEngineRunning()
      const activeMeshModel =
        baseMeshModel === 'pixal3d'
          ? installedPacks.has('mesh-pixal3d')
            ? 'pixal3d'
            : 'trellis2'
          : installedPacks.has('mesh-trellis2')
          ? 'trellis2'
          : 'pixal3d'
      setActiveLocalGpuJob({
        source: 'comfy-3d',
        label: `Image → 3D (${activeMeshModel === 'pixal3d' ? 'Pixal3D' : 'TRELLIS.2'} · ${trellisPreset})`,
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
        // Exact match to official Comfy-Org ImageCropToMask pad_factor=1.1: (1 - 1/1.1)/2 ≈ 0.0455
        paddingRatio: 0.0455,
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

      const direct3dInstalledNow = installedPacks.has('refiner-direct3dv3')
      const workflow = buildImageTo3DWorkflow(uploaded.filename, trellisPreset, {
        meshModel: activeMeshModel,
        targetTriangles,
        shapeSteps,
        textureResolution,
        bakePbrUv,
        bakeNormalAndAo,
        useRemeshSolid,
        useFillHoles: false,
        useDirect3DV3Refine: direct3dInstalledNow && useDirect3DV3Inline && trellisPreset !== 'fast',
        pixal3dFov,
        remeshResolution,
        useComfyBiRefNet
      })

      const clientId = `promptrig3d-${Date.now()}`
      const promptId = await queueComfyWorkflow(settings.comfyuiUrl, workflow, clientId, abort.signal)
      setStatusText('Generating 3D mesh on GPU (Trellis 2)...')

      const outputs = await pollComfyJob(
        settings.comfyuiUrl,
        promptId,
        (p) => {
          const msg = describe3DNode(p.nodeId, p.step, p.totalSteps)
          setStatusText(msg)
          if (typeof p.percent === 'number' && p.percent > 0) {
            setJobPercent(p.percent)
          }
          pushLog(msg)
        },
        abort.signal,
        clientId
      )
      setJobPercent(100)
      pushLog(t(lang, 'Done! Importing .GLB into viewport...', 'Ferdig! Importerer .GLB i 3D-visningen...'))

      const glbOut = outputs.find((o) => /\.glb$/i.test(o.filename)) ?? outputs[0]
      if (!glbOut) {
        throw new Error('Trellis 2 finished, but returned no .GLB file.')
      }

      setStatusText('Downloading, saving to project folder & importing .GLB...')
      const { arrayBuffer } = await downloadComfyOutput(settings.comfyuiUrl, glbOut, abort.signal)
      const savedName = `${activeMeshModel}_${Date.now()}.glb`
      const relModel = await saveModelToProjectFolder(arrayBuffer, savedName)
      await importGlbBufferToScene(arrayBuffer, savedName, {
        replaceScene: true,
        sourceModelFile: relModel
      })
      saveCurrentProject()
      setLastLocalComfyJobType('comfy-3d')
      setStatusText(
        t(
          lang,
          'Saved in models/! You can inspect/export in Step 3.',
          'Lagret i models/! Du kan inspisere og eksportere i Steg 3.'
        )
      )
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

  const handleRefineDirect3DV3 = async () => {
    if (!referenceImage) {
      setErrorText(
        t(
          lang,
          'Direct3D-V3 1.1 needs the matching reference image from Step 1 (same orientation).',
          'Direct3D-V3 1.1 trenger referansebildet fra Steg 1 (samme retning).'
        )
      )
      return
    }
    if (rootIds.length === 0) {
      setErrorText(
        t(
          lang,
          'Generate or import a base 3D mesh first before refining with Direct3D-V3 1.1.',
          'Lag eller importer en base 3D-modell først før du forfiner med Direct3D-V3 1.1.'
        )
      )
      return
    }
    if (activeLocalGpuJob) {
      setErrorText(`GPU is busy with "${activeLocalGpuJob.label}".`)
      return
    }

    setErrorText(null)
    setActivityLog([])
    setJobPercent(5)
    pushLog(t(lang, 'Starting 3D generation job...', 'Starter 3D-generering...'))
    setIsRunning(true)
    const abort = new AbortController()
    abortRef.current = abort

    try {
      await ensureEngineRunning()
      setActiveLocalGpuJob({
        source: 'comfy-refine',
        label: `Direct3D-V3 1.1 INT8 (${hi3dResolution}³)`,
        startedAt: Date.now()
      })

      setStatusText(t(lang, 'Freeing VRAM before Direct3D-V3...', 'Tømmer VRAM før Direct3D-V3...'))
      await freeComfyUIMemory(settings.comfyuiUrl)

      setStatusText(t(lang, 'Exporting current base mesh...', 'Eksporterer nåværende base-modell...'))
      const coarseBuffer = await exportSceneToArrayBuffer(nodes, rootIds, selectedIds, {
        format: 'glb',
        pivotBottomCenter: false,
        selectedOnly: false
      })
      const coarseBlob = new Blob([coarseBuffer], { type: 'model/gltf-binary' })

      const hasBiRefNet = installedPacks.has('img2d-birefnet')
      const prepared = await prepareReferenceImageFor3D(referenceImage, {
        outputSize: 1024,
        paddingRatio: 0.08,
        skipLocalBgRemoval: hasBiRefNet
      })

      setStatusText(t(lang, 'Uploading mesh + reference image to ComfyUI...', 'Laster opp modell + referansebilde til ComfyUI...'))
      const [imgFile, meshFile] = await Promise.all([
        uploadImageToComfyUI(
          settings.comfyuiUrl,
          prepared.dataUrl,
          `d3dv3_ref_${Date.now()}.png`,
          abort.signal
        ),
        uploadBinaryToComfyUI(
          settings.comfyuiUrl,
          coarseBlob,
          `d3dv3_coarse_${Date.now()}.glb`,
          abort.signal,
          '3d'
        )
      ])

      const modelFileParam = meshFile.subfolder
        ? `${meshFile.subfolder}/${meshFile.filename}`
        : meshFile.filename
      const workflow = buildDirect3DV3Workflow(imgFile.filename, modelFileParam, {
        resolution: hi3dResolution,
        steps: 16,
        targetFaceCount: hi3dDecimate ? targetTriangles : undefined
      })

      const clientId = `promptrig-d3dv3-${Date.now()}`
      const promptId = await queueComfyWorkflow(settings.comfyuiUrl, workflow, clientId, abort.signal)
      setStatusText(`Refining geometry with Direct3D-V3 1.1 INT8 (${hi3dResolution}³)...`)

      const outputs = await pollComfyJob(
        settings.comfyuiUrl,
        promptId,
        (p) => setStatusText(p.statusText || 'Refining mesh with Direct3D-V3 1.1...'),
        abort.signal,
        clientId
      )

      const glbOut = outputs.find((o) => /\.glb$/i.test(o.filename)) ?? outputs[0]
      if (!glbOut) {
        throw new Error('Direct3D-V3 1.1 finished, but returned no refined .GLB file.')
      }

      setStatusText(t(lang, 'Saving refined .GLB to models/ & importing...', 'Lagrer forfinet .GLB i models/ og importerer...'))
      const { arrayBuffer } = await downloadComfyOutput(settings.comfyuiUrl, glbOut, abort.signal)
      const savedName = `direct3dv3_${hi3dResolution}_${Date.now()}.glb`
      const relModel = await saveModelToProjectFolder(arrayBuffer, savedName)
      await importGlbBufferToScene(arrayBuffer, savedName, {
        replaceScene: true,
        sourceModelFile: relModel
      })
      saveCurrentProject()
      setLastLocalComfyJobType('comfy-refine')
      setStatusText(
        t(
          lang,
          'Direct3D-V3 1.1 geometry saved in models/! (Note: standalone pass outputs untextured geometry — enable inline checkbox in Card 1 to keep full 2K/4K PBR textures!)',
          'Direct3D-V3 1.1-modell lagret i models/! (Tips: huk av Direct3D-V3 i boks 1 for å beholde full 2K/4K PBR-tekstur på den forfinede geometrien!)'
        )
      )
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
      const safeName = `imported_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]+/g, '_')}`
      const relModel = await saveModelToProjectFolder(buf, safeName)
      await importGlbBufferToScene(buf, file.name, { sourceModelFile: relModel })
      saveCurrentProject()
      setStatusText(`Imported ${file.name}`)
      setErrorText(null)
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err))
    }
  }

  const trellisInstalled = installedPacks.has('mesh-trellis2')
  const pixal3dInstalled = installedPacks.has('mesh-pixal3d')
  const direct3dInstalled = installedPacks.has('refiner-direct3dv3')
  const miaInstalled = installedPacks.has('rig-mia')
  const hymotionInstalled = installedPacks.has('anim-hymotion')

  return (
    <aside className="w-[340px] shrink-0 bg-slate-900 border-r border-slate-800 flex flex-col h-full min-h-0">
      {/* Compact panel header */}
      <div className="h-10 px-3 border-b border-slate-800 flex items-center justify-between shrink-0 bg-slate-950/60">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-100 truncate">
            {t(lang, 'Local GPU Studio', 'Lokal GPU-studio')}
          </span>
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
            title={t(lang, 'Generate 3D Mesh & PBR', 'Lag 3D-modell & PBR')}
            description={t(
              lang,
              'Turn your Step 1 reference image into a solid 3D mesh with full 2048px PBR textures using TRELLIS.2.',
              'Gjør om referansebildet fra Steg 1 til en solid 3D-modell med fulle 2048px PBR-teksturer med TRELLIS.2.'
            )}
            tips={[
              t(lang, 'Game (120k) gives the best balance for game engines.', 'Game (120k) gir best balanse for spillmotorer.'),
              t(lang, 'Keep Solid Remesh enabled to prevent holes and missing limbs.', 'Behold Solid Remesh på for å hindre hull og manglende lemmer.')
            ]}
            statusLabel={
              importedGlbName
                ? t(lang, 'Mesh ready', 'Modell klar')
                : referenceImage
                ? t(lang, 'Ready to run', 'Klar til kjøring')
                : t(lang, 'Needs Step 1 image', 'Trenger bilde fra Steg 1')
            }
            ready={Boolean(importedGlbName) || rootIds.length > 0}
            nextLabel={t(lang, 'Next: Topology & Export', 'Neste: Topologi & Eksport')}
            onNext={() => setPipelineStage('texture_topo')}
          />

          {/* Trellis 2 base generator */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-100 flex items-center gap-1.5">
                <Box className="w-3.5 h-3.5 text-sky-400" />
                {t(lang, '1. Base Mesh (Image → 3D)', '1. Base-modell (Bilde → 3D)')}
              </span>
              {!pixal3dInstalled && !trellisInstalled && (
                <button
                  type="button"
                  onClick={() => setSettingsModalOpen(true)}
                  className="text-[10px] text-amber-300 underline"
                >
                  {t(lang, 'Install', 'Installer')}
                </button>
              )}
            </div>

            {/* Base Model Selector: Pixal3D (Primary) vs TRELLIS.2 (Optional) */}
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => {
                  if (pixal3dInstalled) {
                    setBaseMeshModel('pixal3d')
                  } else {
                    setSettingsModalOpen(true)
                  }
                }}
                className={`py-1.5 px-2 rounded text-[10px] font-semibold border transition text-left ${
                  baseMeshModel === 'pixal3d'
                    ? 'bg-emerald-600/25 border-emerald-500 text-emerald-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Pixal3D</span>
                  {!pixal3dInstalled && (
                    <span className="text-[8px] text-amber-300 font-normal">8.2 GB</span>
                  )}
                </div>
                <div className="text-[8px] font-normal opacity-80">
                  {pixal3dInstalled
                    ? t(lang, 'Default · Best faces!', 'Standard · Best ansikt!')
                    : t(lang, 'Install primary model', 'Installer hovedmodell')}
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (trellisInstalled) {
                    setBaseMeshModel('trellis2')
                  } else {
                    setSettingsModalOpen(true)
                  }
                }}
                className={`py-1.5 px-2 rounded text-[10px] font-semibold border transition text-left ${
                  baseMeshModel === 'trellis2'
                    ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span>TRELLIS.2</span>
                  {!trellisInstalled && (
                    <span className="text-[8px] text-slate-400 font-normal">opt.</span>
                  )}
                </div>
                <div className="text-[8px] font-normal opacity-80">
                  {trellisInstalled
                    ? t(lang, 'Optional alternative', 'Valgfritt alternativ')
                    : t(lang, 'Optional (not installed)', 'Valgfri (ikke installert)')}
                </div>
              </button>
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
                      setShapeSteps(12)
                      setTextureResolution(2048)
                    } else if (preset === 'max-detail') {
                      setTargetTriangles(500000)
                      setRemeshResolution(768)
                      setShapeSteps(36)
                      setTextureResolution(4096)
                    } else {
                      setTargetTriangles(120000)
                      setRemeshResolution(512)
                      setShapeSteps(24)
                      setTextureResolution(2048)
                    }
                  }}
                  className={`py-1.5 px-1 rounded text-[10px] font-medium border transition ${
                    trellisPreset === preset
                      ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {preset === 'fast' ? 'Fast (50k · No Tex)' : preset === 'game-ready' ? 'Game (120k)' : 'Hero (500k)'}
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
                {t(
                  lang,
                  'Watertight Solid Remesh before Decimate (prevents holes & missing limbs)',
                  'Tett Solid Remesh før Decimate (hindrer hull og manglende lemmer)'
                )}
              </label>
              {trellisPreset === 'fast' ? (
                <p className="text-[9px] text-amber-300/85 pl-1">
                  {t(
                    lang,
                    'Fast preview outputs untextured geometry only. Choose Game or Hero for full 2K/4K PBR textures.',
                    'Fast gir kun geometri uten teksturer. Velg Game eller Hero for full 2K/4K PBR-tekstur.'
                  )}
                </p>
              ) : (
                <>
                  {direct3dInstalled && (
                    <label className="flex items-center gap-2 text-[10px] text-indigo-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useDirect3DV3Inline}
                        onChange={(e) => setUseDirect3DV3Inline(e.target.checked)}
                        className="accent-indigo-500"
                      />
                      {t(
                        lang,
                        'Experimental: Direct3D-V3 1.1 INT8 (best for hard armor; may distort beard/face on color photos)',
                        'Eksperimentell: Direct3D-V3 1.1 INT8 (best for hard rustning; kan gi klumper på ansikt/skjegg fra fargefoto)'
                      )}
                    </label>
                  )}
                  <label className="flex items-center gap-2 text-[10px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bakePbrUv}
                      onChange={(e) => setBakePbrUv(e.target.checked)}
                      className="accent-sky-500"
                    />
                    {t(
                      lang,
                      `Bake ${textureResolution}px UV PBR Texture (albedo + metallic + roughness)`,
                      `Bake ${textureResolution}px UV PBR-tekstur (farge + metallic + roughness)`
                    )}
                  </label>
                  {bakePbrUv && (
                    <label className="flex items-center gap-2 text-[10px] text-slate-300 cursor-pointer pl-4">
                      <input
                        type="checkbox"
                        checked={bakeNormalAndAo}
                        onChange={(e) => setBakeNormalAndAo(e.target.checked)}
                        className="accent-sky-500"
                      />
                      {t(
                        lang,
                        `Also bake Normal Map (${textureResolution}px) + AO (1024px)`,
                        `Bake også Normal Map (${textureResolution}px) + AO (1024px)`
                      )}
                    </label>
                  )}
                </>
              )}
            </div>

            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={
                  isRunning ||
                  !referenceImage ||
                  (baseMeshModel === 'pixal3d' ? !pixal3dInstalled : !trellisInstalled)
                }
                onClick={() => void handleGenerateTrellis()}
                className="flex-1 py-2 px-3 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
              >
                {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Box className="w-3.5 h-3.5" />}
                {baseMeshModel === 'pixal3d' && pixal3dInstalled
                  ? t(lang, 'Generate with Pixal3D', 'Lag med Pixal3D')
                  : trellisInstalled
                  ? t(lang, 'Generate with TRELLIS.2', 'Lag med TRELLIS.2')
                  : t(lang, 'Install TRELLIS.2 first', 'Installer TRELLIS.2 først')}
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

          {/* Direct3D-V3 1.1 INT8 Refiner */}
          <div className="rounded-lg border border-indigo-900/60 bg-indigo-950/20 p-2.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-indigo-200 flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5 text-indigo-400" />
                {t(lang, '2. Sharpen Geometry (Direct3D-V3 1.1)', '2. Skarp opp geometri (Direct3D-V3 1.1)')}
              </span>
              {!direct3dInstalled && (
                <button
                  type="button"
                  onClick={() => setSettingsModalOpen(true)}
                  className="text-[10px] text-amber-300 underline"
                >
                  {t(lang, 'Install (4.5 GB)', 'Installer (4,5 GB)')}
                </button>
              )}
            </div>

            <p className="text-[10px] text-slate-300 leading-relaxed">
              {t(
                lang,
                'Native ComfyUI Direct3D-V3 1.1 INT8 refiner — sharpens faces, buckles, hair, straps, and weapon edges. Tip: install it once and check the inline option above to keep full 2K/4K PBR textures!',
                'Innebygget Direct3D-V3 1.1 INT8-forfiner — skarper opp ansikt, spenner, hår, belter og våpenkanter. Tips: huk av i boks 1 over for å beholde full 2K/4K PBR-tekstur!'
              )}
            </p>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setHi3dResolution('1024')
                  updateSettings({ hi3dResolution: '1024' })
                }}
                className={`p-1.5 rounded text-left border transition ${
                  hi3dResolution === '1024'
                    ? 'bg-indigo-600/25 border-indigo-400 text-indigo-100'
                    : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="text-[10px] font-semibold">1024³ · {t(lang, 'Best Quality', 'Best kvalitet')}</div>
                <div className="text-[9px] opacity-80">INT8 · 512→1024 (12 GB safe)</div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setHi3dResolution('512')
                  updateSettings({ hi3dResolution: '512' })
                }}
                className={`p-1.5 rounded text-left border transition ${
                  hi3dResolution === '512'
                    ? 'bg-indigo-600/25 border-indigo-400 text-indigo-100'
                    : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="text-[10px] font-semibold">512³ · {t(lang, 'Fast & Safe', 'Rask & trygg')}</div>
                <div className="text-[9px] opacity-80">INT8 · 1-stage</div>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowAdvanced3D((v) => !v)}
              className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-slate-200"
            >
              {showAdvanced3D ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              {t(lang, 'Advanced', 'Avansert')}
            </button>

            {showAdvanced3D && (
              <div className="rounded bg-slate-900/80 border border-slate-800 p-2 space-y-2 text-[10px]">
                <label className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">{t(lang, 'PBR Texture Size', 'PBR-tekstur')}</span>
                  <select
                    value={textureResolution}
                    onChange={(e) => setTextureResolution(Number(e.target.value) as 2048 | 4096)}
                    className="rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-200"
                  >
                    <option value={2048}>2048 px (Fast)</option>
                    <option value={4096}>4096 px (4K Hero)</option>
                  </select>
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">{t(lang, 'Shape Steps', 'Form-steg (Shape)')}</span>
                  <select
                    value={shapeSteps}
                    onChange={(e) => setShapeSteps(Number(e.target.value))}
                    className="rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-200"
                  >
                    <option value={20}>20 ({t(lang, 'Standard', 'Standard')})</option>
                    <option value={28}>28 ({t(lang, 'Detailed', 'Detaljert')})</option>
                    <option value={36}>36 ({t(lang, 'Hero High', 'Hero høy')})</option>
                    <option value={44}>44 ({t(lang, 'Max', 'Maks')})</option>
                  </select>
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Pixal3D FOV</span>
                  <select
                    value={pixal3dFov}
                    onChange={(e) => setPixal3dFov(Number(e.target.value))}
                    className="rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-200"
                  >
                    <option value={25}>25° ({t(lang, 'Studio / T-Pose', 'Studio / T-Pose')})</option>
                    <option value={35}>35° ({t(lang, 'Portrait (Default)', 'Portrett (Standard)')})</option>
                    <option value={49.13}>49.13° ({t(lang, 'Wide (Original)', 'Vidvinkel (Original)')})</option>
                  </select>
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Remesh Grid</span>
                  <select
                    value={remeshResolution}
                    onChange={(e) => setRemeshResolution(Number(e.target.value) as 512 | 768)}
                    className="rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-200"
                  >
                    <option value={512}>512 ({t(lang, 'Fast & Clean · 12 GB safe', 'Rask & ren · 12 GB trygg')})</option>
                    <option value={768}>768 ({t(lang, 'Official Hero Quality', 'Høyest detaljnivå')})</option>
                  </select>
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">{t(lang, 'Target Faces (Decimate)', 'Mål-triangler (Decimate)')}</span>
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
                  {t(lang, 'Auto-decimate after standalone refine', 'Auto-decimate etter frittstående forfining')}
                </label>
                <label className="flex items-center justify-between gap-2 opacity-60">
                  <span className="text-slate-500">Hi3D Weight (future)</span>
                  <select
                    disabled
                    value={hi3dWeightDtype}
                    onChange={(e) => setHi3dWeightDtype(e.target.value as Hi3DWeightDtype)}
                    className="rounded bg-slate-950 border border-slate-800 px-2 py-0.5 text-slate-500"
                  >
                    <option value="fp8">fp8</option>
                    <option value="fp16">fp16</option>
                  </select>
                </label>
              </div>
            )}

            <button
              type="button"
              disabled={isRunning || !direct3dInstalled || !referenceImage || rootIds.length === 0}
              onClick={() => void handleRefineDirect3DV3()}
              className="w-full py-2 px-3 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <Wand2 className="w-3.5 h-3.5" />
              {direct3dInstalled
                ? t(
                    lang,
                    `Refine Clay Only (${hi3dResolution}³ · No Texture)`,
                    `Forfin kun geometri (${hi3dResolution}³ · Uten farge)`
                  )
                : t(
                    lang,
                    'Install Direct3D-V3 1.1 in Settings (4.5 GB)',
                    'Installer Direct3D-V3 1.1 i Innstillinger (4,5 GB)'
                  )}
            </button>
          </div>

          {isRunning && (
            <div className="space-y-1.5">
              <div className="flex gap-2">
                <div className="flex-1 rounded bg-sky-950/60 border border-sky-700/60 px-2.5 py-2 space-y-1.5">
                  <div className="text-[10px] text-sky-200 flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span className="truncate">{statusText}</span>
                  </div>
                  <div className="h-1 bg-slate-900 rounded overflow-hidden">
                    <div
                      className="h-full bg-sky-400 transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(4, jobPercent))}%` }}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCancel()}
                  className="px-2.5 rounded bg-rose-950/80 border border-rose-700/60 text-rose-200 text-[10px]"
                >
                  {t(lang, 'Cancel', 'Avbryt')}
                </button>
              </div>
              {activityLog.length > 0 && (
                <div className="max-h-28 overflow-y-auto rounded bg-slate-950/90 border border-slate-800 px-2 py-1.5 space-y-0.5 font-mono text-[9px] text-slate-300">
                  {activityLog.map((entry, idx) => (
                    <div
                      key={idx}
                      className={`flex gap-1.5 ${idx === activityLog.length - 1 ? 'text-sky-300 font-semibold' : 'text-slate-400'}`}
                    >
                      <span className="text-slate-600 shrink-0">{entry.time}</span>
                      <span className="truncate">{entry.text}</span>
                    </div>
                  ))}
                </div>
              )}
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
            title={t(lang, 'Check Topology & Export', 'Sjekk topologi & Eksporter')}
            description={t(
              lang,
              'Inspect triangle count and silhouette in the 3D viewport. Export a game-ready .GLB or quad-preserving .OBJ for Blender.',
              'Inspiser antall triangler og silhuett i 3D-visningen. Eksporter spillklar .GLB eller .OBJ (Quads) for Blender.'
            )}
            tips={[
              t(lang, 'Toggle wireframe in the top toolbar to inspect mesh flow.', 'Slå på wireframe øverst for å inspisere mesh-flyt.'),
              t(lang, 'Exports default to your project exports/ folder.', 'Eksport lagres som standard i prosjektets exports/-mappe.')
            ]}
            statusLabel={`${totalTriangles.toLocaleString('en-US')} tris`}
            ready={rootIds.length > 0}
            nextLabel={t(lang, 'Next: Auto-Rigging', 'Neste: Auto-Rigging')}
            onNext={() => setPipelineStage('rigging')}
          />

          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-100">
              <Layers className="w-3.5 h-3.5 text-sky-400" />
              {t(lang, 'Scene Summary', 'Scene-oversikt')}
            </div>
            <div className="grid grid-cols-2 gap-2 text-[10px]">
              <div className="rounded bg-slate-900 border border-slate-800 p-2">
                <div className="text-slate-500">{t(lang, 'Triangles', 'Triangler')}</div>
                <div className="text-slate-100 font-mono font-semibold">
                  {totalTriangles.toLocaleString('en-US')}
                </div>
              </div>
              <div className="rounded bg-slate-900 border border-slate-800 p-2">
                <div className="text-slate-500">{t(lang, 'Active Mesh', 'Aktiv modell')}</div>
                <div className="text-slate-100 truncate font-medium">
                  {importedGlbName ?? (rootIds.length > 0 ? t(lang, 'Scene Mesh', 'Scene-modell') : t(lang, 'None', 'Ingen'))}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setExportModalOpen(true, 'glb')}
              className="w-full py-2 px-3 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" />
              {t(lang, 'Export (.GLB / .OBJ Quads / .FBX)', 'Eksporter (.GLB / .OBJ Quads / .FBX)')}
            </button>
          </div>
        </div>
      )}

      {/* Step 4: Rigging (MIA) */}
      {pipelineStage === 'rigging' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          <StepGuideCard
            step={4}
            title={t(lang, 'Auto-Rig Character (Coming Soon)', 'Auto-Rig Karakter (Kommer snart)')}
            description={t(
              lang,
              'This step is not tested or wired yet. Once Make It Animatable (MIA) custom nodes & weights are installed, it will auto-generate a skeleton and skin weights.',
              'Dette steget er ikke testet eller koblet opp ennå. Når Make It Animatable (MIA) custom nodes og vekter er på plass, vil det lage skjelett og skin weights automatisk.'
            )}
            tips={[
              t(lang, 'Works best with humanoid characters in an A-pose or T-pose.', 'Fungerer best på humanoide karakterer i A-pose eller T-pose.'),
              t(lang, 'For now, export your .GLB/.OBJ in Step 3 for rigging in Blender or Mixamo.', 'Eksporter .GLB/.OBJ i Steg 3 for rigging i Blender eller Mixamo enn så lenge.')
            ]}
            statusLabel={miaInstalled ? t(lang, 'Pending nodes', 'Venter på nodes') : t(lang, 'Coming soon', 'Kommer snart')}
            ready={false}
            nextLabel={t(lang, 'Next: Animation & FBX', 'Neste: Animasjon & FBX')}
            onNext={() => setPipelineStage('animation')}
          />
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2">
            <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-200">
              <Bone className="w-3.5 h-3.5 text-sky-400" />
              MIA – Make It Animatable
            </div>
            <p className="text-[10px] text-slate-400 leading-relaxed">
              {t(lang, 'Status:', 'Status:')}{' '}
              {miaInstalled
                ? t(lang, 'Ready once custom nodes are wired.', 'Klar når custom nodes er koblet opp.')
                : t(lang, 'Not tested or installed yet.', 'Ikke testet eller installert ennå.')}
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
              {t(lang, 'Check Auto-Rig Status', 'Sjekk Auto-Rig-status')}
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
            title={t(lang, 'Animate & Export (Coming Soon)', 'Animasjon & Eksport (Kommer snart)')}
            description={t(
              lang,
              'Text-to-animation (HY-Motion 1.0 Lite) is not tested or wired yet. You can still export your current mesh as .FBX/.GLB below.',
              'Tekst-til-animasjon (HY-Motion 1.0 Lite) er ikke testet eller koblet opp ennå. Du kan fortsatt eksportere modellen som .FBX/.GLB nedenfor.'
            )}
            tips={[
              t(lang, 'Once enabled, short English prompts like "slow walk cycle" will work best.', 'Når det er aktivert, fungerer korte engelske prompts som "slow walk cycle" best.')
            ]}
            statusLabel={hymotionInstalled ? t(lang, 'Pending nodes', 'Venter på nodes') : t(lang, 'Coming soon', 'Kommer snart')}
            ready={false}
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
                {t(lang, 'Check Motion Status', 'Sjekk animasjonsstatus')}
              </button>
              <button
                type="button"
                onClick={() => setExportModalOpen(true, 'fbx')}
                className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold"
              >
                {t(lang, 'Export .FBX', 'Eksporter .FBX')}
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

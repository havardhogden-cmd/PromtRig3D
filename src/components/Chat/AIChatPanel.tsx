import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Loader2, Settings, Sparkles, Trash2 } from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import { AppLanguage, GameAssetGoal, Hi3DResolution, Local3DPackId, LocalComfyJobType } from '../../types/scene'
import {
  buildAutoRigWorkflow,
  buildDirect3DV3Workflow,
  buildImageTo3DWorkflow,
  buildMeshOptimizeWorkflow,
  buildMotionWorkflow,
  detectComfyNodeCapabilities,
  downloadComfyOutput,
  getComfyAvailableNodes,
  getComfyHyMotionModels,
  interruptComfyJob,
  pollComfyJob,
  prepareVRAMForLocalJob,
  queueComfyWorkflow,
  uploadBinaryToComfyUI,
  uploadImageToComfyUI
} from '../../utils/comfyUIClient'
import { prepareReferenceImageFor3D } from '../../utils/imageConceptClient'
import { exportSceneToArrayBuffer } from '../../utils/exportUtils'
import { refreshAvailableModelsAndEngines } from '../../utils/modelDiscovery'
import { inspectGameReadiness } from '../../utils/meshValidator'
import { Concept2DPanel } from './Concept2DPanel'
import { Step2MeshPanel, TrellisPreset } from './Step2MeshPanel'
import { Step3TopoPanel } from './Step3TopoPanel'
import { Step4RigPanel } from './Step4RigPanel'
import { Step5AnimPanel } from './Step5AnimPanel'
import {
  findDerivedModels,
  findParentModel,
  findPbrDonorForModel,
  getModelKind,
  isOriginalPbrGlb,
  ModelFileKind
} from '../../utils/modelLineage'
import { VramWarningModal } from '../Modals/VramWarningModal'
import { evaluateVramPreFlight, VramPreFlightResult } from '../../utils/vramGuard'
import { RigSkeletonPreset, SkeletonOptimizeResult } from '../../utils/skeletonOptimizer'
import { t } from '../../utils/i18n'

function formatLocalGpuError(rawError: string, lang: AppLanguage): string {
  const lower = rawError.toLowerCase()
  if (
    lower.includes('out of memory') ||
    lower.includes('cuda error') ||
    lower.includes('allocation on device') ||
    lower.includes('oom')
  ) {
    return `${rawError}\n\n${t(
      lang,
      'Tip: Your GPU ran out of VRAM. Try Remesh Grid 512, 2048px texture, disable inline Direct3D-V3, or click Restart Engine below.',
      'Tips: Grafikkortet gikk tom for VRAM. Prøv Remesh Grid 512, 2048px tekstur, slå av inline Direct3D-V3, eller klikk Start motor på nytt under.'
    )}`
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('econnrefused') ||
    lower.includes('networkerror') ||
    lower.includes('502') ||
    lower.includes('timeout')
  ) {
    return `${rawError}\n\n${t(
      lang,
      'Tip: Connection to ComfyUI was lost or timed out. Click Restart Engine below to recover.',
      'Tips: Tilkoblingen til ComfyUI ble brutt eller fikk tidsavbrudd. Klikk Start motor på nytt under.'
    )}`
  }
  return rawError
}

function getDeleteBadge(kind: ModelFileKind): { label: string; className: string } {
  switch (kind) {
    case 'anim':
      return { label: 'ANIM', className: 'bg-purple-950/70 text-purple-300 border-purple-700/60' }
    case 'rig':
      return { label: 'RIG', className: 'bg-indigo-950/70 text-indigo-300 border-indigo-700/60' }
    case 'lod':
      return { label: 'LOD', className: 'bg-amber-950/70 text-amber-300 border-amber-700/60' }
    case 'refine':
      return { label: 'CLAY', className: 'bg-slate-800 text-slate-300 border-slate-700' }
    case 'base':
    default:
      return { label: 'PBR', className: 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60' }
  }
}

function isIdentityTransform(
  pos: [number, number, number],
  rot: [number, number, number],
  scl: [number, number, number]
): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-4
  return (
    near(pos[0], 0) &&
    near(pos[1], 0) &&
    near(pos[2], 0) &&
    near(rot[0], 0) &&
    near(rot[1], 0) &&
    near(rot[2], 0) &&
    near(scl[0], 1) &&
    near(scl[1], 1) &&
    near(scl[2], 1)
  )
}

export const AIChatPanel: React.FC = () => {
  const pipelineStage = useEditorStore((s) => s.pipelineStage)
  const setPipelineStage = useEditorStore((s) => s.setPipelineStage)
  const assetGoal = useEditorStore((s) => s.assetGoal)
  const setAssetGoal = useEditorStore((s) => s.setAssetGoal)
  const referenceImage = useEditorStore((s) => s.referenceImage)
  const settings = useEditorStore((s) => s.settings)
  const lang = settings.language
  const updateSettings = useEditorStore((s) => s.updateSettings)
  const settingsModalOpen = useEditorStore((s) => s.settingsModalOpen)
  const setSettingsModalOpen = useEditorStore((s) => s.setSettingsModalOpen)
  const setExportModalOpen = useEditorStore((s) => s.setExportModalOpen)
  const nodes = useEditorStore((s) => s.nodes)
  const rootIds = useEditorStore((s) => s.rootIds)
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const totalTriangles = useEditorStore((s) => s.totalTriangles)
  const importedGlbName = useEditorStore((s) => s.importedGlbName)
  const importGlbBufferToScene = useEditorStore((s) => s.importGlbBufferToScene)
  const optimizeCurrentRig = useEditorStore((s) => s.optimizeCurrentRig)
  const activeLocalGpuJob = useEditorStore((s) => s.activeLocalGpuJob)
  const setActiveLocalGpuJob = useEditorStore((s) => s.setActiveLocalGpuJob)
  const setLastLocalComfyJobType = useEditorStore((s) => s.setLastLocalComfyJobType)
  const activeProjectFolder = useEditorStore((s) => s.activeProjectFolder)
  const saveCurrentProject = useEditorStore((s) => s.saveCurrentProject)
  const removeProjectModelRefs = useEditorStore((s) => s.removeProjectModelRefs)
  const showToast = useEditorStore((s) => s.showToast)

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
  const [seedMode, setSeedMode] = useState<'random' | 'fixed'>('random')
  const [fixedSeed, setFixedSeed] = useState<number>(421337)
  const [lastUsedSeed, setLastUsedSeed] = useState<number | null>(null)
  const [projectModels, setProjectModels] = useState<string[]>([])
  const [loadingModelFile, setLoadingModelFile] = useState<string | null>(null)
  const [deleteDialog, setDeleteDialog] = useState<{
    target: string
    derived: string[]
    allModels: string[]
    includeDerived: boolean
    isDeleting: boolean
  } | null>(null)
  const [vramWarning, setVramWarning] = useState<{
    jobType: LocalComfyJobType
    jobLabel: string
    result: VramPreFlightResult
    isChecking: boolean
    action: () => void
  } | null>(null)
  const [lodTargetTriangles, setLodTargetTriangles] = useState<number>(35000)
  const [lodFillHoles, setLodFillHoles] = useState<boolean>(false)
  const [isRestartingEngine, setIsRestartingEngine] = useState<boolean>(false)
  const [hi3dResolution, setHi3dResolution] = useState<Hi3DResolution>(settings.hi3dResolution || '1024')
  const [hi3dDecimate, setHi3dDecimate] = useState(true)
  const [isRunning, setIsRunning] = useState(false)
  const [statusText, setStatusText] = useState('')
  const [jobPercent, setJobPercent] = useState<number>(0)
  const [activityLog, setActivityLog] = useState<Array<{ time: string; text: string }>>([])
  const [errorText, setErrorText] = useState<string | null>(null)
  const [installedPacks, setInstalledPacks] = useState<Set<Local3DPackId>>(new Set())
  const [liveComfyNodes, setLiveComfyNodes] = useState<Set<string> | null>(null)
  const [engineRunning, setEngineRunning] = useState(false)
  const [rigMode, setRigMode] = useState<'mia' | 'unirig_humanoid' | 'unirig'>('mia')
  const [rigSkeletonPreset, setRigSkeletonPreset] = useState<RigSkeletonPreset>('standard')
  const [lastRigOptimization, setLastRigOptimization] = useState<SkeletonOptimizeResult | null>(null)
  const [rigNoFingers, setRigNoFingers] = useState<boolean>(true)
  const [rigResetToRest, setRigResetToRest] = useState<boolean>(false)
  const [motionDuration, setMotionDuration] = useState<2 | 4 | 6>(4)
  const [motionInPlace, setMotionInPlace] = useState<boolean>(true)
  const [motionPrompt, setMotionPrompt] = useState('Idle breathing animation, subtle arm movement')

  const abortRef = useRef<AbortController | null>(null)
  const glbInputRef = useRef<HTMLInputElement | null>(null)

  const applyAssetGoalPreset = (goal: GameAssetGoal) => {
    setAssetGoal(goal)
    if (goal === 'character') {
      setBaseMeshModel('pixal3d')
      setTrellisPreset('game-ready')
      setTargetTriangles(120000)
      setRemeshResolution(512)
      setShapeSteps(24)
      setTextureResolution(2048)
      setPixal3dFov(35)
      setRigMode('mia')
      setRigNoFingers(true)
    } else if (goal === 'hero_character') {
      setBaseMeshModel('pixal3d')
      setTrellisPreset('max-detail')
      setTargetTriangles(350000)
      setRemeshResolution(768)
      setShapeSteps(32)
      setTextureResolution(4096)
      setPixal3dFov(35)
      setRigMode('unirig_humanoid')
      setRigNoFingers(false)
    } else if (goal === 'weapon_prop') {
      setBaseMeshModel('pixal3d')
      setTrellisPreset('game-ready')
      setTargetTriangles(80000)
      setRemeshResolution(512)
      setShapeSteps(24)
      setTextureResolution(2048)
      setPixal3dFov(49.13)
    } else if (goal === 'creature') {
      setBaseMeshModel('pixal3d')
      setTrellisPreset('game-ready')
      setTargetTriangles(120000)
      setRemeshResolution(512)
      setShapeSteps(24)
      setTextureResolution(2048)
      setPixal3dFov(35)
      setRigMode('unirig')
      setRigNoFingers(true)
    }
  }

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

  const describeAnimNode = (nodeId: string | undefined, fallback?: string, step?: number, totalSteps?: number): string => {
    const stepSuffix = step !== undefined && totalSteps ? ` (${step}/${totalSteps})` : ''
    switch (nodeId) {
      case '1':
        return t(lang, 'Loading HY-Motion 1.0 Lite model onto GPU', 'Laster HY-Motion 1.0 Lite inn på grafikkortet')
      case '2':
        return t(lang, 'Loading text encoders (CLIP + Qwen3-8B)', 'Laster tekstmodellene (CLIP + Qwen3-8B)')
      case '3':
        return t(lang, 'Encoding animation prompt', 'Tolker animasjonsteksten')
      case '4':
        return t(lang, 'Generating 3D skeleton motion', 'Genererer 3D-skjelettbevegelse') + stepSuffix
      case '5':
        return t(lang, 'Retargeting animation onto your rigged FBX', 'Overfører animasjon til rigget FBX-karakter')
      default:
        return fallback || (t(lang, 'Animating on GPU', 'Animerer på GPU') + stepSuffix)
    }
  }

  const describeRigNode = (nodeId: string | undefined, fallback?: string, step?: number, totalSteps?: number): string => {
    const stepSuffix = step !== undefined && totalSteps ? ` (${step}/${totalSteps})` : ''
    switch (nodeId) {
      case '1':
        return t(lang, 'Loading 3D mesh for rigging', 'Laster 3D-modell for rigging')
      case '2':
        return t(lang, 'Preparing skeleton & normalization', 'Klargjør skjelett og normalisering')
      case '3':
      case '4':
        return t(lang, 'Predicting joints & skin weights on GPU', 'Beregner ledd og skin weights på GPU') + stepSuffix
      case '5':
        return t(lang, 'Exporting rigged FBX/GLB', 'Eksporterer rigget FBX/GLB')
      default:
        return fallback || (t(lang, 'Auto-rigging mesh', 'Rigger modell') + stepSuffix)
    }
  }

  const runWithVramCheck = async (
    jobType: LocalComfyJobType,
    jobLabel: string,
    action: () => void
  ): Promise<boolean> => {
    const api = window.promptrig3d
    if (!api?.getGpuVramReport) return true
    try {
      const report = await api.getGpuVramReport()
      const evalRes = evaluateVramPreFlight(report, jobType)
      if (evalRes.status === 'ok') return true
      setVramWarning({
        jobType,
        jobLabel,
        result: evalRes,
        isChecking: false,
        action
      })
      return false
    } catch {
      return true
    }
  }

  const handleRecheckVram = async () => {
    const api = window.promptrig3d
    if (!vramWarning || !api?.getGpuVramReport) return
    setVramWarning((prev) => (prev ? { ...prev, isChecking: true } : null))
    try {
      const report = await api.getGpuVramReport()
      const nextResult = evaluateVramPreFlight(report, vramWarning.jobType)
      setVramWarning((prev) => (prev ? { ...prev, result: nextResult, isChecking: false } : null))
    } catch {
      setVramWarning((prev) => (prev ? { ...prev, isChecking: false } : null))
    }
  }

  const pushLog = (text: string) => {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    setActivityLog((prev) => {
      if (prev.length > 0 && prev[prev.length - 1].text === text) return prev
      const lastPrefix = prev[prev.length - 1]?.text.split(' (')[0]
      const nextPrefix = text.split(' (')[0]
      if (prev.length > 0 && lastPrefix === nextPrefix && text.includes('(')) {
        return [...prev.slice(0, -1), { time, text }]
      }
      return [...prev.slice(-19), { time, text }]
    })
  }

  const checkPacks = useCallback(async () => {
    const api = window.promptrig3d
    if (!api?.getLocal3DEngineStatus) return
    try {
      const status = await api.getLocal3DEngineStatus(settings.comfyuiUrl)
      setEngineRunning(status.running)
      setInstalledPacks(new Set(status.installedPacks.map((p) => p.id)))
    } catch {
      // Ignore if running without Electron
    }
  }, [settings.comfyuiUrl])

  const refreshLiveNodes = useCallback(async () => {
    try {
      const nodesSet = await getComfyAvailableNodes(settings.comfyuiUrl)
      setLiveComfyNodes(nodesSet)
    } catch {
      setLiveComfyNodes(null)
    }
  }, [settings.comfyuiUrl])

  useEffect(() => {
    if (!settingsModalOpen) {
      void checkPacks()
      if (pipelineStage === 'rigging' || pipelineStage === 'animation') {
        void refreshLiveNodes()
      }
    }
  }, [settings.comfyuiUrl, pipelineStage, settingsModalOpen, checkPacks, refreshLiveNodes])

  const refreshProjectModels = useCallback(async () => {
    const api = window.promptrig3d
    if (!activeProjectFolder || !api?.listProjectAssets) {
      setProjectModels([])
      return
    }
    try {
      const assets = await api.listProjectAssets(activeProjectFolder)
      setProjectModels(assets.models.filter((f) => /\.(glb|gltf|fbx)$/i.test(f)))
    } catch {
      setProjectModels([])
    }
  }, [activeProjectFolder])

  useEffect(() => {
    void refreshProjectModels()
  }, [refreshProjectModels, importedGlbName, pipelineStage])

  const loadProjectPbrDonorBuffer = async (
    targetFilename: string,
    explicitParentName?: string
  ): Promise<ArrayBuffer | undefined> => {
    if (!/\.fbx$/i.test(targetFilename)) return undefined
    const api = window.promptrig3d
    if (!activeProjectFolder || !api?.listProjectAssets || !api?.readProjectAsset) return undefined
    try {
      const assets = await api.listProjectAssets(activeProjectFolder)
      const parents = { ...(useEditorStore.getState().phase2Assets.modelParents ?? {}) }
      if (explicitParentName && explicitParentName !== targetFilename) {
        parents[targetFilename] = explicitParentName
      }
      const donorName = findPbrDonorForModel(targetFilename, assets.models, parents)
      if (!donorName) return undefined
      const donorRes = await api.readProjectAsset(activeProjectFolder, 'models', donorName)
      return donorRes.success && donorRes.data ? donorRes.data : undefined
    } catch {
      return undefined
    }
  }

  const handleLoadProjectModel = async (filename: string) => {
    const api = window.promptrig3d
    if (!activeProjectFolder || !api?.readProjectAsset || loadingModelFile) return
    setLoadingModelFile(filename)
    setErrorText(null)
    try {
      const res = await api.readProjectAsset(activeProjectFolder, 'models', filename)
      if (!res.success || !res.data) {
        throw new Error(res.error || t(lang, 'Could not read model file.', 'Kunne ikke lese modellfil.'))
      }
      const pbrDonorBuffer = await loadProjectPbrDonorBuffer(filename)
      await importGlbBufferToScene(res.data, filename, {
        replaceScene: true,
        sourceModelFile: `models/${filename}`,
        pbrDonorBuffer
      })
      saveCurrentProject()
      setStatusText(t(lang, `Loaded ${filename}`, `Lastet ${filename}`))
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err))
    } finally {
      setLoadingModelFile(null)
    }
  }

  useEffect(() => {
    if (!deleteDialog) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleteDialog.isDeleting) {
        setDeleteDialog(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [deleteDialog])

  const handleDeleteProjectModel = async (filename: string) => {
    const api = window.promptrig3d
    if (!activeProjectFolder || !api?.deleteProjectAsset) return
    let allModels = projectModels
    if (api.listProjectAssets) {
      try {
        const assets = await api.listProjectAssets(activeProjectFolder)
        allModels = assets.models.filter((f) => /\.(glb|gltf|fbx)$/i.test(f))
      } catch {
        // Fallback to cached projectModels
      }
    }
    const modelParents = useEditorStore.getState().phase2Assets.modelParents ?? {}
    const derived = findDerivedModels(filename, allModels, modelParents)
    setDeleteDialog({
      target: filename,
      derived,
      allModels,
      includeDerived: true,
      isDeleting: false
    })
  }

  const handleConfirmDeleteModel = async () => {
    const api = window.promptrig3d
    if (!deleteDialog || deleteDialog.isDeleting || !activeProjectFolder || !api?.deleteProjectAsset) return
    const { target, derived, allModels, includeDerived } = deleteDialog
    const filesToDelete = includeDerived ? [target, ...derived] : [target]
    const deleteSet = new Set(filesToDelete)

    const storeState = useEditorStore.getState()
    const baseOf = (p: string | null | undefined) => (p ? p.split(/[/\\]/).pop() ?? p : '')
    const activeNameBase = baseOf(storeState.importedGlbName)
    const activeFileBase = baseOf(storeState.phase2Assets.activeModelFile)
    const activeWasDeleted = Boolean(
      (activeNameBase && deleteSet.has(activeNameBase)) ||
        (activeFileBase && deleteSet.has(activeFileBase))
    )
    const modelParents = storeState.phase2Assets.modelParents ?? {}
    const fallbackParent =
      getModelKind(target) !== 'base'
        ? findParentModel(target, allModels, modelParents)
        : undefined
    const fallbackParentToLoad =
      fallbackParent && !deleteSet.has(fallbackParent) && allModels.includes(fallbackParent)
        ? fallbackParent
        : undefined

    setDeleteDialog((prev) => (prev ? { ...prev, isDeleting: true } : null))
    const deletedFiles: string[] = []
    const failedFiles: string[] = []

    try {
      for (const file of filesToDelete) {
        const res = await api.deleteProjectAsset(activeProjectFolder, 'models', file)
        if (res.success) {
          deletedFiles.push(file)
        } else {
          failedFiles.push(res.error ? `${file} (${res.error})` : file)
        }
      }

      if (deletedFiles.length > 0) {
        removeProjectModelRefs(deletedFiles, true)
      }

      if (activeWasDeleted && fallbackParentToLoad && deletedFiles.includes(target)) {
        await handleLoadProjectModel(fallbackParentToLoad)
      } else {
        saveCurrentProject()
      }

      await refreshProjectModels()
      setDeleteDialog(null)

      if (failedFiles.length > 0) {
        const errMsg = t(
          lang,
          `Could not delete: ${failedFiles.join(', ')}`,
          `Kunne ikke slette: ${failedFiles.join(', ')}`
        )
        setErrorText(errMsg)
        showToast(errMsg, 'error')
      } else {
        const linkedCount = Math.max(0, deletedFiles.length - 1)
        const okMsg =
          linkedCount > 0
            ? t(
                lang,
                `Deleted ${target} and ${linkedCount} linked file(s).`,
                `Slettet ${target} og ${linkedCount} tilhørende fil(er).`
              )
            : t(lang, `Deleted ${target}.`, `Slettet ${target}.`)
        setStatusText(okMsg)
        showToast(okMsg, 'success')
      }
    } catch (err) {
      setDeleteDialog(null)
      const msg = err instanceof Error ? err.message : String(err)
      setErrorText(msg)
      showToast(msg, 'error')
    }
  }

  const handleRestartEngine = async () => {
    const api = window.promptrig3d
    if (!api?.stopLocal3DEngine || !api?.startLocal3DEngine || isRestartingEngine) return
    setIsRestartingEngine(true)
    setStatusText(t(lang, 'Restarting local ComfyUI engine...', 'Starter lokal ComfyUI-motor på nytt...'))
    try {
      await api.stopLocal3DEngine()
      const res = await api.startLocal3DEngine({ comfyuiUrl: settings.comfyuiUrl })
      if (!res.success) {
        throw new Error(res.error || t(lang, 'Could not restart ComfyUI.', 'Kunne ikke starte ComfyUI på nytt.'))
      }
      setEngineRunning(true)
      setErrorText(null)
      setStatusText(t(lang, 'Engine restarted and ready.', 'Motoren er startet på nytt og klar.'))
      void refreshAvailableModelsAndEngines()
      void refreshLiveNodes()
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err))
    } finally {
      setIsRestartingEngine(false)
    }
  }

  const gameReadiness = useMemo(
    () => inspectGameReadiness(rootIds, nodes),
    [rootIds, nodes, totalTriangles]
  )

  const ensureEngineRunning = async () => {
    const api = window.promptrig3d
    if (api?.startLocal3DEngine && !engineRunning) {
      setStatusText(t(lang, 'Starting local ComfyUI engine...', 'Starter lokal ComfyUI-motor...'))
      const res = await api.startLocal3DEngine({ comfyuiUrl: settings.comfyuiUrl })
      if (!res.success) {
        throw new Error(res.error || t(lang, 'Could not start ComfyUI.', 'Kunne ikke starte ComfyUI.'))
      }
      setEngineRunning(true)
      void refreshAvailableModelsAndEngines()
    }
  }

  const handleGenerateTrellis = async (skipVramCheck = false) => {
    if (!referenceImage) {
      setErrorText(
        t(
          lang,
          'No reference image yet. Go back to Step 1 and create or import an image first.',
          'Ingen referansebilde ennå. Gå tilbake til Steg 1 og lag eller importer et bilde først.'
        )
      )
      return
    }
    if (activeLocalGpuJob) {
      setErrorText(
        t(lang, `GPU is busy with "${activeLocalGpuJob.label}".`, `GPU er opptatt med "${activeLocalGpuJob.label}".`)
      )
      return
    }
    if (!skipVramCheck) {
      const ok = await runWithVramCheck('comfy-3d', 'Image → 3D', () => void handleGenerateTrellis(true))
      if (!ok) return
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
      await prepareVRAMForLocalJob({
        jobType: 'comfy-3d',
        comfyuiUrl: settings.comfyuiUrl,
        onStatus: (txt) => setStatusText(txt)
      })

      const activeMeshModel =
        baseMeshModel === 'pixal3d'
          ? installedPacks.has('mesh-pixal3d')
            ? 'pixal3d'
            : 'trellis2'
          : installedPacks.has('mesh-trellis2')
          ? 'trellis2'
          : 'pixal3d'
      const activeModelLabel = activeMeshModel === 'pixal3d' ? 'Pixal3D' : 'TRELLIS.2'
      const resolvedSeed =
        seedMode === 'fixed'
          ? Math.max(0, Math.floor(Number.isFinite(fixedSeed) ? fixedSeed : 0))
          : Math.floor(Math.random() * 1_000_000_000)
      setLastUsedSeed(resolvedSeed)

      setActiveLocalGpuJob({
        source: 'comfy-3d',
        label: `Image → 3D (${activeModelLabel} · ${trellisPreset})`,
        startedAt: Date.now()
      })

      const hasBiRefNet = installedPacks.has('img2d-birefnet')
      setStatusText(
        hasBiRefNet
          ? t(lang, 'Preparing image for BiRefNet AI cutout...', 'Klargjør bilde for BiRefNet AI-utklipp...')
          : t(lang, 'Preparing clean centered cutout...', 'Klargjør sentrert utklipp...')
      )
      const prepared = await prepareReferenceImageFor3D(referenceImage, {
        outputSize: 1024,
        paddingRatio: 0.0455,
        skipLocalBgRemoval: hasBiRefNet
      })

      const useComfyBiRefNet = hasBiRefNet && !prepared.alreadyTransparent

      setStatusText(
        useComfyBiRefNet
          ? t(lang, 'Uploading image (BiRefNet cutout runs in ComfyUI)...', 'Laster opp bilde (BiRefNet-utklipp kjøres i ComfyUI)...')
          : t(lang, 'Uploading clean cutout to ComfyUI...', 'Laster opp utklipp til ComfyUI...')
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
        useComfyBiRefNet,
        seed: resolvedSeed
      })

      const clientId = `promptrig3d-${Date.now()}`
      const promptId = await queueComfyWorkflow(settings.comfyuiUrl, workflow, clientId, abort.signal)
      setStatusText(
        t(lang, `Generating 3D mesh on GPU (${activeModelLabel})...`, `Genererer 3D-modell på GPU (${activeModelLabel})...`)
      )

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
        throw new Error(
          t(
            lang,
            `${activeModelLabel} finished, but returned no .GLB file.`,
            `${activeModelLabel} ble ferdig, men returnerte ingen .GLB-fil.`
          )
        )
      }

      setStatusText(
        t(lang, 'Downloading, saving to models/ & importing .GLB...', 'Laster ned, lagrer i models/ og importerer .GLB...')
      )
      const { arrayBuffer } = await downloadComfyOutput(settings.comfyuiUrl, glbOut, abort.signal)
      const savedName = `${activeMeshModel}_${Date.now()}.glb`
      const relModel = await saveModelToProjectFolder(arrayBuffer, savedName)
      await importGlbBufferToScene(arrayBuffer, savedName, {
        replaceScene: true,
        sourceModelFile: relModel
      })
      saveCurrentProject()
      void refreshProjectModels()
      setLastLocalComfyJobType('comfy-3d')
      setStatusText(
        t(
          lang,
          `Saved in models/ (Seed: ${resolvedSeed})! Inspect or export in Step 3.`,
          `Lagret i models/ (Seed: ${resolvedSeed})! Inspiser eller eksporter i Steg 3.`
        )
      )
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setStatusText(t(lang, 'Cancelled.', 'Avbrutt.'))
      } else {
        const msg = err instanceof Error ? err.message : String(err)
        setErrorText(formatLocalGpuError(msg, lang))
      }
    } finally {
      setIsRunning(false)
      abortRef.current = null
      setActiveLocalGpuJob(null)
    }
  }

  const handleRefineDirect3DV3 = async (skipVramCheck = false) => {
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
      setErrorText(
        t(lang, `GPU is busy with "${activeLocalGpuJob.label}".`, `GPU er opptatt med "${activeLocalGpuJob.label}".`)
      )
      return
    }
    if (!skipVramCheck) {
      const ok = await runWithVramCheck('comfy-refine', 'Direct3D-V3 1.1', () => void handleRefineDirect3DV3(true))
      if (!ok) return
    }

    setErrorText(null)
    setActivityLog([])
    setJobPercent(5)
    pushLog(t(lang, 'Starting Direct3D-V3 1.1 refinement...', 'Starter Direct3D-V3 1.1-forfining...'))
    setIsRunning(true)
    const abort = new AbortController()
    abortRef.current = abort

    try {
      await ensureEngineRunning()
      await prepareVRAMForLocalJob({
        jobType: 'comfy-refine',
        comfyuiUrl: settings.comfyuiUrl,
        onStatus: (txt) => setStatusText(txt)
      })
      setActiveLocalGpuJob({
        source: 'comfy-refine',
        label: `Direct3D-V3 1.1 INT8 (${hi3dResolution}³)`,
        startedAt: Date.now()
      })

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
        (p) => {
          const msg = p.statusText || 'Refining mesh with Direct3D-V3 1.1...'
          setStatusText(msg)
          if (typeof p.percent === 'number' && p.percent > 0) {
            setJobPercent(p.percent)
          }
          pushLog(msg)
        },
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
      const sourceParentName =
        useEditorStore.getState().phase2Assets.activeModelFile?.split(/[/\\]/).pop() ||
        importedGlbName ||
        undefined
      const relModel = await saveModelToProjectFolder(arrayBuffer, savedName)
      await importGlbBufferToScene(arrayBuffer, savedName, {
        replaceScene: true,
        sourceModelFile: relModel,
        parentModelFile: sourceParentName
      })
      saveCurrentProject()
      void refreshProjectModels()
      setLastLocalComfyJobType('comfy-refine')
      setJobPercent(100)
      setStatusText(
        t(
          lang,
          'Direct3D-V3 1.1 geometry saved in models/! (Note: standalone pass outputs untextured geometry — enable inline checkbox in Card 1 to keep full 2K/4K PBR textures!)',
          'Direct3D-V3 1.1-modell lagret i models/! (Tips: huk av Direct3D-V3 i boks 1 for å beholde full 2K/4K PBR-tekstur på den forfinede geometrien!)'
        )
      )
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setStatusText(t(lang, 'Cancelled.', 'Avbrutt.'))
      } else {
        const msg = err instanceof Error ? err.message : String(err)
        setErrorText(formatLocalGpuError(msg, lang))
      }
    } finally {
      setIsRunning(false)
      abortRef.current = null
      setActiveLocalGpuJob(null)
    }
  }

  const handleOptimizeMesh = async (skipVramCheck = false) => {
    if (rootIds.length === 0) {
      setErrorText(t(lang, 'No 3D model in scene to optimize.', 'Ingen 3D-modell i scenen å optimalisere.'))
      return
    }
    if (activeLocalGpuJob) {
      setErrorText(
        t(lang, `GPU is busy with "${activeLocalGpuJob.label}".`, `GPU er opptatt med "${activeLocalGpuJob.label}".`)
      )
      return
    }
    if (!skipVramCheck) {
      const ok = await runWithVramCheck('comfy-refine', 'LOD / Decimate', () => void handleOptimizeMesh(true))
      if (!ok) return
    }

    setErrorText(null)
    setActivityLog([])
    pushLog(t(lang, 'Starting LOD optimization...', 'Starter LOD-optimalisering...'))
    setJobPercent(10)
    setIsRunning(true)
    const abort = new AbortController()
    abortRef.current = abort

    try {
      await ensureEngineRunning()
      await prepareVRAMForLocalJob({
        jobType: 'comfy-refine',
        comfyuiUrl: settings.comfyuiUrl,
        onStatus: (txt) => setStatusText(txt)
      })
      const labelK = Math.max(1, Math.round(lodTargetTriangles / 1000))
      setActiveLocalGpuJob({
        source: 'comfy-refine',
        label: `LOD Optimize (${labelK}k tris)`,
        startedAt: Date.now()
      })

      setStatusText(t(lang, 'Exporting current mesh...', 'Eksporterer nåværende modell...'))
      const buffer = await exportSceneToArrayBuffer(nodes, rootIds, selectedIds, {
        format: 'glb',
        pivotBottomCenter: false,
        selectedOnly: false
      })
      setStatusText(t(lang, '2/4 Uploading mesh to ComfyUI...', '2/4 Laster opp 3D-modell til ComfyUI...'))
      pushLog(t(lang, '2/4 Uploading mesh to ComfyUI', '2/4 Laster opp 3D-modell til ComfyUI'))
      const blob = new Blob([buffer], { type: 'model/gltf-binary' })

      setStatusText(t(lang, 'Uploading mesh to ComfyUI...', 'Laster opp modell til ComfyUI...'))
      const uploaded = await uploadBinaryToComfyUI(
        settings.comfyuiUrl,
        blob,
        `lod_src_${Date.now()}.glb`,
        abort.signal,
        '3d'
      )
      const modelFileParam = uploaded.subfolder ? `${uploaded.subfolder}/${uploaded.filename}` : uploaded.filename

      const workflow = buildMeshOptimizeWorkflow(modelFileParam, {
        targetTriangles: lodTargetTriangles,
        fillHoles: lodFillHoles,
        weldVertices: true,
        smoothNormals: true
      })

      const clientId = `promptrig-lod-${Date.now()}`
      const promptId = await queueComfyWorkflow(settings.comfyuiUrl, workflow, clientId, abort.signal)
      setStatusText(t(lang, `Decimating mesh to ~${labelK}k tris...`, `Forenkler modell til ~${labelK}k trekanter...`))

      const outputs = await pollComfyJob(
        settings.comfyuiUrl,
        promptId,
        (p) => {
          if (typeof p.percent === 'number' && p.percent > 0) setJobPercent(p.percent)
          const msg = p.statusText || t(lang, 'Optimizing topology...', 'Optimaliserer topologi...')
          setStatusText(msg)
          pushLog(msg)
        },
        abort.signal,
        clientId
      )

      const glbOut = outputs.find((o) => /\.glb$/i.test(o.filename)) ?? outputs[0]
      if (!glbOut) {
        throw new Error(t(lang, 'Optimizer finished without returning a .GLB file.', 'Optimalisering ferdig uten .GLB-fil.'))
      }

      const { arrayBuffer } = await downloadComfyOutput(settings.comfyuiUrl, glbOut, abort.signal)
      const savedName = `lod_${labelK}k_${Date.now()}.glb`
      const sourceParentName =
        useEditorStore.getState().phase2Assets.activeModelFile?.split(/[/\\]/).pop() ||
        importedGlbName ||
        undefined
      const relModel = await saveModelToProjectFolder(arrayBuffer, savedName)
      await importGlbBufferToScene(arrayBuffer, savedName, {
        replaceScene: true,
        sourceModelFile: relModel,
        parentModelFile: sourceParentName
      })
      saveCurrentProject()
      void refreshProjectModels()
      setLastLocalComfyJobType('comfy-refine')
      setJobPercent(100)
      setStatusText(
        t(
          lang,
          `Saved ${savedName} in models/! Switch back to the original PBR mesh anytime below.`,
          `Lagret ${savedName} i models/! Du kan bytte tilbake til original PBR-modell under når som helst.`
        )
      )
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setStatusText(t(lang, 'Cancelled.', 'Avbrutt.'))
      } else {
        const msg = err instanceof Error ? err.message : String(err)
        setErrorText(formatLocalGpuError(msg, lang))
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

  const handleAutoRig = async (skipVramCheck = false) => {
    if (rootIds.length === 0) {
      setErrorText(t(lang, 'Generate or import a 3D mesh first.', 'Lag eller importer en 3D-modell først.'))
      return
    }
    if (activeLocalGpuJob) {
      setErrorText(
        t(lang, `GPU is busy with "${activeLocalGpuJob.label}".`, `GPU er opptatt med "${activeLocalGpuJob.label}".`)
      )
      return
    }
    if (!skipVramCheck) {
      const ok = await runWithVramCheck(
        'comfy-rig',
        `Auto-Rig (${rigMode === 'mia' ? 'MIA' : 'UniRig'})`,
        () => void handleAutoRig(true)
      )
      if (!ok) return
    }

    setErrorText(null)
    setActivityLog([])
    pushLog(t(lang, 'Starting Auto-Rig job...', 'Starter Auto-Rig-jobb...'))
    setJobPercent(8)
    setIsRunning(true)
    const abort = new AbortController()
    abortRef.current = abort

    try {
      await ensureEngineRunning()
      await prepareVRAMForLocalJob({
        jobType: 'comfy-rig',
        comfyuiUrl: settings.comfyuiUrl,
        onStatus: (txt) => setStatusText(txt)
      })
      setActiveLocalGpuJob({
        source: 'comfy-rig',
        label: `Auto-Rig (${rigMode === 'mia' ? 'MIA' : 'UniRig'})`,
        startedAt: Date.now()
      })
      setLastRigOptimization(null)
      setStatusText(t(lang, '1/4 Checking installed ComfyUI rigging nodes...', '1/4 Sjekker installerte rigging-noder i ComfyUI...'))
      pushLog(t(lang, '1/4 Checking ComfyUI rigging nodes', '1/4 Sjekker rigging-noder i ComfyUI'))
      const availableNodes = await getComfyAvailableNodes(settings.comfyuiUrl)

      const rigTargetFaces = Math.max(50000, Math.min(200000, totalTriangles || 120000))
      buildAutoRigWorkflow(
        'check.glb',
        {
          mode: rigMode,
          noFingers: rigNoFingers,
          useNormal: true,
          resetToRest: rigResetToRest,
          targetFaceCount: rigTargetFaces
        },
        availableNodes
      )

      // Prefer uploading the pristine original .glb straight from models/ when unmodified
      let buffer: ArrayBuffer | null = null
      const activeRelModel = useEditorStore.getState().phase2Assets.activeModelFile
      const rootNode = rootIds.length === 1 ? nodes[rootIds[0]] : undefined
      const api = window.promptrig3d
      if (
        activeProjectFolder &&
        activeRelModel &&
        /\.glb$/i.test(activeRelModel) &&
        rootNode &&
        isIdentityTransform(rootNode.position, rootNode.rotation, rootNode.scale) &&
        api?.readProjectAsset
      ) {
        const filename = activeRelModel.split(/[/\\]/).pop()
        if (filename) {
          const readRes = await api.readProjectAsset(activeProjectFolder, 'models', filename).catch(() => null)
          if (readRes?.success && readRes.data) {
            buffer = readRes.data
          }
        }
      }

      if (!buffer) {
        setStatusText(t(lang, 'Exporting current mesh for rigging...', 'Eksporterer modell til rigging...'))
        buffer = await exportSceneToArrayBuffer(nodes, rootIds, selectedIds, {
          format: 'glb',
          pivotBottomCenter: true,
          selectedOnly: false
        })
      }

      setStatusText(t(lang, '2/4 Uploading mesh to ComfyUI...', '2/4 Laster opp 3D-modell til ComfyUI...'))
      pushLog(t(lang, '2/4 Uploading mesh to ComfyUI', '2/4 Laster opp 3D-modell til ComfyUI'))
      const blob = new Blob([buffer], { type: 'model/gltf-binary' })
      const uploaded = await uploadBinaryToComfyUI(
        settings.comfyuiUrl,
        blob,
        `rig_src_${Date.now()}.glb`,
        abort.signal,
        '3d'
      )
      const modelFileParam = uploaded.subfolder ? `${uploaded.subfolder}/${uploaded.filename}` : uploaded.filename

      const workflow = buildAutoRigWorkflow(
        modelFileParam,
        {
          mode: rigMode,
          noFingers: rigNoFingers,
          useNormal: true,
          resetToRest: rigResetToRest,
          targetFaceCount: rigTargetFaces
        },
        availableNodes
      )
      const clientId = `promptrig-rig-${Date.now()}`
      const promptId = await queueComfyWorkflow(settings.comfyuiUrl, workflow, clientId, abort.signal)
      setStatusText(t(lang, '3/4 Building skeleton & skin weights on GPU...', '3/4 Lager skjelett og skin weights på GPU...'))
      pushLog(t(lang, '3/4 Building skeleton & skin weights on GPU', '3/4 Lager skjelett og skin weights på GPU'))

      const outputs = await pollComfyJob(
        settings.comfyuiUrl,
        promptId,
        (p) => {
          if (typeof p.percent === 'number' && p.percent > 0) setJobPercent(p.percent)
          const msg = describeRigNode(p.nodeId, p.statusText, p.step, p.totalSteps)
          setStatusText(msg)
          pushLog(msg)
        },
        abort.signal,
        clientId
      )

      const modelOut = outputs.find((o) => /\.(glb|fbx)$/i.test(o.filename)) ?? outputs[0]
      if (!modelOut) {
        throw new Error(
          t(lang, 'Auto-rigging finished without returning a rigged .FBX/.GLB file.', 'Auto-rigging ble ferdig uten rigget .FBX/.GLB-fil.')
        )
      }

      const ext = /\.fbx$/i.test(modelOut.filename) ? 'fbx' : 'glb'
      const { arrayBuffer } = await downloadComfyOutput(settings.comfyuiUrl, modelOut, abort.signal)
      const savedName = `rigged_${rigMode}_${Date.now()}.${ext}`
      const sourceParentName =
        useEditorStore.getState().phase2Assets.activeModelFile?.split(/[/\\]/).pop() ||
        importedGlbName ||
        undefined
      const relModel = await saveModelToProjectFolder(arrayBuffer, savedName)
      const pbrDonorBuffer =
        ext === 'fbx'
          ? (await loadProjectPbrDonorBuffer(savedName, sourceParentName)) ?? buffer
          : undefined
      setStatusText(t(lang, '4/4 Importing rigged character into 3D view...', '4/4 Laster inn rigget figur i 3D-visningen...'))
      pushLog(t(lang, '4/4 Importing rigged character', '4/4 Laster inn rigget figur'))
      const effectivePreset = rigMode === 'unirig' ? 'standard' : rigSkeletonPreset
      await importGlbBufferToScene(arrayBuffer, savedName, {
        replaceScene: true,
        kind: 'rigged',
        sourceModelFile: relModel,
        parentModelFile: sourceParentName,
        pbrDonorBuffer,
        rigPreset: effectivePreset
      })
      saveCurrentProject()
      void refreshProjectModels()
      setLastLocalComfyJobType('comfy-rig')
      setJobPercent(100)
      const riggedNodeNow = Object.values(useEditorStore.getState().nodes).find((n) => (n.boneCount ?? 0) > 0)
      const finalBones = riggedNodeNow?.boneCount ?? 0
      if (effectivePreset === 'game17' && finalBones > 0 && finalBones <= 17) {
        setLastRigOptimization({
          applied: true,
          originalBoneCount: 22,
          finalBoneCount: finalBones,
          removedBones: ['Spine1', 'Spine2', 'Neck', 'LeftToeBase', 'RightToeBase'],
          extendedHands: true
        })
        pushLog(t(lang, `Optimized skeleton to ${finalBones} bones + extended arms`, `Optimaliserte skjelett til ${finalBones} bein + lengre armer`))
        setStatusText(
          t(
            lang,
            `Character rigged with Game / Crowd preset (${finalBones} bones, arms extended over fingers). Ready for animation or .GLB export!`,
            `Karakteren er rigget med Spill / Crowd-profil (${finalBones} bein, armer forlenget over fingrene). Klar for animasjon eller .GLB-eksport!`
          )
        )
      } else {
        setStatusText(
          t(
            lang,
            `Character rigged (${finalBones} bones)! Skeleton is visible in the 3D view.`,
            `Karakteren er rigget (${finalBones} bein)! Skjelettet vises i 3D-visningen.`
          )
        )
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setStatusText(t(lang, 'Cancelled.', 'Avbrutt.'))
      } else {
        setErrorText(formatLocalGpuError(err instanceof Error ? err.message : String(err), lang))
      }
    } finally {
      setIsRunning(false)
      abortRef.current = null
      setActiveLocalGpuJob(null)
    }
  }

  const handleGenerateMotion = async (skipVramCheck = false) => {
    if (rootIds.length === 0) {
      setErrorText(t(lang, 'Load or rig a 3D character first.', 'Last eller rigg en 3D-karakter først.'))
      return
    }
    if (activeLocalGpuJob) {
      setErrorText(
        t(lang, `GPU is busy with "${activeLocalGpuJob.label}".`, `GPU er opptatt med "${activeLocalGpuJob.label}".`)
      )
      return
    }
    if (!skipVramCheck) {
      const ok = await runWithVramCheck(
        'comfy-anim',
        `HY-Motion (${motionDuration}s)`,
        () => void handleGenerateMotion(true)
      )
      if (!ok) return
    }

    setErrorText(null)
    setActivityLog([])
    pushLog(t(lang, 'Starting HY-Motion animation job...', 'Starter HY-Motion animasjonsjobb...'))
    setJobPercent(8)
    setIsRunning(true)
    const abort = new AbortController()
    abortRef.current = abort

    try {
      await ensureEngineRunning()
      await prepareVRAMForLocalJob({
        jobType: 'comfy-anim',
        comfyuiUrl: settings.comfyuiUrl,
        onStatus: (txt) => setStatusText(txt)
      })
      setActiveLocalGpuJob({
        source: 'comfy-anim',
        label: `HY-Motion (${motionDuration}s)`,
        startedAt: Date.now()
      })
      setStatusText(t(lang, 'Checking installed HY-Motion nodes & weights...', 'Sjekker installerte HY-Motion-noder og vekter...'))
      const [availableNodes, hyModels] = await Promise.all([
        getComfyAvailableNodes(settings.comfyuiUrl),
        getComfyHyMotionModels(settings.comfyuiUrl)
      ])
      buildMotionWorkflow('check.fbx', motionPrompt, { durationSeconds: motionDuration }, availableNodes)

      const hasDit = hyModels.ditModels.some((m) => /HY-Motion/i.test(m))
      const clipFile = hyModels.clipModels.find((m) => /clip-vit-large/i.test(m))
      const llmFile = hyModels.llmModels.find((m) => /qwen3-8b|qwen_3_8b/i.test(m))
      if (!hasDit || !clipFile || !llmFile) {
        const missing: string[] = []
        if (!hasDit) missing.push('HY-Motion-1.0-Lite (latest.ckpt)')
        if (!clipFile) missing.push('clip-vit-large-patch14.safetensors')
        if (!llmFile) missing.push('Qwen3-8B_fp8.safetensors')
        throw new Error(
          t(
            lang,
            `HY-Motion nodes are loaded, but required model weights are missing: ${missing.join(', ')}. Open Settings → remove & re-install "Text → Animation (HY-Motion 1.0 Lite)" to download them (~10.6 GB), then restart ComfyUI.`,
            `HY-Motion-noder er lastet, men modellvekter mangler: ${missing.join(', ')}. Åpne Innstillinger → fjern og installer «Tekst → Animasjon (HY-Motion 1.0 Lite)» på nytt for å laste ned (~10,6 GB), og start ComfyUI på nytt.`
          )
        )
      }

      const activeRelModel = useEditorStore.getState().phase2Assets.activeModelFile
      const isActiveFbx = Boolean(activeRelModel && /\.fbx$/i.test(activeRelModel))
      if (!activeProjectFolder || !isActiveFbx || !activeRelModel) {
        throw new Error(
          t(
            lang,
            'HY-Motion retargeting requires a rigged .FBX character. Go to Step 4 → run Auto-Rig first (or select a rigged_*.fbx in Saved Versions below).',
            'HY-Motion retargeting krever en rigget .FBX-karakter. Gå til Steg 4 → kjør Auto-Rig først (eller velg en rigged_*.fbx i Lagrede versjoner under).'
          )
        )
      }
      const targetFbxPath = `${activeProjectFolder}\\${activeRelModel.replace(/\//g, '\\')}`
      const ditModel =
        hyModels.ditModels.find((m) => /lite/i.test(m)) ?? hyModels.ditModels[0] ?? 'HY-Motion-1.0-Lite'

      const workflow = buildMotionWorkflow(
        targetFbxPath,
        motionPrompt,
        {
          ditModel,
          clipName: clipFile,
          llmName: llmFile,
          durationSeconds: motionDuration,
          fps: 30,
          inPlace: motionInPlace,
          targetPoseType: 'T-Pose'
        },
        availableNodes
      )
      const clientId = `promptrig-anim-${Date.now()}`
      const promptId = await queueComfyWorkflow(settings.comfyuiUrl, workflow, clientId, abort.signal)
      setStatusText(t(lang, 'Generating animation on GPU...', 'Genererer animasjon på GPU...'))
      pushLog(t(lang, 'Generating animation on GPU...', 'Genererer animasjon på GPU...'))

      const outputs = await pollComfyJob(
        settings.comfyuiUrl,
        promptId,
        (p) => {
          if (typeof p.percent === 'number' && p.percent > 0) setJobPercent(p.percent)
          const msg = describeAnimNode(p.nodeId, p.statusText, p.step, p.totalSteps)
          setStatusText(msg)
          pushLog(msg)
        },
        abort.signal,
        clientId
      )

      const modelOut = outputs.find((o) => /\.(fbx|glb)$/i.test(o.filename)) ?? outputs[0]
      if (!modelOut) {
        throw new Error(t(lang, 'Animation finished without returning a file.', 'Animasjon ferdig uten resultatfil.'))
      }

      const ext = /\.glb$/i.test(modelOut.filename) ? 'glb' : 'fbx'
      const { arrayBuffer } = await downloadComfyOutput(settings.comfyuiUrl, modelOut, abort.signal)
      const savedName = `anim_${Date.now()}.${ext}`
      const sourceParentName =
        useEditorStore.getState().phase2Assets.activeModelFile?.split(/[/\\]/).pop() ||
        importedGlbName ||
        undefined
      const relModel = await saveModelToProjectFolder(arrayBuffer, savedName)
      const pbrDonorBuffer = await loadProjectPbrDonorBuffer(savedName, sourceParentName)
      await importGlbBufferToScene(arrayBuffer, savedName, {
        replaceScene: true,
        kind: 'rigged',
        sourceModelFile: relModel,
        parentModelFile: sourceParentName,
        pbrDonorBuffer,
        rigPreset: rigMode === 'unirig' ? 'standard' : rigSkeletonPreset
      })
      saveCurrentProject()
      void refreshProjectModels()
      setLastLocalComfyJobType('comfy-anim')
      setJobPercent(100)
      setStatusText(t(lang, 'Animation ready! Use the player bar in the 3D viewport.', 'Animasjon klar! Bruk avspilleren nederst i 3D-visningen.'))
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setStatusText(t(lang, 'Cancelled.', 'Avbrutt.'))
      } else {
        setErrorText(formatLocalGpuError(err instanceof Error ? err.message : String(err), lang))
      }
    } finally {
      setIsRunning(false)
      abortRef.current = null
      setActiveLocalGpuJob(null)
    }
  }

  const handleImportGlb = async (file: File) => {
    try {
      const buf = await file.arrayBuffer()
      const safeName = `imported_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]+/g, '_')}`
      const relModel = await saveModelToProjectFolder(buf, safeName)
      const pbrDonorBuffer = await loadProjectPbrDonorBuffer(safeName)
      const shouldReplace = pipelineStage === 'rigging' || pipelineStage === 'animation'
      await importGlbBufferToScene(buf, safeName, {
        replaceScene: shouldReplace,
        sourceModelFile: relModel,
        pbrDonorBuffer
      })
      saveCurrentProject()
      void refreshProjectModels()
      setStatusText(t(lang, `Imported ${file.name}`, `Importerte ${file.name}`))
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
  const nodeCaps = detectComfyNodeCapabilities(liveComfyNodes)
  const isActiveModelLod = Boolean(importedGlbName && /^lod_/i.test(importedGlbName))
  const latestOriginalPbrModel = projectModels.find(isOriginalPbrGlb) ?? null
  const riggedMeta = Object.values(nodes).find((n) => (n.boneCount ?? 0) > 0)
  const animNode = Object.values(nodes).find((n) => (n.animationClips?.length ?? 0) > 0)

  return (
    <aside className="w-[340px] shrink-0 bg-slate-900 border-r border-slate-800 flex flex-col h-full min-h-0">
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
          title={t(lang, 'Local Models & GPU Settings', 'Lokale modeller og GPU-innstillinger')}
        >
          <Settings className="w-3.5 h-3.5" />
        </button>
      </div>

      <input
        ref={glbInputRef}
        type="file"
        accept=".glb,.gltf,.fbx"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void handleImportGlb(file)
          e.target.value = ''
        }}
      />

      {pipelineStage === 'concept_2d' && <Concept2DPanel />}

      {pipelineStage === 'mesh_3d' && (
        <Step2MeshPanel
          lang={lang}
          assetGoal={assetGoal}
          applyAssetGoalPreset={applyAssetGoalPreset}
          referenceImage={referenceImage}
          importedGlbName={importedGlbName}
          rootIdsCount={rootIds.length}
          baseMeshModel={baseMeshModel}
          setBaseMeshModel={setBaseMeshModel}
          trellisPreset={trellisPreset}
          setTrellisPreset={setTrellisPreset}
          targetTriangles={targetTriangles}
          setTargetTriangles={setTargetTriangles}
          shapeSteps={shapeSteps}
          setShapeSteps={setShapeSteps}
          textureResolution={textureResolution}
          setTextureResolution={setTextureResolution}
          pixal3dFov={pixal3dFov}
          setPixal3dFov={setPixal3dFov}
          bakePbrUv={bakePbrUv}
          setBakePbrUv={setBakePbrUv}
          bakeNormalAndAo={bakeNormalAndAo}
          setBakeNormalAndAo={setBakeNormalAndAo}
          useRemeshSolid={useRemeshSolid}
          setUseRemeshSolid={setUseRemeshSolid}
          useDirect3DV3Inline={useDirect3DV3Inline}
          setUseDirect3DV3Inline={setUseDirect3DV3Inline}
          remeshResolution={remeshResolution}
          setRemeshResolution={setRemeshResolution}
          showAdvanced3D={showAdvanced3D}
          setShowAdvanced3D={setShowAdvanced3D}
          seedMode={seedMode}
          setSeedMode={setSeedMode}
          fixedSeed={fixedSeed}
          setFixedSeed={setFixedSeed}
          lastUsedSeed={lastUsedSeed}
          hi3dResolution={hi3dResolution}
          onChangeHi3dResolution={(r) => {
            setHi3dResolution(r)
            updateSettings({ hi3dResolution: r })
          }}
          hi3dDecimate={hi3dDecimate}
          setHi3dDecimate={setHi3dDecimate}
          pixal3dInstalled={pixal3dInstalled}
          trellisInstalled={trellisInstalled}
          direct3dInstalled={direct3dInstalled}
          isRunning={isRunning}
          isRestartingEngine={isRestartingEngine}
          statusText={statusText}
          jobPercent={jobPercent}
          activityLog={activityLog}
          errorText={errorText}
          projectModels={projectModels}
          loadingModelFile={loadingModelFile}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onNextStep={() => setPipelineStage('texture_topo')}
          onGenerateBase={() => void handleGenerateTrellis()}
          onOpenGlbImport={() => glbInputRef.current?.click()}
          onRefineDirect3DV3={() => void handleRefineDirect3DV3()}
          onCancel={() => void handleCancel()}
          onRestartEngine={() => void handleRestartEngine()}
          onLoadProjectModel={(f) => void handleLoadProjectModel(f)}
          onDeleteProjectModel={(f) => void handleDeleteProjectModel(f)}
        />
      )}

      {pipelineStage === 'texture_topo' && (
        <Step3TopoPanel
          lang={lang}
          totalTriangles={totalTriangles}
          rootIdsCount={rootIds.length}
          gameReadiness={gameReadiness}
          isActiveModelLod={isActiveModelLod}
          latestOriginalPbrModel={latestOriginalPbrModel}
          lodTargetTriangles={lodTargetTriangles}
          setLodTargetTriangles={setLodTargetTriangles}
          lodFillHoles={lodFillHoles}
          setLodFillHoles={setLodFillHoles}
          isRunning={isRunning}
          statusText={statusText}
          jobPercent={jobPercent}
          activityLog={activityLog}
          errorText={errorText}
          projectModels={projectModels}
          importedGlbName={importedGlbName}
          loadingModelFile={loadingModelFile}
          onNextStep={() => setPipelineStage('rigging')}
          onExport={() => setExportModalOpen(true, 'glb')}
          onOptimizeMesh={() => void handleOptimizeMesh()}
          onCancel={() => void handleCancel()}
          onLoadProjectModel={(f) => void handleLoadProjectModel(f)}
          onDeleteProjectModel={(f) => void handleDeleteProjectModel(f)}
        />
      )}

      {pipelineStage === 'rigging' && (
        <Step4RigPanel
          lang={lang}
          boneCount={riggedMeta?.boneCount ?? 0}
          rootIdsCount={rootIds.length}
          miaInstalled={miaInstalled}
          nodeCaps={nodeCaps}
          rigMode={rigMode}
          setRigMode={setRigMode}
          rigSkeletonPreset={rigSkeletonPreset}
          setRigSkeletonPreset={setRigSkeletonPreset}
          lastRigOptimization={lastRigOptimization}
          rigNoFingers={rigNoFingers}
          setRigNoFingers={setRigNoFingers}
          rigResetToRest={rigResetToRest}
          setRigResetToRest={setRigResetToRest}
          onOptimizeCurrentRig={() => {
            const res = optimizeCurrentRig('game17')
            if (res?.applied) {
              setRigSkeletonPreset('game17')
              setLastRigOptimization(res)
              setErrorText(null)
              setStatusText(
                t(
                  lang,
                  `Optimized skeleton from ${res.originalBoneCount} → ${res.finalBoneCount} bones${res.extendedHands ? ' and extended arms over fingers' : ''}. Ready to export .GLB!`,
                  `Optimaliserte skjelettet fra ${res.originalBoneCount} → ${res.finalBoneCount} bein${res.extendedHands ? ' og forlenget armene over fingrene' : ''}. Klar for .GLB-eksport!`
                )
              )
              showToast(
                t(
                  lang,
                  `Optimized rig: ${res.originalBoneCount} → ${res.finalBoneCount} bones${res.extendedHands ? ' (arms extended over fingers)' : ''}`,
                  `Optimaliserte rigg: ${res.originalBoneCount} → ${res.finalBoneCount} bein${res.extendedHands ? ' (armer forlenget over fingre)' : ''}`
                ),
                'success'
              )
            } else {
              showToast(
                t(
                  lang,
                  'Could not optimize this skeleton (requires a humanoid Mixamo/MIA rig).',
                  'Kunne ikke optimalisere dette skjelettet (krever en humanoid Mixamo/MIA-rigg).'
                ),
                'info'
              )
            }
          }}
          isRunning={isRunning}
          isRestartingEngine={isRestartingEngine}
          statusText={statusText}
          jobPercent={jobPercent}
          activityLog={activityLog}
          errorText={errorText}
          projectModels={projectModels}
          importedGlbName={importedGlbName}
          loadingModelFile={loadingModelFile}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onNextStep={() => setPipelineStage('animation')}
          onAutoRig={() => void handleAutoRig()}
          onExportGlb={() => setExportModalOpen(true, 'glb')}
          onImportRig={() => glbInputRef.current?.click()}
          onCancel={() => void handleCancel()}
          onRestartEngine={() => void handleRestartEngine()}
          onLoadProjectModel={(f) => void handleLoadProjectModel(f)}
          onDeleteProjectModel={(f) => void handleDeleteProjectModel(f)}
        />
      )}

      {pipelineStage === 'animation' && (
        <Step5AnimPanel
          lang={lang}
          clipCount={animNode?.animationClips?.length ?? 0}
          rootIdsCount={rootIds.length}
          hymotionInstalled={hymotionInstalled}
          hymotionNodesLoaded={nodeCaps.hasHyMotion}
          motionPrompt={motionPrompt}
          setMotionPrompt={setMotionPrompt}
          motionDuration={motionDuration}
          setMotionDuration={setMotionDuration}
          motionInPlace={motionInPlace}
          setMotionInPlace={setMotionInPlace}
          isRunning={isRunning}
          isRestartingEngine={isRestartingEngine}
          statusText={statusText}
          jobPercent={jobPercent}
          activityLog={activityLog}
          errorText={errorText}
          projectModels={projectModels}
          importedGlbName={importedGlbName}
          loadingModelFile={loadingModelFile}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onGenerateMotion={() => void handleGenerateMotion()}
          onImportAnim={() => glbInputRef.current?.click()}
          onExportGlb={() => setExportModalOpen(true, 'glb')}
          onCancel={() => void handleCancel()}
          onRestartEngine={() => void handleRestartEngine()}
          onLoadProjectModel={(f) => void handleLoadProjectModel(f)}
          onDeleteProjectModel={(f) => void handleDeleteProjectModel(f)}
        />
      )}
      {deleteDialog && (() => {
        const targetBadge = getDeleteBadge(getModelKind(deleteDialog.target))
        const totalToDelete = deleteDialog.includeDerived ? 1 + deleteDialog.derived.length : 1
        const showDonorWarning =
          !deleteDialog.includeDerived &&
          getModelKind(deleteDialog.target) === 'base' &&
          deleteDialog.derived.some((f) => /\.fbx$/i.test(f))

        return (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => {
              if (!deleteDialog.isDeleting) setDeleteDialog(null)
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 shadow-2xl p-4 space-y-3 text-xs text-slate-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-lg bg-rose-950/70 border border-rose-700/60 text-rose-300 shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="text-sm font-semibold text-slate-100">
                    {t(lang, 'Delete 3D model?', 'Slette 3D-modell?')}
                  </h3>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {t(
                      lang,
                      'Files are permanently removed from models/ in this project.',
                      'Filene slettes permanent fra models/-mappen i dette prosjektet.'
                    )}
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-2 flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-slate-100 truncate">
                  {deleteDialog.target}
                </span>
                <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${targetBadge.className}`}>
                  {targetBadge.label}
                </span>
              </div>

              {deleteDialog.derived.length > 0 && (
                <div className="rounded-lg border border-rose-800/60 bg-rose-950/25 p-2.5 space-y-2">
                  <label className="flex items-start gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={deleteDialog.includeDerived}
                      disabled={deleteDialog.isDeleting}
                      onChange={(e) =>
                        setDeleteDialog((prev) =>
                          prev ? { ...prev, includeDerived: e.target.checked } : null
                        )
                      }
                      className="mt-0.5 accent-rose-500"
                    />
                    <span className="text-[11px] font-medium text-rose-200 leading-snug">
                      {t(
                        lang,
                        `Also delete ${deleteDialog.derived.length} linked file(s) (rigging, animation, LOD)`,
                        `Slett også ${deleteDialog.derived.length} tilhørende fil(er) (rigging, animasjon, LOD)`
                      )}
                    </span>
                  </label>
                  <div className="max-h-32 overflow-y-auto space-y-1 pl-5">
                    {deleteDialog.derived.map((file) => {
                      const b = getDeleteBadge(getModelKind(file))
                      return (
                        <div
                          key={file}
                          className={`flex items-center justify-between gap-2 px-2 py-1 rounded border text-[10px] ${
                            deleteDialog.includeDerived
                              ? 'bg-slate-950/70 border-rose-900/50 text-slate-200'
                              : 'bg-slate-950/30 border-slate-800/70 text-slate-500 line-through'
                          }`}
                        >
                          <span className="font-mono truncate">{file}</span>
                          <span className={`text-[8px] font-semibold px-1 py-0.5 rounded border shrink-0 ${b.className}`}>
                            {b.label}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {showDonorWarning && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-700/60 bg-amber-950/30 px-2.5 py-2 text-[11px] text-amber-200">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                  <span>
                    {t(
                      lang,
                      'Keeping the .FBX without its .GLB PBR donor reduces material quality when reopened.',
                      'Hvis du beholder .FBX uten .GLB-donor, mister modellen PBR-kartene når den åpnes igjen.'
                    )}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={deleteDialog.isDeleting}
                  onClick={() => setDeleteDialog(null)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium disabled:opacity-50 transition"
                >
                  {t(lang, 'Cancel', 'Avbryt')}
                </button>
                <button
                  type="button"
                  disabled={deleteDialog.isDeleting}
                  onClick={() => void handleConfirmDeleteModel()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold disabled:opacity-50 transition"
                >
                  {deleteDialog.isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {totalToDelete > 1
                    ? t(lang, `Delete all (${totalToDelete} files)`, `Slett alle (${totalToDelete} filer)`)
                    : t(lang, 'Delete file', 'Slett fil')}
                </button>
              </div>
            </div>
          </div>
        )
      })()}
      {vramWarning && (
        <VramWarningModal
          lang={lang}
          jobLabel={vramWarning.jobLabel}
          result={vramWarning.result}
          isChecking={vramWarning.isChecking}
          onRecheck={() => void handleRecheckVram()}
          onCancel={() => setVramWarning(null)}
          onProceed={() => {
            const fn = vramWarning.action
            setVramWarning(null)
            fn()
          }}
        />
      )}
    </aside>
  )
}

import * as THREE from 'three'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import { create } from 'zustand'
import {
  ActiveLocalGpuJob,
  AIParametersMap,
  AIProviderType,
  AISettings,
  AppToast,
  CameraPresetCommand,
  ChatMessage,
  CSGOperation,
  EngineConnectionState,
  GameAssetGoal,
  LocalComfyJobType,
  MaterialProps,
  ModelOption,
  PipelineStage,
  PrimitiveType,
  SceneNodeData,
  SettingsTabType,
  TransformMode,
  ViewportShadingMode
} from '../types/scene'
import {
  createDefaultMaterial,
  DEFAULT_CRATE_BUILDER_CODE,
  DEFAULT_CRATE_PARAMETERS,
  PRIMITIVE_LABELS
} from '../utils/defaultModel'
import { executeBuilderCode, generateNodeId } from '../utils/builderRunner'
import {
  getRiggedScene,
  moveRiggedSceneKey,
  parseGlbArrayBufferToSceneNodes,
  pruneExternalGeometries,
  pruneRiggedScenes,
  registerRiggedScene
} from '../utils/glbImporter'
import {
  optimizeHumanoidSkeleton,
  RigSkeletonPreset,
  SkeletonOptimizeResult
} from '../utils/skeletonOptimizer'
import { performCSGOperation } from '../utils/csgUtils'
import { CONCEPT_2D_MODELS, Concept2DModelOption } from '../utils/imageConceptClient'
import { computeObjectBoundingBox, getRegisteredObject } from '../utils/sceneRegistry'
import { findPbrDonorForModel } from '../utils/modelLineage'
import {
  captureProjectThumbnail,
  compressThumbnailDataUrl,
  deleteRecentProject,
  getConceptImageKey,
  loadRecentProjects,
  parseProjectFileJson,
  PromptRigProject,
  renameRecentProject,
  stageToStepNumber,
  stepNumberToStage,
  stripHeavyNodeTextures,
  updateRecentProjectThumbnail,
  upsertRecentProject
} from '../utils/projectManager'

interface SceneSnapshot {
  nodes: Record<string, SceneNodeData>
  rootIds: string[]
  selectedIds: string[]
}

const SETTINGS_STORAGE_KEY = 'promptrig3d_settings_v2'
const LEGACY_SETTINGS_KEY = 'forge3d_studio_settings_v1'
let toastCounter = 0

function revokeProjectBlobUrls(
  state: {
    importedGlbUrl: string | null
    phase2Assets: { meshGlbUrl?: string; riggedGlbUrl?: string }
  },
  keepUrls: Set<string> = new Set()
): void {
  const candidates = new Set<string>()
  for (const url of [
    state.importedGlbUrl,
    state.phase2Assets.meshGlbUrl,
    state.phase2Assets.riggedGlbUrl
  ]) {
    if (url && url.startsWith('blob:') && !keepUrls.has(url)) {
      candidates.add(url)
    }
  }
  for (const url of candidates) {
    try {
      URL.revokeObjectURL(url)
    } catch {
      // Ignore revoke errors
    }
  }
}

const DEFAULT_SETTINGS: AISettings = {
  provider: 'local3d',
  language: 'en',
  stylePreset: 'stylized',
  meshDensity: 'balanced',
  comfyuiUrl: 'http://127.0.0.1:8188',
  hi3dResolution: '1024',
  orbitNavigation: 'standard',
  mcpEnabled: false,
  mcpPort: 3845
}

function loadSavedSettings(): AISettings {
  try {
    const raw =
      localStorage.getItem(SETTINGS_STORAGE_KEY) ??
      localStorage.getItem(LEGACY_SETTINGS_KEY)
    if (!raw) return DEFAULT_SETTINGS
    const parsed = JSON.parse(raw) as Partial<AISettings>
    return {
      ...DEFAULT_SETTINGS,
      language: parsed.language === 'no' ? 'no' : 'en',
      comfyuiUrl: parsed.comfyuiUrl ?? DEFAULT_SETTINGS.comfyuiUrl,
      stylePreset: parsed.stylePreset ?? DEFAULT_SETTINGS.stylePreset,
      meshDensity: parsed.meshDensity ?? DEFAULT_SETTINGS.meshDensity,
      hi3dResolution: parsed.hi3dResolution ?? DEFAULT_SETTINGS.hi3dResolution,
      orbitNavigation: parsed.orbitNavigation === 'blender' ? 'blender' : 'standard',
      mcpEnabled: parsed.mcpEnabled === true,
      mcpPort:
        typeof parsed.mcpPort === 'number' && Number.isFinite(parsed.mcpPort)
          ? parsed.mcpPort
          : DEFAULT_SETTINGS.mcpPort,
      provider: 'local3d'
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

function createInitialStarterScene(): SceneSnapshot {
  const res = executeBuilderCode(
    DEFAULT_CRATE_BUILDER_CODE,
    DEFAULT_CRATE_PARAMETERS,
    'SciFi_Crate'
  )
  if (!res.success || !res.rootNode || !res.childNodes) {
    return { nodes: {}, rootIds: [], selectedIds: [] }
  }
  const nodes: Record<string, SceneNodeData> = {
    [res.rootNode.id]: res.rootNode
  }
  for (const child of res.childNodes) {
    nodes[child.id] = child
  }
  return {
    nodes,
    rootIds: [res.rootNode.id],
    selectedIds: [res.rootNode.id]
  }
}

function cloneSnapshot(state: {
  nodes: Record<string, SceneNodeData>
  rootIds: string[]
  selectedIds: string[]
}): SceneSnapshot {
  const nodes: Record<string, SceneNodeData> = {}
  for (const [id, n] of Object.entries(state.nodes)) {
    nodes[id] = {
      ...n,
      position: [...n.position] as [number, number, number],
      rotation: [...n.rotation] as [number, number, number],
      scale: [...n.scale] as [number, number, number],
      ...(n.material ? { material: { ...n.material } } : {}),
      ...(n.parameters ? { parameters: structuredClone(n.parameters) } : {})
    }
  }
  return {
    nodes,
    rootIds: [...state.rootIds],
    selectedIds: [...state.selectedIds]
  }
}

function collectDescendants(nodes: Record<string, SceneNodeData>, parentId: string): string[] {
  const result: string[] = []
  for (const node of Object.values(nodes)) {
    if (node.parentId === parentId) {
      result.push(node.id)
      result.push(...collectDescendants(nodes, node.id))
    }
  }
  return result
}

function collectActiveExternalGeomIds(state: {
  nodes: Record<string, SceneNodeData>
  past: SceneSnapshot[]
  future: SceneSnapshot[]
}): Set<string> {
  const keep = new Set<string>()
  const addFromMap = (nodes: Record<string, SceneNodeData>) => {
    for (const node of Object.values(nodes)) {
      if (node.externalGeometryId) {
        keep.add(node.externalGeometryId)
      }
    }
  }
  addFromMap(state.nodes)
  for (const snap of state.past) addFromMap(snap.nodes)
  for (const snap of state.future) addFromMap(snap.nodes)
  return keep
}

function collectActiveRiggedSceneIds(state: {
  nodes: Record<string, SceneNodeData>
  past: SceneSnapshot[]
  future: SceneSnapshot[]
}): Set<string> {
  const keep = new Set<string>()
  const addFromMap = (nodes: Record<string, SceneNodeData>) => {
    for (const node of Object.values(nodes)) {
      if (node.riggedSceneId) {
        keep.add(node.riggedSceneId)
      }
    }
  }
  addFromMap(state.nodes)
  for (const snap of state.past) addFromMap(snap.nodes)
  for (const snap of state.future) addFromMap(snap.nodes)
  return keep
}

export interface EditorState {
  nodes: Record<string, SceneNodeData>
  rootIds: string[]
  selectedIds: string[]
  transformMode: TransformMode
  showGrid: boolean
  showHumanScale: boolean
  wireframe: boolean
  shadingMode: ViewportShadingMode
  cameraCommand: { type: CameraPresetCommand; nonce: number } | null
  assetGoal: GameAssetGoal
  showSkeleton: boolean
  activeAnimationIndex: number
  isAnimationPlaying: boolean
  animationSpeed: number
  animationProgress: number
  animationSeekTime: { time: number; nonce: number } | null
  totalTriangles: number
  past: SceneSnapshot[]
  future: SceneSnapshot[]

  chatMessages: ChatMessage[]
  toast: AppToast | null
  isAiLoading: boolean
  settings: AISettings
  settingsModalOpen: boolean
  settingsModalTab: SettingsTabType
  exportModalOpen: boolean
  exportDefaultFormat: 'glb' | 'fbx' | 'obj'
  mcpStatus: { running: boolean; port: number; host: string; error?: string }
  pipelineStage: PipelineStage
  referenceImage: string | null
  concept2DHistory: string[]
  localEngineHealth: { comfyui: EngineConnectionState }
  importedGlbUrl: string | null
  importedGlbName: string | null
  phase2Assets: {
    activeModelFile?: string | null
    glbRefs?: string[]
    fbxRefs?: string[]
    modelParents?: Record<string, string>
    conceptFileMap?: Record<string, string[]>
    meshGlbUrl?: string
    riggedGlbUrl?: string
    animatedFbxUrl?: string
  }
  activeLocalGpuJob: ActiveLocalGpuJob | null
  lastLocalComfyJobType: LocalComfyJobType | null

  activeProjectId: string | null
  activeProjectName: string
  activeProjectFolder: string | null
  activeProjectCreatedAt: number
  hasUnsavedChanges: boolean
  recentProjects: PromptRigProject[]
  discoveredModelsByProvider: Partial<Record<AIProviderType, ModelOption[]>>
  discovered2DModels: Concept2DModelOption[]
  lastModelSyncTime: number | null
  isSyncingModels: boolean

  // Selection & Modes
  selectNode: (id: string | null, multi?: boolean) => void
  setTransformMode: (mode: TransformMode) => void
  toggleGrid: () => void
  toggleHumanScale: () => void
  toggleWireframe: () => void
  setShadingMode: (mode: ViewportShadingMode) => void
  triggerCameraCommand: (type: CameraPresetCommand) => void
  setAssetGoal: (goal: GameAssetGoal) => void
  toggleSkeleton: () => void
  setActiveAnimationIndex: (idx: number) => void
  setIsAnimationPlaying: (playing: boolean) => void
  setAnimationSpeed: (speed: number) => void
  setAnimationProgress: (progress: number) => void
  seekAnimationTime: (time: number) => void
  setTotalTriangles: (count: number) => void

  // Scene mutations
  pushHistory: () => void
  undo: () => void
  redo: () => void
  newScene: () => void
  addPrimitive: (type: PrimitiveType) => void
  updateNodeTransform: (
    id: string,
    patch: Partial<Pick<SceneNodeData, 'position' | 'rotation' | 'scale'>>,
    recordHistory?: boolean
  ) => void
  updateNodeMaterial: (id: string, patch: Partial<MaterialProps>, recordHistory?: boolean) => void
  updateNodeParameter: (id: string, paramKey: string, value: number) => void
  renameNode: (id: string, name: string) => void
  toggleVisibility: (id: string) => void
  toggleLock: (id: string) => void
  deleteSelected: () => void
  duplicateSelected: () => void
  performCSG: (op: CSGOperation) => { success: boolean; error?: string }
  scaleObjectToHeightCm: (id: string, targetHeightCm: number) => void
  importExternalModel: (rootNode: SceneNodeData, childNodes: SceneNodeData[]) => void
  importGlbBufferToScene: (
    arrayBuffer: ArrayBuffer,
    name?: string,
    opts?: {
      replaceScene?: boolean
      kind?: 'mesh' | 'rigged'
      sourceModelFile?: string
      parentModelFile?: string
      pbrDonorBuffer?: ArrayBuffer
      rigPreset?: RigSkeletonPreset
      recordHistory?: boolean
      expectedProjectId?: string | null
    }
  ) => Promise<{ success: boolean; error?: string }>
  optimizeCurrentRig: (preset: RigSkeletonPreset) => SkeletonOptimizeResult | null
  setPhase2Asset: (patch: {
    activeModelFile?: string | null
    glbRefs?: string[]
    fbxRefs?: string[]
    modelParents?: Record<string, string>
    conceptFileMap?: Record<string, string[]>
    meshGlbUrl?: string
    riggedGlbUrl?: string
    animatedFbxUrl?: string
  }) => void
  removeProjectModelRefs: (deletedFilenames: string[], clearSceneIfActiveDeleted?: boolean) => void
  setActiveLocalGpuJob: (job: ActiveLocalGpuJob | null) => void
  clearActiveLocalGpuJob: () => void
  setLastLocalComfyJobType: (type: LocalComfyJobType | null) => void

  // AI & MCP builder execution
  applyAIBuilderResult: (payload: {
    builderCode?: string
    parameters?: AIParametersMap
    action: 'create' | 'modify_selected' | 'replace_selected' | 'add_parts'
    name?: string
    transformUpdate?: {
      position?: [number, number, number]
      rotation?: [number, number, number]
      scale?: [number, number, number]
    }
    materialUpdate?: Partial<MaterialProps>
  }) => { success: boolean; error?: string }

  // Project save/load
  serializeProject: () => string
  loadProject: (jsonStr: string) => { success: boolean; error?: string }

  // Chat & Settings
  addChatMessage: (msg: Omit<ChatMessage, 'id' | 'timestamp'>) => void
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void
  clearToast: () => void
  setAiLoading: (loading: boolean) => void
  updateSettings: (patch: Partial<AISettings>) => void
  setSettingsModalOpen: (open: boolean) => void
  openSettingsForProvider: (provider: SettingsTabType) => void
  setExportModalOpen: (open: boolean, format?: 'glb' | 'fbx' | 'obj') => void
  setMcpStatus: (status: { running: boolean; port: number; host: string; error?: string }) => void
  setPipelineStage: (stage: PipelineStage) => void
  setReferenceImage: (img: string | null) => void
  pushConcept2DImage: (imgUrl: string, assetFiles?: string[]) => void
  removeConcept2DImage: (imgUrl: string) => string[]
  pruneOtherConcept2DImages: () => string[]
  setLocalEngineHealth: (patch: Partial<{ comfyui: EngineConnectionState }>) => void

  createNewProject: (opts: {
    name?: string
    projectFolder?: string
    startStage: PipelineStage
    initialImage?: string | null
  }) => void
  openProjectById: (id: string) => boolean
  openProjectObject: (project: PromptRigProject) => void
  saveCurrentProject: () => PromptRigProject | null
  renameActiveProject: (name: string) => void
  closeProjectToHub: () => void
  deleteProjectFromHub: (id: string) => Promise<void>
  renameProjectInHub: (id: string, name: string) => void
  setDiscoveredModels: (provider: AIProviderType, models: ModelOption[]) => void
  setDiscovered2DModels: (models: Concept2DModelOption[]) => void
  setModelSyncStatus: (patch: { isSyncingModels?: boolean; lastModelSyncTime?: number | null }) => void
}

const initialScene = createInitialStarterScene()

export const useEditorStore = create<EditorState>((set, get) => ({
  nodes: initialScene.nodes,
  rootIds: initialScene.rootIds,
  selectedIds: initialScene.selectedIds,
  transformMode: 'translate',
  showGrid: true,
  showHumanScale: true,
  wireframe: false,
  shadingMode: 'pbr',
  cameraCommand: null,
  assetGoal: 'character',
  showSkeleton: true,
  activeAnimationIndex: 0,
  isAnimationPlaying: true,
  animationSpeed: 1,
  animationProgress: 0,
  animationSeekTime: null,
  totalTriangles: 0,
  past: [],
  future: [],

  chatMessages: [],
  toast: null,
  isAiLoading: false,
  settings: loadSavedSettings(),
  settingsModalOpen: false,
  settingsModalTab: 'local3d',
  exportModalOpen: false,
  exportDefaultFormat: 'glb',
  mcpStatus: { running: false, port: 3845, host: '127.0.0.1' },
  pipelineStage: 'concept_2d',
  referenceImage: null,
  concept2DHistory: [],
  localEngineHealth: { comfyui: 'unknown' },
  importedGlbUrl: null,
  importedGlbName: null,
  phase2Assets: {},
  activeLocalGpuJob: null,
  lastLocalComfyJobType: null,

  activeProjectId: null,
  activeProjectName: 'New 3D Project',
  activeProjectFolder: null,
  activeProjectCreatedAt: Date.now(),
  hasUnsavedChanges: false,
  recentProjects: loadRecentProjects(),
  discoveredModelsByProvider: {},
  discovered2DModels: CONCEPT_2D_MODELS,
  lastModelSyncTime: null,
  isSyncingModels: false,

  selectNode: (id, multi = false) => {
    set((state) => {
      if (id === null) {
        return { selectedIds: [] }
      }
      if (!state.nodes[id]) return state
      if (multi) {
        const exists = state.selectedIds.includes(id)
        return {
          selectedIds: exists
            ? state.selectedIds.filter((s) => s !== id)
            : [...state.selectedIds, id]
        }
      }
      return { selectedIds: [id] }
    })
  },

  setTransformMode: (mode) => set({ transformMode: mode }),
  toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),
  toggleHumanScale: () => set((s) => ({ showHumanScale: !s.showHumanScale })),
  toggleWireframe: () =>
    set((s) => {
      const nextWire = !s.wireframe
      return {
        wireframe: nextWire,
        shadingMode: nextWire ? 'wireframe' : 'pbr'
      }
    }),
  setShadingMode: (mode) =>
    set({
      shadingMode: mode,
      wireframe: mode === 'wireframe'
    }),
  triggerCameraCommand: (type) =>
    set({
      cameraCommand: { type, nonce: Date.now() + Math.random() }
    }),
  setAssetGoal: (goal) => set({ assetGoal: goal }),
  toggleSkeleton: () => set((s) => ({ showSkeleton: !s.showSkeleton })),
  setActiveAnimationIndex: (idx) => set({ activeAnimationIndex: idx, animationProgress: 0, animationSeekTime: null }),
  setIsAnimationPlaying: (playing) => set({ isAnimationPlaying: playing }),
  setAnimationSpeed: (speed) => set({ animationSpeed: speed }),
  setAnimationProgress: (progress) => set({ animationProgress: progress }),
  seekAnimationTime: (time) => set({ animationSeekTime: { time, nonce: Date.now() + Math.random() } }),
  setTotalTriangles: (count) => set({ totalTriangles: count }),

  pushHistory: () => {
    set((state) => ({
      past: [...state.past.slice(-49), cloneSnapshot(state)],
      future: [],
      hasUnsavedChanges: true
    }))
    const current = get()
    pruneExternalGeometries(collectActiveExternalGeomIds(current))
    pruneRiggedScenes(collectActiveRiggedSceneIds(current))
  },

  undo: () => {
    set((state) => {
      if (state.past.length === 0) return state
      const previous = state.past[state.past.length - 1]
      const newPast = state.past.slice(0, -1)
      return {
        nodes: previous.nodes,
        rootIds: previous.rootIds,
        selectedIds: previous.selectedIds,
        past: newPast,
        future: [cloneSnapshot(state), ...state.future.slice(0, 49)]
      }
    })
  },

  redo: () => {
    set((state) => {
      if (state.future.length === 0) return state
      const next = state.future[0]
      const newFuture = state.future.slice(1)
      return {
        nodes: next.nodes,
        rootIds: next.rootIds,
        selectedIds: next.selectedIds,
        past: [...state.past.slice(-49), cloneSnapshot(state)],
        future: newFuture
      }
    })
  },

  newScene: () => {
    const prev = get()
    revokeProjectBlobUrls(prev)
    prev.pushHistory()
    set({
      nodes: {},
      rootIds: [],
      selectedIds: [],
      importedGlbUrl: null,
      importedGlbName: null,
      animationSeekTime: null,
      phase2Assets: prev.phase2Assets.conceptFileMap
        ? { conceptFileMap: prev.phase2Assets.conceptFileMap }
        : {}
    })
    pruneExternalGeometries(collectActiveExternalGeomIds(get()))
    pruneRiggedScenes(collectActiveRiggedSceneIds(get()))
  },

  addPrimitive: (type) => {
    const state = get()
    state.pushHistory()
    const id = generateNodeId('prim')
    const count = Object.values(state.nodes).filter((n) => n.primitiveType === type).length + 1
    const node: SceneNodeData = {
      id,
      name: `${PRIMITIVE_LABELS[type]}_${count}`,
      kind: 'primitive',
      parentId: null,
      visible: true,
      locked: false,
      position: [0, 0.5, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      primitiveType: type,
      material: createDefaultMaterial()
    }
    set((s) => ({
      nodes: { ...s.nodes, [id]: node },
      rootIds: [...s.rootIds, id],
      selectedIds: [id]
    }))
  },

  updateNodeTransform: (id, patch, recordHistory = false) => {
    const state = get()
    if (!state.nodes[id]) return
    if (recordHistory) {
      state.pushHistory()
    }
    set((s) => ({
      nodes: {
        ...s.nodes,
        [id]: {
          ...s.nodes[id],
          ...patch
        }
      }
    }))
  },

  updateNodeMaterial: (id, patch, recordHistory = false) => {
    const state = get()
    const node = state.nodes[id]
    if (!node || !node.material) return
    if (recordHistory) {
      state.pushHistory()
    }
    const nextMaterial: MaterialProps = {
      ...node.material,
      ...patch
    }
    if (node.riggedSceneId) {
      const rigged = getRiggedScene(node.riggedSceneId)
      if (rigged) {
        rigged.scene.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return
          const originals = obj.userData?.originalMaterials as THREE.Material[] | undefined
          const targets = originals && originals.length > 0
            ? new Set<THREE.Material>(originals.filter(Boolean))
            : new Set<THREE.Material>((Array.isArray(obj.material) ? obj.material : [obj.material]).filter(Boolean))
          for (const mat of targets) {
            if (mat instanceof THREE.MeshStandardMaterial) {
              if (patch.color !== undefined) mat.color.set(nextMaterial.color)
              if (patch.roughness !== undefined) mat.roughness = nextMaterial.roughness
              if (patch.metalness !== undefined) mat.metalness = nextMaterial.metalness
              if (patch.emissive !== undefined) mat.emissive.set(nextMaterial.emissive)
              if (patch.emissiveIntensity !== undefined) mat.emissiveIntensity = nextMaterial.emissiveIntensity
              if (patch.flatShading !== undefined) {
                mat.flatShading = nextMaterial.flatShading
                mat.needsUpdate = true
              }
            }
          }
        })
      }
    }
    set((s) => ({
      nodes: {
        ...s.nodes,
        [id]: {
          ...s.nodes[id],
          material: nextMaterial
        }
      },
      hasUnsavedChanges: true
    }))
  },

  updateNodeParameter: (id, paramKey, value) => {
    const state = get()
    const node = state.nodes[id]
    if (!node || !node.builderCode || !node.parameters || !node.parameters[paramKey]) return

    const updatedParams: AIParametersMap = {
      ...node.parameters,
      [paramKey]: {
        ...node.parameters[paramKey],
        value
      }
    }

    const res = executeBuilderCode(node.builderCode, updatedParams, node.name, node.parentId)
    if (!res.success || !res.rootNode || !res.childNodes) return

    // Preserve existing child IDs/visibility/locks where names match
    const oldChildren = Object.values(state.nodes).filter((n) => n.parentId === id)
    const nextNodes = { ...state.nodes }

    // Remove old children
    for (const old of oldChildren) {
      delete nextNodes[old.id]
    }

    // Update root node's parameters
    nextNodes[id] = {
      ...node,
      parameters: updatedParams
    }

    // Insert regenerated children with parentId = id
    for (const child of res.childNodes) {
      const matchedOld = oldChildren.find((o) => o.name === child.name)
      const childId = matchedOld ? matchedOld.id : child.id
      nextNodes[childId] = {
        ...child,
        id: childId,
        parentId: id,
        visible: matchedOld ? matchedOld.visible : child.visible,
        locked: matchedOld ? matchedOld.locked : child.locked
      }
    }

    set({ nodes: nextNodes })
  },

  renameNode: (id, name) => {
    const trimmed = name.trim()
    if (!trimmed) return
    set((s) => {
      if (!s.nodes[id]) return s
      return {
        nodes: {
          ...s.nodes,
          [id]: { ...s.nodes[id], name: trimmed }
        }
      }
    })
  },

  toggleVisibility: (id) => {
    set((s) => {
      const node = s.nodes[id]
      if (!node) return s
      return {
        nodes: {
          ...s.nodes,
          [id]: { ...node, visible: !node.visible }
        }
      }
    })
  },

  toggleLock: (id) => {
    set((s) => {
      const node = s.nodes[id]
      if (!node) return s
      return {
        nodes: {
          ...s.nodes,
          [id]: { ...node, locked: !node.locked }
        }
      }
    })
  },

  deleteSelected: () => {
    const state = get()
    if (state.selectedIds.length === 0) return
    state.pushHistory()

    const toDelete = new Set<string>()
    for (const id of state.selectedIds) {
      toDelete.add(id)
      for (const desc of collectDescendants(state.nodes, id)) {
        toDelete.add(desc)
      }
    }

    const nextNodes: Record<string, SceneNodeData> = {}
    for (const [id, node] of Object.entries(state.nodes)) {
      if (!toDelete.has(id)) {
        nextNodes[id] = node
      }
    }

    const nextRootIds = state.rootIds.filter((rid) => !toDelete.has(rid))
    const sceneNowEmpty = Object.keys(nextNodes).length === 0
    set({
      nodes: nextNodes,
      rootIds: nextRootIds,
      selectedIds: [],
      ...(sceneNowEmpty
        ? {
            importedGlbUrl: null,
            importedGlbName: null,
            animationSeekTime: null
          }
        : {})
    })
    pruneExternalGeometries(collectActiveExternalGeomIds(get()))
    pruneRiggedScenes(collectActiveRiggedSceneIds(get()))
  },

  duplicateSelected: () => {
    const state = get()
    if (state.selectedIds.length === 0) return

    // Filter to top-level selected roots (skip nodes whose ancestor is also selected)
    const selectedSet = new Set(state.selectedIds)
    const topLevelSelected = state.selectedIds.filter((id) => {
      let cur = state.nodes[id]
      if (!cur) return false
      while (cur.parentId) {
        if (selectedSet.has(cur.parentId)) return false
        cur = state.nodes[cur.parentId]
        if (!cur) break
      }
      return true
    })
    if (topLevelSelected.length === 0) return

    state.pushHistory()

    const nextNodes = { ...state.nodes }
    const nextRootIds = [...state.rootIds]
    const newSelected: string[] = []

    const cloneNodeWithRig = (src: SceneNodeData): SceneNodeData => {
      const cloned = structuredClone(src)
      if (src.riggedSceneId) {
        const origEntry = getRiggedScene(src.riggedSceneId)
        if (origEntry) {
          const newRigId = generateNodeId('rig')
          const clonedScene = SkeletonUtils.clone(origEntry.scene) as THREE.Group
          registerRiggedScene(newRigId, {
            scene: clonedScene,
            animations: origEntry.animations.map((c) => c.clone()),
            boneCount: origEntry.boneCount
          })
          cloned.riggedSceneId = newRigId
        }
      }
      return cloned
    }

    for (const srcId of topLevelSelected) {
      const src = state.nodes[srcId]
      if (!src) continue

      const idMap = new Map<string, string>()
      const newRootId = generateNodeId(src.kind)
      idMap.set(srcId, newRootId)

      const clonedRoot: SceneNodeData = {
        ...cloneNodeWithRig(src),
        id: newRootId,
        name: `${src.name}_Copy`,
        position: [src.position[0] + 0.5, src.position[1], src.position[2]]
      }
      nextNodes[newRootId] = clonedRoot
      if (clonedRoot.parentId === null) {
        nextRootIds.push(newRootId)
      }
      newSelected.push(newRootId)

      const descendants = collectDescendants(state.nodes, srcId)
      for (const descId of descendants) {
        const desc = state.nodes[descId]
        if (!desc) continue
        const newDescId = generateNodeId(desc.kind)
        idMap.set(descId, newDescId)
        nextNodes[newDescId] = {
          ...cloneNodeWithRig(desc),
          id: newDescId,
          parentId: desc.parentId ? idMap.get(desc.parentId) ?? newRootId : newRootId
        }
      }
    }

    set({
      nodes: nextNodes,
      rootIds: nextRootIds,
      selectedIds: newSelected
    })
  },

  performCSG: (op) => {
    const state = get()
    if (state.selectedIds.length !== 2) {
      return { success: false, error: 'Select exactly 2 parts for CSG operation.' }
    }
    const nodeA = state.nodes[state.selectedIds[0]]
    const nodeB = state.nodes[state.selectedIds[1]]
    if (!nodeA || !nodeB) {
      return { success: false, error: 'Selected objects were not found.' }
    }

    const res = performCSGOperation(nodeA, nodeB, op)
    if (!res.success || !res.resultNode) {
      return { success: false, error: res.error }
    }

    state.pushHistory()
    const toRemove = new Set([
      nodeA.id,
      nodeB.id,
      ...collectDescendants(state.nodes, nodeA.id),
      ...collectDescendants(state.nodes, nodeB.id)
    ])
    const nextNodes: Record<string, SceneNodeData> = {}
    for (const [id, node] of Object.entries(state.nodes)) {
      if (!toRemove.has(id)) {
        nextNodes[id] = node
      }
    }
    nextNodes[res.resultNode.id] = res.resultNode

    set({
      nodes: nextNodes,
      rootIds: [...state.rootIds.filter((id) => !toRemove.has(id)), res.resultNode.id],
      selectedIds: [res.resultNode.id]
    })
    pruneExternalGeometries(collectActiveExternalGeomIds(get()))
    pruneRiggedScenes(collectActiveRiggedSceneIds(get()))
    return { success: true }
  },

  scaleObjectToHeightCm: (id, targetHeightCm) => {
    const state = get()
    const initialNode = state.nodes[id]
    if (!initialNode || targetHeightCm <= 0) return

    // If a child mesh is selected, scale & ground its top-level root group
    let targetNode = initialNode
    while (targetNode.parentId && state.nodes[targetNode.parentId]) {
      targetNode = state.nodes[targetNode.parentId]
    }
    if (targetNode.locked || initialNode.locked) return

    const obj = getRegisteredObject(targetNode.id)
    if (!obj) return

    const box = computeObjectBoundingBox(targetNode.id)
    if (!box) return

    const currentHeightM = box.max.y - box.min.y
    if (currentHeightM <= 0.0001) return

    const targetHeightM = targetHeightCm / 100
    const factor = targetHeightM / currentHeightM

    state.pushHistory()
    const newScale: [number, number, number] = [
      Number((targetNode.scale[0] * factor).toFixed(4)),
      Number((targetNode.scale[1] * factor).toFixed(4)),
      Number((targetNode.scale[2] * factor).toFixed(4))
    ]

    let newPosY = targetNode.position[1]
    if (targetNode.parentId === null) {
      // Keep bottom grounded at y = 0 after scaling around targetNode.position
      const distToBottom = targetNode.position[1] - box.min.y
      newPosY = Number((distToBottom * factor).toFixed(4))
    }

    set((s) => ({
      nodes: {
        ...s.nodes,
        [targetNode.id]: {
          ...s.nodes[targetNode.id],
          scale: newScale,
          position: [targetNode.position[0], newPosY, targetNode.position[2]]
        }
      }
    }))
  },

  importExternalModel: (rootNode, childNodes) => {
    const state = get()
    const prevSnapshot = cloneSnapshot(state)
    const nextNodes = { ...state.nodes, [rootNode.id]: rootNode }
    for (const child of childNodes) {
      nextNodes[child.id] = child
    }
    set({
      nodes: nextNodes,
      rootIds: [...state.rootIds, rootNode.id],
      selectedIds: [rootNode.id],
      past: [...state.past.slice(-49), prevSnapshot],
      future: [],
      hasUnsavedChanges: true
    })
    const current = get()
    pruneExternalGeometries(collectActiveExternalGeomIds(current))
    pruneRiggedScenes(collectActiveRiggedSceneIds(current))
  },

  setPhase2Asset: (patch) =>
    set((state) => ({
      phase2Assets: { ...state.phase2Assets, ...patch },
      hasUnsavedChanges: true
    })),

  setActiveLocalGpuJob: (job) => set({ activeLocalGpuJob: job }),
  clearActiveLocalGpuJob: () => set({ activeLocalGpuJob: null }),
  setLastLocalComfyJobType: (type) => set({ lastLocalComfyJobType: type }),

  removeProjectModelRefs: (deletedFilenames, clearSceneIfActiveDeleted = true) => {
    if (deletedFilenames.length === 0) return
    const state = get()
    const deletedSet = new Set(deletedFilenames)
    const baseOf = (p: string | null | undefined) => (p ? p.split(/[/\\]/).pop() ?? p : '')

    const nextGlbRefs = (state.phase2Assets.glbRefs ?? []).filter(
      (ref) => !deletedSet.has(baseOf(ref))
    )
    const nextFbxRefs = (state.phase2Assets.fbxRefs ?? []).filter(
      (ref) => !deletedSet.has(baseOf(ref))
    )
    const nextModelParents: Record<string, string> = {}
    for (const [child, parent] of Object.entries(state.phase2Assets.modelParents ?? {})) {
      if (!deletedSet.has(child) && !deletedSet.has(parent)) {
        nextModelParents[child] = parent
      }
    }

    const activeFileBase = baseOf(state.phase2Assets.activeModelFile)
    const activeGlbNameBase = baseOf(state.importedGlbName)
    const isActiveDeleted = Boolean(
      (activeFileBase && deletedSet.has(activeFileBase)) ||
        (activeGlbNameBase && deletedSet.has(activeGlbNameBase))
    )

    if (clearSceneIfActiveDeleted && isActiveDeleted) {
      revokeProjectBlobUrls(state)
      set({
        nodes: {},
        rootIds: [],
        selectedIds: [],
        past: [],
        future: [],
        importedGlbUrl: null,
        importedGlbName: null,
        activeAnimationIndex: 0,
        isAnimationPlaying: true,
        animationProgress: 0,
        animationSeekTime: null,
        hasUnsavedChanges: true,
        phase2Assets: {
          activeModelFile: null,
          glbRefs: nextGlbRefs,
          fbxRefs: nextFbxRefs,
          modelParents: nextModelParents,
          ...(state.phase2Assets.conceptFileMap
            ? { conceptFileMap: state.phase2Assets.conceptFileMap }
            : {})
        }
      })
      pruneExternalGeometries(new Set())
      pruneRiggedScenes(new Set())
      return
    }

    set({
      hasUnsavedChanges: true,
      phase2Assets: {
        ...state.phase2Assets,
        ...(isActiveDeleted ? { activeModelFile: null } : {}),
        glbRefs: nextGlbRefs,
        fbxRefs: nextFbxRefs,
        modelParents: nextModelParents
      }
    })
  },

  importGlbBufferToScene: async (arrayBuffer, name = 'ComfyUI_Model', opts) => {
    try {
      const { rootNode, childNodes } = await parseGlbArrayBufferToSceneNodes(
        arrayBuffer,
        name,
        opts?.pbrDonorBuffer,
        opts?.rigPreset
      )

      const state = get()
      if (opts?.expectedProjectId !== undefined && state.activeProjectId !== opts.expectedProjectId) {
        // Project changed while parsing — discard newly registered geometries/rigged scenes
        pruneExternalGeometries(collectActiveExternalGeomIds(state))
        pruneRiggedScenes(collectActiveRiggedSceneIds(state))
        return { success: false, error: 'Project changed while loading model.' }
      }

      const blob = new Blob([arrayBuffer], { type: 'model/gltf-binary' })
      const blobUrl = URL.createObjectURL(blob)

      const prevUrls = {
        importedGlbUrl: state.importedGlbUrl,
        phase2Assets: state.phase2Assets
      }
      const shouldRecordHistory = opts?.recordHistory !== false
      const nextPast = shouldRecordHistory
        ? [...state.past.slice(-49), cloneSnapshot(state)]
        : state.past
      const nextFuture = shouldRecordHistory ? [] : state.future
      const baseNodes = opts?.replaceScene ? {} : { ...state.nodes }
      const nextNodes = { ...baseNodes, [rootNode.id]: rootNode }
      for (const child of childNodes) {
        nextNodes[child.id] = child
      }
      const nextRootIds = opts?.replaceScene ? [rootNode.id] : [...state.rootIds, rootNode.id]

      const sourceModelFile = opts?.sourceModelFile
      const isFbxSource = Boolean(sourceModelFile && /\.fbx$/i.test(sourceModelFile))
      const prevGlbRefs = state.phase2Assets.glbRefs ?? []
      const prevFbxRefs = state.phase2Assets.fbxRefs ?? []
      const nextGlbRefs =
        sourceModelFile && !isFbxSource
          ? [sourceModelFile, ...prevGlbRefs.filter((r) => r !== sourceModelFile)].slice(0, 20)
          : prevGlbRefs
      const nextFbxRefs =
        sourceModelFile && isFbxSource
          ? [sourceModelFile, ...prevFbxRefs.filter((r) => r !== sourceModelFile)].slice(0, 20)
          : prevFbxRefs

      const childBase = sourceModelFile ? sourceModelFile.split(/[/\\]/).pop() : undefined
      const parentBase = opts?.parentModelFile ? opts.parentModelFile.split(/[/\\]/).pop() : undefined
      const nextModelParents =
        childBase && parentBase && childBase !== parentBase
          ? { ...(state.phase2Assets.modelParents ?? {}), [childBase]: parentBase }
          : state.phase2Assets.modelParents

      const nextPhase2 = {
        ...state.phase2Assets,
        ...(sourceModelFile
          ? { activeModelFile: sourceModelFile, glbRefs: nextGlbRefs, fbxRefs: nextFbxRefs }
          : {}),
        ...(nextModelParents ? { modelParents: nextModelParents } : {}),
        ...(opts?.kind === 'rigged' ? { riggedGlbUrl: blobUrl } : { meshGlbUrl: blobUrl })
      }
      const keepUrls = new Set<string>([blobUrl])
      if (nextPhase2.meshGlbUrl) keepUrls.add(nextPhase2.meshGlbUrl)
      if (nextPhase2.riggedGlbUrl) keepUrls.add(nextPhase2.riggedGlbUrl)
      revokeProjectBlobUrls(prevUrls, keepUrls)

      set({
        nodes: nextNodes,
        rootIds: nextRootIds,
        selectedIds: [rootNode.id],
        past: nextPast,
        future: nextFuture,
        importedGlbUrl: blobUrl,
        importedGlbName: name,
        phase2Assets: nextPhase2,
        activeAnimationIndex: 0,
        isAnimationPlaying: true,
        animationProgress: 0,
        animationSeekTime: null,
        hasUnsavedChanges: shouldRecordHistory ? true : state.hasUnsavedChanges
      })
      // Prune only AFTER the new nodes are committed to state so freshly parsed geometries survive!
      pruneExternalGeometries(collectActiveExternalGeomIds(get()))
      pruneRiggedScenes(collectActiveRiggedSceneIds(get()))
      return { success: true }
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  },

  optimizeCurrentRig: (preset) => {
    const state = get()
    const rigNode = Object.values(state.nodes).find(
      (n) => n.riggedSceneId && (n.boneCount ?? 0) > 0
    )
    if (!rigNode?.riggedSceneId) return null
    const entry = getRiggedScene(rigNode.riggedSceneId)
    if (!entry) return null

    const result = optimizeHumanoidSkeleton(entry.scene, preset, entry.animations)
    if (!result.applied) return result

    const newRiggedId = `${rigNode.riggedSceneId.replace(/_opt\d+$/, '')}_opt${Date.now()}`
    moveRiggedSceneKey(rigNode.riggedSceneId, newRiggedId, {
      ...entry,
      boneCount: result.finalBoneCount
    })

    set({
      nodes: {
        ...state.nodes,
        [rigNode.id]: {
          ...rigNode,
          riggedSceneId: newRiggedId,
          boneCount: result.finalBoneCount
        }
      },
      hasUnsavedChanges: true
    })
    return result
  },

  applyAIBuilderResult: ({
    builderCode,
    parameters,
    action,
    name,
    transformUpdate,
    materialUpdate
  }) => {
    const state = get()
    const selectedId = state.selectedIds[0] ?? null
    const selectedNode = selectedId ? state.nodes[selectedId] : null

    // Handle direct transformUpdate / materialUpdate on selected object
    if (
      (action === 'modify_selected' || action === 'replace_selected') &&
      selectedNode &&
      (transformUpdate || materialUpdate) &&
      (!builderCode || !builderCode.trim())
    ) {
      state.pushHistory()
      const nextNodes = { ...state.nodes }

      if (transformUpdate) {
        nextNodes[selectedNode.id] = {
          ...nextNodes[selectedNode.id],
          ...(transformUpdate.position ? { position: transformUpdate.position } : {}),
          ...(transformUpdate.rotation ? { rotation: transformUpdate.rotation } : {}),
          ...(transformUpdate.scale ? { scale: transformUpdate.scale } : {})
        }
      }

      if (materialUpdate) {
        if (nextNodes[selectedNode.id].material) {
          nextNodes[selectedNode.id] = {
            ...nextNodes[selectedNode.id],
            material: {
              ...nextNodes[selectedNode.id].material!,
              ...materialUpdate
            }
          }
        } else {
          // If group selected, apply materialUpdate to its child meshes
          const descIds = collectDescendants(nextNodes, selectedNode.id)
          for (const did of descIds) {
            if (nextNodes[did]?.material) {
              nextNodes[did] = {
                ...nextNodes[did],
                material: {
                  ...nextNodes[did].material!,
                  ...materialUpdate
                }
              }
            }
          }
        }
      }

      set({ nodes: nextNodes })
      return { success: true }
    }

    if (!builderCode || !builderCode.trim()) {
      return { success: false, error: 'builderCode is missing or empty.' }
    }

    // Replace only the selected node (preserving parent & rest of model)
    if (action === 'replace_selected' && selectedNode) {
      const res = executeBuilderCode(
        builderCode,
        parameters,
        name || selectedNode.name,
        selectedNode.parentId,
        false
      )
      if (!res.success || !res.rootNode || !res.childNodes) {
        return { success: false, error: res.error ?? 'Unknown error while executing builderCode.' }
      }

      state.pushHistory()
      const toRemove = new Set<string>([selectedNode.id, ...collectDescendants(state.nodes, selectedNode.id)])
      const nextNodes: Record<string, SceneNodeData> = {}
      for (const [id, node] of Object.entries(state.nodes)) {
        if (!toRemove.has(id)) {
          nextNodes[id] = node
        }
      }

      let newSelectedId = res.rootNode.id
      let nextRootIds = [...state.rootIds]

      if (res.childNodes.length === 1 && selectedNode.kind !== 'group') {
        // Put the single replacement mesh directly in place of selectedNode
        const single = {
          ...res.childNodes[0],
          name: res.childNodes[0].name || selectedNode.name,
          parentId: selectedNode.parentId
        }
        nextNodes[single.id] = single
        newSelectedId = single.id
        if (selectedNode.parentId === null) {
          nextRootIds = nextRootIds.map((id) => (id === selectedNode.id ? single.id : id))
        }
      } else {
        nextNodes[res.rootNode.id] = res.rootNode
        for (const child of res.childNodes) {
          nextNodes[child.id] = child
        }
        if (selectedNode.parentId === null) {
          nextRootIds = nextRootIds.map((id) => (id === selectedNode.id ? res.rootNode!.id : id))
        }
      }

      set({
        nodes: nextNodes,
        rootIds: nextRootIds,
        selectedIds: [newSelectedId]
      })
      return { success: true }
    }

    const parentId =
      action === 'modify_selected' && selectedNode
        ? selectedNode.kind === 'group'
          ? selectedNode.id
          : selectedNode.parentId
        : null

    const res = executeBuilderCode(
      builderCode,
      parameters,
      name,
      parentId,
      action === 'create' || action === 'add_parts',
      action === 'create'
    )
    if (!res.success || !res.rootNode || !res.childNodes) {
      return { success: false, error: res.error ?? 'Unknown error while executing builderCode.' }
    }

    state.pushHistory()

    if (action === 'create') {
      const nextNodes: Record<string, SceneNodeData> = {
        [res.rootNode.id]: res.rootNode
      }
      for (const child of res.childNodes) {
        nextNodes[child.id] = child
      }
      set({
        nodes: nextNodes,
        rootIds: [res.rootNode.id],
        selectedIds: [res.rootNode.id]
      })
    } else {
      const nextNodes = { ...state.nodes, [res.rootNode.id]: res.rootNode }
      for (const child of res.childNodes) {
        nextNodes[child.id] = child
      }
      const nextRootIds =
        parentId === null ? [...state.rootIds, res.rootNode.id] : [...state.rootIds]

      set({
        nodes: nextNodes,
        rootIds: nextRootIds,
        selectedIds: [res.rootNode.id]
      })
    }

    return { success: true }
  },

  serializeProject: () => {
    const state = get()
    const latestCode = [...state.chatMessages]
      .reverse()
      .find((m) => m.role === 'assistant' && m.aiResponse?.builderCode)
      ?.aiResponse?.builderCode
    const persistNodes = state.phase2Assets.activeModelFile
      ? stripHeavyNodeTextures(state.nodes)
      : state.nodes

    const project: PromptRigProject = {
      version: 1,
      app: 'PromptRig3D',
      id: state.activeProjectId || generateNodeId('proj'),
      name: state.activeProjectName || 'New 3D Project',
      projectFolder: state.activeProjectFolder ?? undefined,
      createdAt: state.activeProjectCreatedAt || Date.now(),
      updatedAt: Date.now(),
      thumbnail: captureProjectThumbnail(state.referenceImage),
      activeStep: stageToStepNumber(state.pipelineStage),
      concept2D: {
        referenceImage: state.referenceImage,
        historyImages: state.concept2DHistory
      },
      scene: {
        nodes: persistNodes,
        rootIds: state.rootIds,
        meshDensity: state.settings.meshDensity || 'balanced',
        builderCode: latestCode
      },
      chatMessages: state.chatMessages,
      phase2Assets: {
        activeModelFile: state.phase2Assets.activeModelFile ?? null,
        glbRefs: state.phase2Assets.glbRefs ?? [],
        fbxRefs: state.phase2Assets.fbxRefs ?? [],
        modelParents: state.phase2Assets.modelParents ?? {},
        conceptFileMap: state.phase2Assets.conceptFileMap ?? {}
      }
    }
    return JSON.stringify(project, null, 2)
  },

  loadProject: (jsonStr) => {
    const res = parseProjectFileJson(jsonStr)
    if (!res.project) {
      return { success: false, error: res.error || 'Invalid project file.' }
    }
    get().openProjectObject(res.project)
    return { success: true }
  },

  addChatMessage: (msg) => {
    set((s) => ({
      hasUnsavedChanges: true,
      chatMessages: [
        ...s.chatMessages,
        {
          ...msg,
          id: generateNodeId('msg'),
          timestamp: Date.now()
        }
      ]
    }))
  },

  showToast: (message, type = 'info') => {
    toastCounter += 1
    set({ toast: { id: toastCounter, type, message } })
  },

  clearToast: () => set({ toast: null }),

  setAiLoading: (loading) => set({ isAiLoading: loading }),

  updateSettings: (patch) => {
    let nextSettings: AISettings | null = null
    set((s) => {
      const next = { ...s.settings, ...patch }
      nextSettings = next
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Ignore storage errors
      }
      return { settings: next }
    })
    if (nextSettings && (patch.mcpEnabled !== undefined || patch.mcpPort !== undefined)) {
      const cfg = nextSettings as AISettings
      void window.promptrig3d
        ?.setMcpConfig(cfg.mcpEnabled, cfg.mcpPort)
        .then((st) => set({ mcpStatus: st }))
        .catch(() => {})
    }
  },

  setSettingsModalOpen: (open) =>
    set((s) => ({
      settingsModalOpen: open,
      settingsModalTab: open ? s.settings.provider : s.settingsModalTab
    })),
  openSettingsForProvider: (provider) =>
    set({
      settingsModalOpen: true,
      settingsModalTab: provider
    }),
  setExportModalOpen: (open, format) =>
    set((s) => ({
      exportModalOpen: open,
      exportDefaultFormat: format ?? s.exportDefaultFormat
    })),
  setMcpStatus: (mcpStatus) => set({ mcpStatus }),
  setPipelineStage: (pipelineStage) =>
    set((s) => (s.pipelineStage === pipelineStage ? s : { pipelineStage })),
  setReferenceImage: (referenceImage) => set({ referenceImage, hasUnsavedChanges: true }),
  pushConcept2DImage: (imgUrl, assetFiles) =>
    set((s) => {
      const nextHistory = [imgUrl, ...s.concept2DHistory.filter((i) => i !== imgUrl)].slice(0, 8)
      const nextConceptFileMap =
        assetFiles && assetFiles.length > 0
          ? {
              ...(s.phase2Assets.conceptFileMap ?? {}),
              [getConceptImageKey(imgUrl)]: assetFiles
            }
          : s.phase2Assets.conceptFileMap
      return {
        referenceImage: imgUrl,
        hasUnsavedChanges: true,
        concept2DHistory: nextHistory,
        ...(nextConceptFileMap
          ? { phase2Assets: { ...s.phase2Assets, conceptFileMap: nextConceptFileMap } }
          : {})
      }
    }),
  removeConcept2DImage: (imgUrl) => {
    const state = get()
    const idx = state.concept2DHistory.indexOf(imgUrl)
    const nextHistory = state.concept2DHistory.filter((i) => i !== imgUrl)
    const nextRef =
      state.referenceImage === imgUrl
        ? (nextHistory[Math.min(Math.max(0, idx), nextHistory.length - 1)] ?? null)
        : state.referenceImage

    const key = getConceptImageKey(imgUrl)
    const currentMap = state.phase2Assets.conceptFileMap ?? {}
    const filesToDelete = currentMap[key] ?? []
    const nextMap: Record<string, string[]> = { ...currentMap }
    delete nextMap[key]

    set({
      referenceImage: nextRef,
      concept2DHistory: nextHistory,
      hasUnsavedChanges: true,
      phase2Assets: {
        ...state.phase2Assets,
        conceptFileMap: nextMap
      }
    })
    return filesToDelete
  },
  pruneOtherConcept2DImages: () => {
    const state = get()
    const active = state.referenceImage
    if (!active) return []
    const removed = state.concept2DHistory.filter((i) => i !== active)
    if (removed.length === 0) return []

    const currentMap = state.phase2Assets.conceptFileMap ?? {}
    const nextMap: Record<string, string[]> = { ...currentMap }
    const filesToDelete: string[] = []
    for (const img of removed) {
      const key = getConceptImageKey(img)
      const mapped = currentMap[key]
      if (mapped && mapped.length > 0) {
        filesToDelete.push(...mapped)
      }
      delete nextMap[key]
    }

    const nextHistory = state.concept2DHistory.includes(active) ? [active] : []
    set({
      concept2DHistory: nextHistory,
      hasUnsavedChanges: true,
      phase2Assets: {
        ...state.phase2Assets,
        conceptFileMap: nextMap
      }
    })
    return filesToDelete
  },
  setLocalEngineHealth: (patch) =>
    set((s) => ({ localEngineHealth: { ...s.localEngineHealth, ...patch } })),

  createNewProject: ({ name, projectFolder, startStage, initialImage }) => {
    const prev = get()
    revokeProjectBlobUrls(prev)
    const now = Date.now()
    const id = generateNodeId('proj')
    const cleanName = name?.trim() || 'New 3D Project'
    const starterScene =
      startStage === 'mesh_3d' && !initialImage
        ? createInitialStarterScene()
        : { nodes: {}, rootIds: [], selectedIds: [] }
    const welcomeContent =
      startStage === 'concept_2d'
        ? `Project **${cleanName}** created at Step 1 (2D Concept). Upload or generate a 2D image and send it forward to 3D!`
        : `Project **${cleanName}** created! Generate a 3D mesh from a 2D concept image with Pixal3D / TRELLIS.2.`

    const welcomeMsg: ChatMessage = {
      id: generateNodeId('msg'),
      role: 'assistant',
      content: welcomeContent,
      timestamp: now
    }

    const newProj: PromptRigProject = {
      version: 1,
      app: 'PromptRig3D',
      id,
      name: cleanName,
      projectFolder,
      createdAt: now,
      updatedAt: now,
      thumbnail: initialImage ?? null,
      activeStep: stageToStepNumber(startStage),
      concept2D: {
        referenceImage: initialImage ?? null,
        historyImages: initialImage ? [initialImage] : []
      },
      scene: {
        nodes: starterScene.nodes,
        rootIds: starterScene.rootIds,
        meshDensity: get().settings.meshDensity || 'balanced'
      },
      chatMessages: [welcomeMsg],
      phase2Assets: {}
    }

    const recentProjects = upsertRecentProject(newProj)
    if (projectFolder) {
      const api = window.promptrig3d
      void api?.saveProjectToFolder(projectFolder, JSON.stringify(newProj, null, 2))
    }
    set({
      activeProjectId: id,
      activeProjectName: cleanName,
      activeProjectFolder: projectFolder ?? null,
      activeProjectCreatedAt: now,
      hasUnsavedChanges: false,
      recentProjects,
      pipelineStage: startStage,
      nodes: starterScene.nodes,
      rootIds: starterScene.rootIds,
      selectedIds: starterScene.selectedIds,
      past: [],
      future: [],
      importedGlbUrl: null,
      importedGlbName: null,
      phase2Assets: {},
      activeAnimationIndex: 0,
      isAnimationPlaying: true,
      animationProgress: 0,
      animationSeekTime: null,
      referenceImage: initialImage ?? null,
      concept2DHistory: initialImage ? [initialImage] : [],
      chatMessages: [welcomeMsg]
    })
    pruneExternalGeometries(new Set())
    pruneRiggedScenes(new Set())
  },

  openProjectObject: (project) => {
    const state = get()
    revokeProjectBlobUrls(state)
    const recentProjects = upsertRecentProject(project)
    if (project.scene.meshDensity && project.scene.meshDensity !== state.settings.meshDensity) {
      state.updateSettings({ meshDensity: project.scene.meshDensity })
    }
    const savedActiveModel = project.phase2Assets?.activeModelFile ?? null
    set({
      activeProjectId: project.id,
      activeProjectName: project.name,
      activeProjectFolder: project.projectFolder ?? null,
      activeProjectCreatedAt: project.createdAt,
      hasUnsavedChanges: false,
      recentProjects,
      pipelineStage: stepNumberToStage(project.activeStep),
      nodes: project.scene.nodes,
      rootIds: project.scene.rootIds,
      selectedIds: project.scene.rootIds.length > 0 ? [project.scene.rootIds[0]] : [],
      past: [],
      future: [],
      importedGlbUrl: null,
      importedGlbName: savedActiveModel ? savedActiveModel.split(/[/\\]/).pop() ?? null : null,
      phase2Assets: {
        activeModelFile: savedActiveModel,
        glbRefs: project.phase2Assets?.glbRefs ?? [],
        fbxRefs: project.phase2Assets?.fbxRefs ?? [],
        modelParents: project.phase2Assets?.modelParents ?? {},
        conceptFileMap: project.phase2Assets?.conceptFileMap ?? {}
      },
      activeAnimationIndex: 0,
      isAnimationPlaying: true,
      animationProgress: 0,
      animationSeekTime: null,
      referenceImage: project.concept2D?.referenceImage ?? null,
      concept2DHistory: project.concept2D?.historyImages ?? [],
      chatMessages:
        project.chatMessages.length > 0
          ? project.chatMessages
          : [
              {
                id: generateNodeId('msg'),
                role: 'assistant',
                content: `Opened project **${project.name}**.`,
                timestamp: Date.now()
              }
            ]
    })
    pruneExternalGeometries(new Set())
    pruneRiggedScenes(new Set())

    // Rehydrate saved 2D concepts (concepts/) + 3D model (.glb/.fbx/.gltf) + PBR donor GLB (models/) automatically!
    const folder = project.projectFolder
    const api = window.promptrig3d
    if (folder && api?.readProjectAsset) {
      void (async () => {
        try {
          let modelRel = savedActiveModel
          let assetsModels: string[] = []
          let assetsConcepts: string[] = []
          if (api.listProjectAssets) {
            const assets = await api.listProjectAssets(folder)
            assetsModels = assets.models
            assetsConcepts = assets.concepts
            if (!modelRel) {
              const latestModel = assetsModels.find((f) => /\.(glb|fbx|gltf)$/i.test(f))
              if (latestModel) modelRel = `models/${latestModel}`
            }
          }

          // Rehydrate 2D concept images from the chosen project folder when localStorage stripped them
          if (!project.concept2D?.referenceImage && assetsConcepts.length > 0) {
            const imageFiles = assetsConcepts.filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
            const cutoutSet = new Set(
              imageFiles
                .filter((f) => /_cutout\.[^.]+$/i.test(f))
                .map((f) => f.replace(/_cutout\.[^.]+$/i, ''))
            )
            // Prefer final cutout over its paired raw image in the versions strip
            const selectedFiles = imageFiles
              .filter((f) => {
                if (/_raw\.[^.]+$/i.test(f)) {
                  return !cutoutSet.has(f.replace(/_raw\.[^.]+$/i, ''))
                }
                return true
              })
              .slice(0, 8)

            const restoredImages: string[] = []
            const restoredFileMap: Record<string, string[]> = {}
            const toDataUrl = (buf: ArrayBuffer, name: string): string => {
              const ext = name.split('.').pop()?.toLowerCase()
              const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png'
              const bytes = new Uint8Array(buf)
              let binary = ''
              const chunkSize = 0x8000
              for (let i = 0; i < bytes.length; i += chunkSize) {
                binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
              }
              return `data:${mime};base64,${btoa(binary)}`
            }

            const conceptResults = await Promise.all(
              selectedFiles.map(async (cFile) => {
                const cRes = await api.readProjectAsset(folder, 'concepts', cFile).catch(() => null)
                return { cFile, cRes }
              })
            )
            if (get().activeProjectId !== project.id) return

            for (const { cFile, cRes } of conceptResults) {
              if (cRes?.success && cRes.data) {
                const dataUrl = toDataUrl(cRes.data, cFile)
                restoredImages.push(dataUrl)
                const linked: string[] = [cFile]
                if (/_cutout\.[^.]+$/i.test(cFile)) {
                  const rawBase = cFile.replace(/_cutout\.[^.]+$/i, '')
                  const rawMatch = imageFiles.find(
                    (f) => /_raw\.[^.]+$/i.test(f) && f.replace(/_raw\.[^.]+$/i, '') === rawBase
                  )
                  if (rawMatch) linked.push(rawMatch)
                }
                restoredFileMap[getConceptImageKey(dataUrl)] = linked
              }
            }

            if (
              restoredImages.length > 0 &&
              get().activeProjectId === project.id &&
              !get().referenceImage
            ) {
              set((s) => ({
                referenceImage: restoredImages[0],
                concept2DHistory: restoredImages,
                phase2Assets: {
                  ...s.phase2Assets,
                  conceptFileMap: {
                    ...restoredFileMap,
                    ...s.phase2Assets.conceptFileMap
                  }
                }
              }))
            }
          }

          if (!modelRel) return
          const filename = modelRel.split(/[/\\]/).pop()
          if (!filename) return
          let pbrDonorBuffer: ArrayBuffer | undefined
          if (/\.fbx$/i.test(filename)) {
            const donorName = findPbrDonorForModel(
              filename,
              assetsModels,
              project.phase2Assets?.modelParents ?? {}
            )
            if (donorName) {
              const donorRes = await api.readProjectAsset(folder, 'models', donorName).catch(() => null)
              if (donorRes?.success && donorRes.data) {
                pbrDonorBuffer = donorRes.data
              }
            }
          }
          const res = await api.readProjectAsset(folder, 'models', filename)
          if (res.success && res.data && get().activeProjectId === project.id) {
            await get().importGlbBufferToScene(res.data, filename, {
              replaceScene: true,
              sourceModelFile: `models/${filename}`,
              pbrDonorBuffer,
              recordHistory: false,
              expectedProjectId: project.id
            })
            if (get().activeProjectId === project.id) {
              set({ hasUnsavedChanges: false })
            }
          }
        } catch {
          // Non-fatal if file was moved externally
        }
      })()
    }
  },

  openProjectById: (id) => {
    const found = get().recentProjects.find((p) => p.id === id)
    if (!found) return false
    get().openProjectObject(found)
    return true
  },

  saveCurrentProject: () => {
    const state = get()
    if (!state.activeProjectId) return null
    const latestCode = [...state.chatMessages]
      .reverse()
      .find((m) => m.role === 'assistant' && m.aiResponse?.builderCode)
      ?.aiResponse?.builderCode

    // Strip bulky base64 PBR maps from project JSON when the source model is saved in models/
    const persistNodes = state.phase2Assets.activeModelFile
      ? stripHeavyNodeTextures(state.nodes)
      : state.nodes

    const rawThumbnail = captureProjectThumbnail(state.referenceImage)
    const fallbackThumb =
      rawThumbnail ??
      state.recentProjects.find((p) => p.id === state.activeProjectId)?.thumbnail ??
      null

    const proj: PromptRigProject = {
      version: 1,
      app: 'PromptRig3D',
      id: state.activeProjectId,
      name: state.activeProjectName || 'New 3D Project',
      projectFolder: state.activeProjectFolder ?? undefined,
      createdAt: state.activeProjectCreatedAt || Date.now(),
      updatedAt: Date.now(),
      thumbnail: fallbackThumb,
      activeStep: stageToStepNumber(state.pipelineStage),
      // Keep project.prig.json slim for disk-backed projects: real images live in concepts/
      concept2D: {
        referenceImage: state.activeProjectFolder ? null : state.referenceImage,
        historyImages: state.activeProjectFolder ? [] : state.concept2DHistory
      },
      scene: {
        nodes: persistNodes,
        rootIds: state.rootIds,
        meshDensity: state.settings.meshDensity || 'balanced',
        builderCode: latestCode
      },
      chatMessages: state.chatMessages,
      phase2Assets: {
        activeModelFile: state.phase2Assets.activeModelFile ?? null,
        glbRefs: state.phase2Assets.glbRefs ?? [],
        fbxRefs: state.phase2Assets.fbxRefs ?? [],
        modelParents: state.phase2Assets.modelParents ?? {},
        conceptFileMap: state.phase2Assets.conceptFileMap ?? {}
      }
    }

    const recentProjects = upsertRecentProject(proj)
    if (state.activeProjectFolder) {
      const api = window.promptrig3d
      void api?.saveProjectToFolder(state.activeProjectFolder, JSON.stringify(proj, null, 2))
    }

    // If the 2D reference image was too large for synchronous DOM compression, compress it in the background
    if (!rawThumbnail && state.referenceImage) {
      const targetId = proj.id
      void compressThumbnailDataUrl(state.referenceImage).then((compressed) => {
        if (!compressed) return
        const nextRecent = updateRecentProjectThumbnail(targetId, compressed)
        set({ recentProjects: nextRecent })
      })
    }
    set({
      recentProjects,
      hasUnsavedChanges: false
    })
    return proj
  },

  renameActiveProject: (name) => {
    const trimmed = name.trim()
    if (!trimmed) return
    const state = get()
    set({ activeProjectName: trimmed, hasUnsavedChanges: true })
    if (state.activeProjectId) {
      const recentProjects = renameRecentProject(state.activeProjectId, trimmed)
      set({ recentProjects })
    }
  },

  closeProjectToHub: () => {
    revokeProjectBlobUrls(get())
    set({
      activeProjectId: null,
      past: [],
      future: [],
      nodes: {},
      rootIds: [],
      selectedIds: [],
      importedGlbUrl: null,
      importedGlbName: null,
      phase2Assets: {}
    })
    pruneExternalGeometries(new Set())
    pruneRiggedScenes(new Set())
  },

  deleteProjectFromHub: async (id) => {
    const target = get().recentProjects.find((p) => p.id === id)
    if (target?.projectFolder) {
      const api = window.promptrig3d
      if (api?.deleteProjectFolder) {
        const res = await api.deleteProjectFolder(target.projectFolder).catch((err: unknown) => ({
          success: false,
          error: err instanceof Error ? err.message : String(err)
        }))
        if (!res.success) {
          get().showToast(res.error || 'Could not delete project folder on disk.', 'error')
          return
        }
      }
    }
    const recentProjects = deleteRecentProject(id)
    set({ recentProjects })
  },

  renameProjectInHub: (id, name) => {
    const trimmed = name.trim()
    if (!trimmed) return
    const target = get().recentProjects.find((p) => p.id === id)
    const recentProjects = renameRecentProject(id, trimmed)
    set({ recentProjects })
    if (target?.projectFolder) {
      const updated = recentProjects.find((p) => p.id === id)
      const api = window.promptrig3d
      if (updated && api?.saveProjectToFolder) {
        void api.saveProjectToFolder(target.projectFolder, JSON.stringify(updated, null, 2))
      }
    }
  },

  setDiscoveredModels: (provider, models) =>
    set((s) => ({
      discoveredModelsByProvider: { ...s.discoveredModelsByProvider, [provider]: models }
    })),

  setDiscovered2DModels: (discovered2DModels) => set({ discovered2DModels }),

  setModelSyncStatus: (patch) => set(patch)
}))

import * as THREE from 'three'
import { create } from 'zustand'
import {
  ActiveLocalGpuJob,
  AIParametersMap,
  AIProviderType,
  AISettings,
  ChatMessage,
  ChatSession,
  CSGOperation,
  EngineConnectionState,
  LocalComfyJobType,
  MaterialProps,
  Mesh3DTrack,
  ModelOption,
  PipelineStage,
  PrimitiveType,
  SceneNodeData,
  SettingsTabType,
  TransformMode
} from '../types/scene'
import {
  createDefaultMaterial,
  DEFAULT_CRATE_BUILDER_CODE,
  DEFAULT_CRATE_PARAMETERS,
  PRIMITIVE_LABELS
} from '../utils/defaultModel'
import { executeBuilderCode, generateNodeId } from '../utils/builderRunner'
import { parseGlbArrayBufferToSceneNodes } from '../utils/glbImporter'
import { performCSGOperation } from '../utils/csgUtils'
import { compressChatMessages } from '../utils/aiClient'
import { CONCEPT_2D_MODELS, Concept2DModelOption } from '../utils/imageConceptClient'
import { getRegisteredObject } from '../utils/sceneRegistry'
import {
  captureProjectThumbnail,
  deleteRecentProject,
  loadRecentProjects,
  parseProjectFileJson,
  PromptRigProject,
  renameRecentProject,
  stageToStepNumber,
  stepNumberToStage,
  upsertRecentProject
} from '../utils/projectManager'

interface SceneSnapshot {
  nodes: Record<string, SceneNodeData>
  rootIds: string[]
  selectedIds: string[]
}

const SETTINGS_STORAGE_KEY = 'promptrig3d_settings_v2'
const LEGACY_SETTINGS_KEY = 'forge3d_studio_settings_v1'
const CHAT_SESSIONS_STORAGE_KEY = 'promptrig3d_chat_sessions_v1'

function loadSavedChatSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(CHAT_SESSIONS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.slice(0, 5) : []
  } catch {
    return []
  }
}

function saveChatSessions(sessions: ChatSession[]): void {
  try {
    localStorage.setItem(CHAT_SESSIONS_STORAGE_KEY, JSON.stringify(sessions.slice(0, 5)))
  } catch {
    // Ignore storage errors
  }
}

const DEFAULT_SETTINGS: AISettings = {
  provider: 'local3d',
  language: 'en',
  stylePreset: 'stylized',
  meshDensity: 'balanced',
  comfyuiUrl: 'http://127.0.0.1:8188',
  effigyUrl: 'http://127.0.0.1:8000',
  preferredLocal3DEngine: 'auto',
  hi3dResolution: '1024',
  hi3dWeightDtype: 'fp8',
  mcpEnabled: true,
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
      effigyUrl: parsed.effigyUrl ?? DEFAULT_SETTINGS.effigyUrl,
      preferredLocal3DEngine:
        parsed.preferredLocal3DEngine ?? DEFAULT_SETTINGS.preferredLocal3DEngine,
      stylePreset: parsed.stylePreset ?? DEFAULT_SETTINGS.stylePreset,
      meshDensity: parsed.meshDensity ?? DEFAULT_SETTINGS.meshDensity,
      hi3dResolution: parsed.hi3dResolution ?? DEFAULT_SETTINGS.hi3dResolution,
      hi3dWeightDtype: parsed.hi3dWeightDtype ?? DEFAULT_SETTINGS.hi3dWeightDtype,
      mcpEnabled: parsed.mcpEnabled ?? DEFAULT_SETTINGS.mcpEnabled,
      mcpPort: parsed.mcpPort ?? DEFAULT_SETTINGS.mcpPort,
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
  return {
    nodes: structuredClone(state.nodes),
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

export interface EditorState {
  nodes: Record<string, SceneNodeData>
  rootIds: string[]
  selectedIds: string[]
  transformMode: TransformMode
  showGrid: boolean
  showHumanScale: boolean
  wireframe: boolean
  totalTriangles: number
  past: SceneSnapshot[]
  future: SceneSnapshot[]

  chatMessages: ChatMessage[]
  chatSessions: ChatSession[]
  activeSessionId: string
  isAiLoading: boolean
  settings: AISettings
  settingsModalOpen: boolean
  settingsModalTab: SettingsTabType
  exportModalOpen: boolean
  exportDefaultFormat: 'glb' | 'fbx' | 'obj'
  mcpStatus: { running: boolean; port: number; host: string; error?: string }
  pipelineStage: PipelineStage
  mesh3DTrack: Mesh3DTrack
  referenceImage: string | null
  concept2DHistory: string[]
  localEngineHealth: { comfyui: EngineConnectionState; effigy: EngineConnectionState }
  importedGlbUrl: string | null
  importedGlbName: string | null
  phase2Assets: {
    activeModelFile?: string | null
    glbRefs?: string[]
    fbxRefs?: string[]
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
    opts?: { replaceScene?: boolean; kind?: 'mesh' | 'rigged'; sourceModelFile?: string }
  ) => Promise<{ success: boolean; error?: string }>
  setPhase2Asset: (patch: {
    activeModelFile?: string | null
    glbRefs?: string[]
    fbxRefs?: string[]
    meshGlbUrl?: string
    riggedGlbUrl?: string
    animatedFbxUrl?: string
  }) => void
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
  setAiLoading: (loading: boolean) => void
  clearChat: () => void
  startNewChat: () => void
  loadChatSession: (sessionId: string) => void
  compressChat: () => void
  updateSettings: (patch: Partial<AISettings>) => void
  setSettingsModalOpen: (open: boolean) => void
  openSettingsForProvider: (provider: SettingsTabType) => void
  setExportModalOpen: (open: boolean, format?: 'glb' | 'fbx' | 'obj') => void
  setMcpStatus: (status: { running: boolean; port: number; host: string; error?: string }) => void
  setPipelineStage: (stage: PipelineStage) => void
  setMesh3DTrack: (track: Mesh3DTrack) => void
  setReferenceImage: (img: string | null) => void
  pushConcept2DImage: (imgUrl: string) => void
  setLocalEngineHealth: (patch: Partial<{ comfyui: EngineConnectionState; effigy: EngineConnectionState }>) => void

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
  deleteProjectFromHub: (id: string) => void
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
  totalTriangles: 0,
  past: [],
  future: [],

  chatMessages: [
    {
      id: 'welcome_msg',
      role: 'assistant',
      content:
        'Welcome to **PromptRig3D**! I have loaded a parametric **SciFi_Crate** so you can test gizmos (`W`/`E`/`R`), the Outliner, materials, and `.glb` export right away. Feel free to ask me to modify the model or create something new!',
      timestamp: Date.now()
    }
  ],
  chatSessions: loadSavedChatSessions(),
  activeSessionId: generateNodeId('session'),
  isAiLoading: false,
  settings: loadSavedSettings(),
  settingsModalOpen: false,
  settingsModalTab: 'local3d',
  exportModalOpen: false,
  exportDefaultFormat: 'glb',
  mcpStatus: { running: false, port: 3845, host: '127.0.0.1' },
  pipelineStage: 'concept_2d',
  mesh3DTrack: 'local_img23d',
  referenceImage: null,
  concept2DHistory: [],
  localEngineHealth: { comfyui: 'unknown', effigy: 'unknown' },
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
  toggleWireframe: () => set((s) => ({ wireframe: !s.wireframe })),
  setTotalTriangles: (count) => set({ totalTriangles: count }),

  pushHistory: () => {
    set((state) => ({
      past: [...state.past.slice(-49), cloneSnapshot(state)],
      future: [],
      hasUnsavedChanges: true
    }))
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
    get().pushHistory()
    set({
      nodes: {},
      rootIds: [],
      selectedIds: []
    })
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
    set((s) => ({
      nodes: {
        ...s.nodes,
        [id]: {
          ...s.nodes[id],
          material: {
            ...s.nodes[id].material!,
            ...patch
          }
        }
      }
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

    set({
      nodes: nextNodes,
      rootIds: state.rootIds.filter((rid) => !toDelete.has(rid)),
      selectedIds: []
    })
  },

  duplicateSelected: () => {
    const state = get()
    if (state.selectedIds.length === 0) return
    state.pushHistory()

    const nextNodes = { ...state.nodes }
    const nextRootIds = [...state.rootIds]
    const newSelected: string[] = []

    for (const srcId of state.selectedIds) {
      const src = state.nodes[srcId]
      if (!src) continue

      const idMap = new Map<string, string>()
      const newRootId = generateNodeId(src.kind)
      idMap.set(srcId, newRootId)

      const clonedRoot: SceneNodeData = {
        ...structuredClone(src),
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
          ...structuredClone(desc),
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
    const toRemove = new Set([nodeA.id, nodeB.id])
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
    return { success: true }
  },

  scaleObjectToHeightCm: (id, targetHeightCm) => {
    const state = get()
    const node = state.nodes[id]
    if (!node || targetHeightCm <= 0) return

    const obj = getRegisteredObject(id)
    if (!obj) return

    obj.updateWorldMatrix(true, true)
    const box = new THREE.Box3().setFromObject(obj)
    if (box.isEmpty()) return

    const currentHeightM = box.max.y - box.min.y
    if (currentHeightM <= 0.0001) return

    const targetHeightM = targetHeightCm / 100
    const factor = targetHeightM / currentHeightM

    state.pushHistory()
    const newScale: [number, number, number] = [
      Number((node.scale[0] * factor).toFixed(4)),
      Number((node.scale[1] * factor).toFixed(4)),
      Number((node.scale[2] * factor).toFixed(4))
    ]

    let newPosY = node.position[1]
    if (node.parentId === null) {
      // Keep bottom grounded at y = 0 after scaling around node.position
      const distToBottom = node.position[1] - box.min.y
      newPosY = Number((distToBottom * factor).toFixed(4))
    }

    set((s) => ({
      nodes: {
        ...s.nodes,
        [id]: {
          ...s.nodes[id],
          scale: newScale,
          position: [node.position[0], newPosY, node.position[2]]
        }
      }
    }))
  },

  importExternalModel: (rootNode, childNodes) => {
    const state = get()
    state.pushHistory()
    const nextNodes = { ...state.nodes, [rootNode.id]: rootNode }
    for (const child of childNodes) {
      nextNodes[child.id] = child
    }
    set({
      nodes: nextNodes,
      rootIds: [...state.rootIds, rootNode.id],
      selectedIds: [rootNode.id],
      hasUnsavedChanges: true
    })
  },

  setPhase2Asset: (patch) =>
    set((state) => ({
      phase2Assets: { ...state.phase2Assets, ...patch },
      hasUnsavedChanges: true
    })),

  setActiveLocalGpuJob: (job) => set({ activeLocalGpuJob: job }),
  clearActiveLocalGpuJob: () => set({ activeLocalGpuJob: null }),
  setLastLocalComfyJobType: (type) => set({ lastLocalComfyJobType: type }),

  importGlbBufferToScene: async (arrayBuffer, name = 'ComfyUI_Model', opts) => {
    try {
      const { rootNode, childNodes } = await parseGlbArrayBufferToSceneNodes(arrayBuffer, name)
      const blob = new Blob([arrayBuffer], { type: 'model/gltf-binary' })
      const blobUrl = URL.createObjectURL(blob)

      const state = get()
      state.pushHistory()
      const baseNodes = opts?.replaceScene ? {} : { ...state.nodes }
      const nextNodes = { ...baseNodes, [rootNode.id]: rootNode }
      for (const child of childNodes) {
        nextNodes[child.id] = child
      }
      const nextRootIds = opts?.replaceScene ? [rootNode.id] : [...state.rootIds, rootNode.id]

      const sourceModelFile = opts?.sourceModelFile
      const prevRefs = state.phase2Assets.glbRefs ?? []
      const nextRefs = sourceModelFile
        ? [sourceModelFile, ...prevRefs.filter((r) => r !== sourceModelFile)].slice(0, 20)
        : prevRefs

      set({
        nodes: nextNodes,
        rootIds: nextRootIds,
        selectedIds: [rootNode.id],
        importedGlbUrl: blobUrl,
        importedGlbName: name.endsWith('.glb') ? name : `${name}.glb`,
        phase2Assets: {
          ...state.phase2Assets,
          ...(sourceModelFile ? { activeModelFile: sourceModelFile, glbRefs: nextRefs } : {}),
          ...(opts?.kind === 'rigged' ? { riggedGlbUrl: blobUrl } : { meshGlbUrl: blobUrl })
        },
        hasUnsavedChanges: true
      })
      return { success: true }
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err)
      }
    }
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

    const project: PromptRigProject = {
      version: 1,
      app: 'PromptRig3D',
      id: state.activeProjectId || generateNodeId('proj'),
      name: state.activeProjectName || 'New 3D Project',
      createdAt: state.activeProjectCreatedAt || Date.now(),
      updatedAt: Date.now(),
      thumbnail: captureProjectThumbnail(state.referenceImage),
      activeStep: stageToStepNumber(state.pipelineStage),
      concept2D: {
        referenceImage: state.referenceImage,
        historyImages: state.concept2DHistory
      },
      scene: {
        nodes: state.nodes,
        rootIds: state.rootIds,
        meshDensity: state.settings.meshDensity || 'balanced',
        builderCode: latestCode
      },
      chatMessages: state.chatMessages,
      phase2Assets: {}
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

  setAiLoading: (loading) => set({ isAiLoading: loading }),

  clearChat: () => set({ chatMessages: [] }),

  startNewChat: () => {
    const state = get()
    const hasUserMessages = state.chatMessages.some((m) => m.role === 'user')
    let nextSessions = [...state.chatSessions]

    if (hasUserMessages) {
      const firstUser = state.chatMessages.find((m) => m.role === 'user')
      const title = firstUser
        ? firstUser.content.replace(/\s+/g, ' ').slice(0, 38)
        : 'Chat session'
      const existingIdx = nextSessions.findIndex((s) => s.id === state.activeSessionId)
      const sessionObj: ChatSession = {
        id: state.activeSessionId,
        title,
        updatedAt: Date.now(),
        messages: state.chatMessages
      }
      if (existingIdx >= 0) {
        nextSessions[existingIdx] = sessionObj
      } else {
        nextSessions = [sessionObj, ...nextSessions]
      }
      nextSessions = nextSessions.slice(0, 5)
      saveChatSessions(nextSessions)
    }

    set({
      chatSessions: nextSessions,
      activeSessionId: generateNodeId('session'),
      chatMessages: [
        {
          id: generateNodeId('msg'),
          role: 'assistant',
          content:
            'New chat session started. The model in the 3D viewport is preserved – describe what you want to change or create!',
          timestamp: Date.now()
        }
      ]
    })
  },

  loadChatSession: (sessionId) => {
    const state = get()
    const target = state.chatSessions.find((s) => s.id === sessionId)
    if (!target) return

    // Save current session first if it has user messages
    let nextSessions = [...state.chatSessions]
    if (state.chatMessages.some((m) => m.role === 'user')) {
      const firstUser = state.chatMessages.find((m) => m.role === 'user')
      const title = firstUser
        ? firstUser.content.replace(/\s+/g, ' ').slice(0, 38)
        : 'Chat session'
      const currentObj: ChatSession = {
        id: state.activeSessionId,
        title,
        updatedAt: Date.now(),
        messages: state.chatMessages
      }
      const existingIdx = nextSessions.findIndex((s) => s.id === state.activeSessionId)
      if (existingIdx >= 0) {
        nextSessions[existingIdx] = currentObj
      } else {
        nextSessions = [currentObj, ...nextSessions]
      }
      nextSessions = nextSessions.slice(0, 5)
      saveChatSessions(nextSessions)
    }

    set({
      chatSessions: nextSessions,
      activeSessionId: target.id,
      chatMessages: target.messages
    })
  },

  compressChat: () => {
    set((s) => ({
      chatMessages: compressChatMessages(s.chatMessages)
    }))
  },

  updateSettings: (patch) => {
    set((s) => {
      const next = { ...s.settings, ...patch }
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Ignore storage errors
      }
      return { settings: next }
    })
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
  setPipelineStage: (pipelineStage) => set({ pipelineStage, hasUnsavedChanges: true }),
  setMesh3DTrack: (mesh3DTrack) => set({ mesh3DTrack }),
  setReferenceImage: (referenceImage) => set({ referenceImage, hasUnsavedChanges: true }),
  pushConcept2DImage: (imgUrl) =>
    set((s) => ({
      referenceImage: imgUrl,
      hasUnsavedChanges: true,
      concept2DHistory: [imgUrl, ...s.concept2DHistory.filter((i) => i !== imgUrl)].slice(0, 8)
    })),
  setLocalEngineHealth: (patch) =>
    set((s) => ({ localEngineHealth: { ...s.localEngineHealth, ...patch } })),

  createNewProject: ({ name, projectFolder, startStage, initialImage }) => {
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
        : `Project **${cleanName}** created! Generate a 3D mesh from a 2D concept image or refine with Hi3D v1.0.`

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
      mesh3DTrack: 'local_img23d',
      nodes: starterScene.nodes,
      rootIds: starterScene.rootIds,
      selectedIds: starterScene.selectedIds,
      past: [],
      future: [],
      importedGlbUrl: null,
      importedGlbName: null,
      phase2Assets: {},
      referenceImage: initialImage ?? null,
      concept2DHistory: initialImage ? [initialImage] : [],
      chatMessages: [welcomeMsg]
    })
  },

  openProjectObject: (project) => {
    const recentProjects = upsertRecentProject(project)
    const state = get()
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
      mesh3DTrack: 'local_img23d',
      nodes: project.scene.nodes,
      rootIds: project.scene.rootIds,
      selectedIds: project.scene.rootIds.length > 0 ? [project.scene.rootIds[0]] : [],
      past: [],
      future: [],
      importedGlbUrl: null,
      importedGlbName: savedActiveModel ? savedActiveModel.split('/').pop() ?? null : null,
      phase2Assets: {
        activeModelFile: savedActiveModel,
        glbRefs: project.phase2Assets?.glbRefs ?? [],
        fbxRefs: project.phase2Assets?.fbxRefs ?? []
      },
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

    // Rehydrate saved 3D .glb from the project folder's models/ directory automatically!
    const folder = project.projectFolder
    const api = window.promptrig3d
    if (folder && api?.readProjectAsset) {
      void (async () => {
        try {
          let modelRel = savedActiveModel
          if (!modelRel && api.listProjectAssets) {
            const assets = await api.listProjectAssets(folder)
            const latestGlb = assets.models.find((f) => /\.glb$/i.test(f))
            if (latestGlb) modelRel = `models/${latestGlb}`
          }
          if (!modelRel) return
          const filename = modelRel.split(/[/\\]/).pop()
          if (!filename) return
          const res = await api.readProjectAsset(folder, 'models', filename)
          if (res.success && res.data && get().activeProjectId === project.id) {
            await get().importGlbBufferToScene(res.data, filename, {
              replaceScene: true,
              sourceModelFile: `models/${filename}`
            })
            set({ hasUnsavedChanges: false })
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

    // Strip bulky base64 PBR maps from project JSON when the source .glb is saved in models/
    const persistNodes: Record<string, SceneNodeData> = {}
    for (const [id, n] of Object.entries(state.nodes)) {
      if (n.externalGeometryId && n.material && state.phase2Assets.activeModelFile) {
        const {
          mapDataUrl: _m,
          roughnessMapDataUrl: _r,
          metalnessMapDataUrl: _mt,
          normalMapDataUrl: _n,
          aoMapDataUrl: _ao,
          ...restMat
        } = n.material
        persistNodes[id] = { ...n, material: restMat }
      } else {
        persistNodes[id] = n
      }
    }

    const proj: PromptRigProject = {
      version: 1,
      app: 'PromptRig3D',
      id: state.activeProjectId,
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
        fbxRefs: state.phase2Assets.fbxRefs ?? []
      }
    }

    const recentProjects = upsertRecentProject(proj)
    if (state.activeProjectFolder) {
      const api = window.promptrig3d
      void api?.saveProjectToFolder(state.activeProjectFolder, JSON.stringify(proj, null, 2))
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

  closeProjectToHub: () => set({ activeProjectId: null }),

  deleteProjectFromHub: (id) => {
    const target = get().recentProjects.find((p) => p.id === id)
    if (target?.projectFolder) {
      const api = window.promptrig3d
      void api?.deleteProjectFolder(target.projectFolder)
    }
    const recentProjects = deleteRecentProject(id)
    set({ recentProjects })
  },

  renameProjectInHub: (id, name) => {
    const recentProjects = renameRecentProject(id, name)
    set({ recentProjects })
  },

  setDiscoveredModels: (provider, models) =>
    set((s) => ({
      discoveredModelsByProvider: { ...s.discoveredModelsByProvider, [provider]: models }
    })),

  setDiscovered2DModels: (discovered2DModels) => set({ discovered2DModels }),

  setModelSyncStatus: (patch) => set(patch)
}))

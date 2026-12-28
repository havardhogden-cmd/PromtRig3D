export type TransformMode = 'translate' | 'rotate' | 'scale'

export type ViewportShadingMode = 'pbr' | 'clay' | 'albedo' | 'normal' | 'wireframe'

export type CameraPresetCommand = 'focus' | 'front' | 'back' | 'side' | 'top' | 'reset'

export type OrbitNavigationMode = 'standard' | 'blender'

export type GameAssetGoal = 'character' | 'hero_character' | 'weapon_prop' | 'creature'

export type PrimitiveType = 'box' | 'cylinder' | 'sphere' | 'cone' | 'torus'

export type CSGOperation = 'union' | 'subtract' | 'intersect'

export type AIProviderType = 'local3d'

export type SettingsTabType = 'local3d'

export type PipelineStage = 'concept_2d' | 'mesh_3d' | 'texture_topo' | 'rigging' | 'animation'

export type EngineConnectionState = 'unknown' | 'online' | 'offline'

export type Hi3DResolution = '512' | '1024'

export type AppLanguage = 'en' | 'no'

export type AIStylePreset = 'stylized' | 'scifi' | 'lowpoly' | 'organic'

export type MeshDensityPreset = 'low' | 'balanced' | 'high_flow'

export interface ModelOption {
  id: string
  label: string
  supportsVision: boolean
  recommendedFor3D: boolean
  contextLength: number
}

export interface AIParameterDef {
  value: number
  min: number
  max: number
  step: number
  label: string
}

export type AIParametersMap = Record<string, AIParameterDef>

export interface MaterialProps {
  color: string
  roughness: number
  metalness: number
  emissive: string
  emissiveIntensity: number
  flatShading: boolean
  mapDataUrl?: string
  roughnessMapDataUrl?: string
  metalnessMapDataUrl?: string
  normalMapDataUrl?: string
  aoMapDataUrl?: string
  /** glTF/GLB UV textures require flipY = false; procedural textures use true (default). */
  flipY?: boolean
}

export interface Vector3Tuple {
  x: number
  y: number
  z: number
}

export type SceneNodeKind = 'group' | 'mesh' | 'primitive' | 'csg'

export interface SceneNodeData {
  id: string
  name: string
  kind: SceneNodeKind
  parentId: string | null
  visible: boolean
  locked: boolean
  position: [number, number, number]
  rotation: [number, number, number]
  scale: [number, number, number]
  material?: MaterialProps
  primitiveType?: PrimitiveType
  /** For AI-generated procedural groups or meshes */
  builderCode?: string
  parameters?: AIParametersMap
  /** For CSG baked or custom mesh geometry serialized as JSON */
  serializedGeometry?: Record<string, unknown>
  /** In-memory BufferGeometry cache ID for large imported GLB meshes */
  externalGeometryId?: string
  /** In-memory live rigged THREE.Group (SkinnedMesh + Skeleton + AnimationClips) */
  riggedSceneId?: string
  boneCount?: number
  animationClips?: Array<{ name: string; duration: number }>
}

export interface AIBlueprint {
  silhouette?: string
  secondaryParts?: string
  details?: string
}

export interface AIModelResponse {
  blueprint?: string | AIBlueprint
  message: string
  action: 'create' | 'modify_selected' | 'replace_selected' | 'add_parts'
  parameters?: AIParametersMap
  builderCode?: string
  transformUpdate?: {
    position?: [number, number, number]
    rotation?: [number, number, number]
    scale?: [number, number, number]
  }
  materialUpdate?: Partial<MaterialProps>
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  timestamp: number
  errorDetails?: string
  failedPrompt?: string
  aiResponse?: AIModelResponse
}

export interface AppToast {
  id: number
  type: 'info' | 'success' | 'error'
  message: string
}

export interface AISettings {
  provider: AIProviderType
  language: AppLanguage
  stylePreset: AIStylePreset
  meshDensity: MeshDensityPreset
  comfyuiUrl: string
  hi3dResolution: Hi3DResolution
  orbitNavigation?: OrbitNavigationMode
  mcpEnabled: boolean
  mcpPort: number
}

export interface SceneSummaryNode {
  id: string
  name: string
  kind: SceneNodeKind
  parentId: string | null
  position: [number, number, number]
  rotation: [number, number, number]
  scale: [number, number, number]
  dimensions?: [number, number, number]
}

export interface SceneSummary {
  objects: SceneSummaryNode[]
  selectedObject: SceneSummaryNode | null
  selectedIds: string[]
  totalTriangles: number
}

export interface ExportOptions {
  pivotBottomCenter: boolean
  selectedOnly: boolean
  format: 'glb' | 'fbx' | 'obj'
}

export interface SystemResourcesInfo {
  ramTotalGb: number
  ramUsedGb: number
  ramFreeGb: number
  gpu: {
    name: string
    vramTotalGb: number
    vramUsedGb: number
  } | null
  diskFreeGb: number | null
}

export type Local3DPackId =
  | 'comfyui-core'
  | 'img2d-zimage'
  | 'img2d-birefnet'
  | 'mesh-trellis2'
  | 'mesh-pixal3d'
  | 'refiner-direct3dv3'
  | 'rig-mia'
  | 'anim-hymotion'

export type Local3DPackRequirement = 'required' | 'recommended' | 'optional' | 'coming_soon'

export interface Local3DPackDefinition {
  id: Local3DPackId
  title: string
  description: string
  technicalName: string
  estimatedSizeGb: number
  vramRequiredGb: number
  requiresCore: boolean
  requirement: Local3DPackRequirement
  installable: boolean
  stepLabel: string
  ownedPaths: string[]
  category: 'core' | 'img2d' | 'mesh' | 'refiner' | 'rig' | 'anim'
}

export interface InstalledLocal3DPack {
  id: Local3DPackId
  installedAt: number
  sizeBytes: number
  ownedPaths: string[]
}

export interface Local3DStorageInfo {
  path: string
  usedGb: number
  diskFreeGb: number | null
  isCustom: boolean
  isPortableDir?: boolean
  packSizesGb: Partial<Record<Local3DPackId, number>>
}

export interface Local3DEngineStatus {
  installed: boolean
  coreMissingFiles?: boolean
  running: boolean
  managedRunning: boolean
  externalRunning: boolean
  url: string
  installedPacks: InstalledLocal3DPack[]
  error?: string
}

export interface Local3DInstallProgress {
  packId: Local3DPackId
  percent: number
  statusText: string
  downloadedMb: number
  totalMb: number
  done?: boolean
  error?: string
}

export type LocalComfyJobType = 'comfy-2d' | 'comfy-3d' | 'comfy-refine' | 'comfy-rig' | 'comfy-anim'
export type LocalGpuJobSource = LocalComfyJobType

export interface ActiveLocalGpuJob {
  source: LocalGpuJobSource
  label: string
  startedAt: number
}

export type GpuProcessCategory = 'comfyui' | 'self' | 'system' | 'user_app'

export interface GpuProcessVramEntry {
  name: string
  processName: string
  pids: number[]
  vramMb: number
  category: GpuProcessCategory
  windowTitle?: string
}

export interface GpuVramReport {
  available: boolean
  gpuName: string | null
  vramTotalMb: number
  vramUsedMb: number
  vramFreeMb: number
  externalAppsUsedMb: number
  comfyUsedMb: number
  selfUsedMb: number
  processes: GpuProcessVramEntry[]
}

export interface PromptRig3DAPI {
  openExternal: (url: string) => Promise<void>
  saveProject: (jsonContent: string, defaultName?: string) => Promise<{ canceled: boolean; filePath?: string }>
  openProject: () => Promise<{
    canceled: boolean
    content?: string
    base64Data?: string
    filePath?: string
  }>
  chooseProjectFolder: (projectName?: string) => Promise<{ canceled: boolean; folderPath?: string }>
  getDefaultProjectsFolder: () => Promise<{ path: string; isCustom: boolean }>
  chooseDefaultProjectsFolder: () => Promise<{ canceled: boolean; path?: string; isCustom?: boolean }>
  saveProjectToFolder: (
    folderPath: string,
    jsonContent: string
  ) => Promise<{ success: boolean; filePath?: string; error?: string }>
  deleteProjectFolder: (folderPath: string) => Promise<{ success: boolean; error?: string }>
  openProjectFolder: (folderPath: string) => Promise<{ success: boolean; error?: string }>
  saveProjectAsset: (
    folderPath: string,
    subfolder: 'concepts' | 'models' | 'exports',
    filename: string,
    data: ArrayBuffer
  ) => Promise<{ success: boolean; filePath?: string; error?: string }>
  readProjectAsset: (
    folderPath: string,
    subfolder: 'concepts' | 'models' | 'exports',
    filename: string
  ) => Promise<{ success: boolean; data?: ArrayBuffer; error?: string }>
  deleteProjectAsset: (
    folderPath: string,
    subfolder: 'concepts' | 'models' | 'exports',
    filename: string
  ) => Promise<{ success: boolean; error?: string }>
  listProjectAssets: (
    folderPath: string
  ) => Promise<{ concepts: string[]; models: string[]; exports: string[] }>
  exportBinaryFile: (
    data: ArrayBuffer,
    defaultName: string,
    extension: 'glb' | 'fbx' | 'obj',
    defaultDir?: string
  ) => Promise<{ canceled: boolean; filePath?: string; error?: string }>
  getMcpStatus: () => Promise<{ running: boolean; port: number; host: string; error?: string }>
  setMcpConfig: (enabled: boolean, port: number) => Promise<{ running: boolean; port: number; host: string; error?: string }>
  onMcpGetSceneState: (callback: (requestId: string) => void) => () => void
  sendMcpSceneStateResponse: (requestId: string, state: SceneSummary) => void
  onMcpExecuteBuilder: (
    callback: (requestId: string, payload: { builderCode: string; parameters?: AIParametersMap; action: 'create' | 'modify_selected' | 'add_parts'; name?: string }) => void
  ) => () => void
  sendMcpExecuteBuilderResponse: (requestId: string, result: { success: boolean; error?: string; summary?: SceneSummary }) => void
  onMcpTransformObject: (
    callback: (
      requestId: string,
      payload: { target: string; position?: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] }
    ) => void
  ) => () => void
  sendMcpTransformObjectResponse: (requestId: string, result: { success: boolean; error?: string; summary?: SceneSummary }) => void
  onMcpExportModel: (
    callback: (
      requestId: string,
      payload: { outputPath: string; pivotBottomCenter?: boolean; selectedOnly?: boolean }
    ) => void
  ) => () => void
  sendMcpExportModelResponse: (requestId: string, result: { success: boolean; base64Data?: string; error?: string }) => void
  getSystemResources: () => Promise<SystemResourcesInfo>
  getGpuVramReport: () => Promise<GpuVramReport>
  getLocal3DPacks: () => Promise<Local3DPackDefinition[]>
  getLocal3DStorageInfo: () => Promise<Local3DStorageInfo>
  openLocal3DFolder: () => Promise<{ success: boolean; error?: string }>
  chooseLocal3DFolder: () => Promise<{
    canceled: boolean
    path?: string
    usedGb?: number
    isCustom?: boolean
    isPortableDir?: boolean
  }>
  getLocal3DEngineStatus: (comfyuiUrl?: string) => Promise<Local3DEngineStatus>
  getLocal3DEngineLogs: () => Promise<{ logs: string[]; lastExitError: string | null }>
  startLocal3DEngine: (opts?: {
    comfyuiUrl?: string
  }) => Promise<{ success: boolean; running: boolean; external?: boolean; error?: string }>
  stopLocal3DEngine: () => Promise<{ success: boolean; stopped: boolean; error?: string }>
  installLocal3DPack: (packId: Local3DPackId) => Promise<{ success: boolean; error?: string }>
  cancelLocal3DInstall: (packId: Local3DPackId) => Promise<{ canceled: boolean }>
  uninstallLocal3DPack: (
    packId: Local3DPackId
  ) => Promise<{ success: boolean; freedGb: number; error?: string }>
  uninstallAllLocal3D: () => Promise<{ success: boolean; freedGb: number; error?: string }>
  uninstallApp?: () => Promise<{ success: boolean; error?: string }>
  onUpdateStatus?: (
    callback: (payload: {
      state: 'checking' | 'available' | 'downloading' | 'downloaded' | 'none' | 'error'
      version?: string
      percent?: number
      message?: string
    }) => void
  ) => () => void
  onLocal3DProgress: (callback: (progress: Local3DInstallProgress) => void) => () => void
}

declare global {
  interface Window {
    promptrig3d?: PromptRig3DAPI
  }
}

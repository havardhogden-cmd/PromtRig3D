import { ChatMessage, MeshDensityPreset, PipelineStage, SceneNodeData } from '../types/scene'

export interface PromptRigProject {
  version: 1
  app: 'PromptRig3D'
  id: string
  name: string
  projectFolder?: string
  createdAt: number
  updatedAt: number
  thumbnail?: string | null
  activeStep: 1 | 2 | 3 | 4 | 5
  concept2D: {
    referenceImage: string | null
    historyImages: string[]
  }
  scene: {
    nodes: Record<string, SceneNodeData>
    rootIds: string[]
    meshDensity: MeshDensityPreset
    builderCode?: string
  }
  chatMessages: ChatMessage[]
  phase2Assets: {
    activeModelFile?: string | null
    glbRefs?: string[]
    fbxRefs?: string[]
    modelParents?: Record<string, string>
    conceptFileMap?: Record<string, string[]>
    conceptRefs?: string[]
    riggedModelUrl?: string | null
    animationClips?: string[]
  }
}

export function getConceptImageKey(dataUrl: string): string {
  return `${dataUrl.length}:${dataUrl.slice(0, 64)}:${dataUrl.slice(-64)}`
}

// Bumped to v2 to clear legacy browser-only projects without disk folders
const RECENT_PROJECTS_KEY = 'promptrig3d_recent_projects_v2'
try {
  localStorage.removeItem('promptrig3d_recent_projects_v1')
} catch {
  // Ignore storage errors
}
const MAX_RECENT_PROJECTS = 12

export function stageToStepNumber(stage: PipelineStage): 1 | 2 | 3 | 4 | 5 {
  switch (stage) {
    case 'concept_2d':
      return 1
    case 'mesh_3d':
      return 2
    case 'texture_topo':
      return 3
    case 'rigging':
      return 4
    case 'animation':
      return 5
  }
}

export function stepNumberToStage(step: number): PipelineStage {
  switch (step) {
    case 1:
      return 'concept_2d'
    case 3:
      return 'texture_topo'
    case 4:
      return 'rigging'
    case 5:
      return 'animation'
    case 2:
    default:
      return 'mesh_3d'
  }
}

export function getStepBadgeLabel(step: number, lang: 'en' | 'no' = 'en'): string {
  const no = lang === 'no'
  switch (step) {
    case 1:
      return no ? 'Steg 1: 2D' : 'Step 1: 2D'
    case 2:
      return no ? 'Steg 2: 3D' : 'Step 2: 3D'
    case 3:
      return no ? 'Steg 3: Topologi' : 'Step 3: Topology'
    case 4:
      return no ? 'Steg 4: Rigging' : 'Step 4: Rigging'
    case 5:
      return no ? 'Steg 5: Animasjon' : 'Step 5: Animation'
    default:
      return no ? 'Steg 2: 3D' : 'Step 2: 3D'
  }
}

const thumbnailCache = new Map<string, string>()

function drawSourceToThumbnail(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxDim = 256
): string | null {
  if (srcW <= 0 || srcH <= 0) return null
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH))
  const outW = Math.max(1, Math.round(srcW * scale))
  const outH = Math.max(1, Math.round(srcH * scale))
  const off = document.createElement('canvas')
  off.width = outW
  off.height = outH
  const ctx = off.getContext('2d')
  if (!ctx) return null
  // Fill dark slate backdrop so transparent PNG cutouts look clean in JPEG thumbnails
  ctx.fillStyle = '#0f172a'
  ctx.fillRect(0, 0, outW, outH)
  ctx.drawImage(source, 0, 0, outW, outH)
  return off.toDataURL('image/jpeg', 0.65)
}

export async function compressThumbnailDataUrl(
  dataUrl: string,
  maxDim = 256
): Promise<string | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null
  const key = getConceptImageKey(dataUrl)
  const cached = thumbnailCache.get(key)
  if (cached) return cached
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      try {
        const compressed = drawSourceToThumbnail(img, img.naturalWidth, img.naturalHeight, maxDim)
        if (compressed) {
          thumbnailCache.set(key, compressed)
          if (thumbnailCache.size > 32) {
            const firstKey = thumbnailCache.keys().next().value
            if (firstKey) thumbnailCache.delete(firstKey)
          }
        }
        resolve(compressed)
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = dataUrl
  })
}

export function captureProjectThumbnail(referenceImage: string | null): string | null {
  if (referenceImage) {
    if (referenceImage.length <= 45_000) return referenceImage
    const key = getConceptImageKey(referenceImage)
    const cached = thumbnailCache.get(key)
    if (cached) return cached
    try {
      const imgs = document.querySelectorAll('img')
      for (const img of imgs) {
        if (img.src === referenceImage && img.complete && img.naturalWidth > 0) {
          const compressed = drawSourceToThumbnail(img, img.naturalWidth, img.naturalHeight, 256)
          if (compressed) {
            thumbnailCache.set(key, compressed)
            return compressed
          }
        }
      }
    } catch {
      // Ignore DOM/canvas errors
    }
    return null
  }
  try {
    const canvas = document.querySelector('canvas')
    if (canvas && canvas.width > 0 && canvas.height > 0) {
      return drawSourceToThumbnail(canvas, canvas.width, canvas.height, 256)
    }
  } catch {
    // Ignore canvas taint/errors
  }
  return null
}

export function updateRecentProjectThumbnail(id: string, thumbnail: string): PromptRigProject[] {
  const next = loadRecentProjects().map((p) => (p.id === id ? { ...p, thumbnail } : p))
  saveRecentProjectsList(next)
  return next
}

export function loadRecentProjects(): PromptRigProject[] {
  try {
    const raw = localStorage.getItem(RECENT_PROJECTS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .slice(0, MAX_RECENT_PROJECTS)
  } catch {
    return []
  }
}

export function stripHeavyNodeTextures(nodes: Record<string, SceneNodeData>): Record<string, SceneNodeData> {
  const out: Record<string, SceneNodeData> = {}
  for (const [id, node] of Object.entries(nodes)) {
    if ((node.externalGeometryId || node.riggedSceneId) && node.material) {
      const {
        mapDataUrl: _m,
        roughnessMapDataUrl: _r,
        metalnessMapDataUrl: _mt,
        normalMapDataUrl: _n,
        aoMapDataUrl: _ao,
        ...restMat
      } = node.material
      out[id] = { ...node, material: restMat }
    } else {
      out[id] = node
    }
  }
  return out
}

function saveRecentProjectsList(list: PromptRigProject[]): void {
  const sanitized = list.slice(0, MAX_RECENT_PROJECTS).map((p) => {
    const hasDiskFolder = Boolean(p.projectFolder && p.projectFolder.trim().length > 0)
    return {
      ...p,
      ...(hasDiskFolder
        ? {
            concept2D: {
              referenceImage: null,
              historyImages: []
            }
          }
        : {}),
      scene: {
        ...p.scene,
        nodes: stripHeavyNodeTextures(p.scene.nodes)
      }
    }
  })

  const tryWrite = (payload: PromptRigProject[]): boolean => {
    try {
      localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(payload))
      return true
    } catch {
      return false
    }
  }

  if (tryWrite(sanitized)) return

  // Fallback 1: strip history images on all projects
  const noHistory = sanitized.map((p) => ({
    ...p,
    concept2D: {
      referenceImage: p.concept2D?.referenceImage ?? null,
      historyImages: []
    }
  }))
  if (tryWrite(noHistory)) return

  // Fallback 2: strip inline reference images and keep only lightweight thumbnails
  const minimal = noHistory.map((p) => ({
    ...p,
    thumbnail: p.thumbnail && p.thumbnail.length > 60_000 ? null : p.thumbnail,
    concept2D: { referenceImage: null, historyImages: [] },
    chatMessages: p.chatMessages.slice(-20)
  }))
  if (tryWrite(minimal)) return

  // Fallback 3: drop thumbnails and chat messages entirely so project refs stay intact
  const bare = minimal.map((p) => ({
    ...p,
    thumbnail: null,
    chatMessages: []
  }))
  tryWrite(bare)
}

export function upsertRecentProject(project: PromptRigProject): PromptRigProject[] {
  const existing = loadRecentProjects().filter((p) => p.id !== project.id)
  const next = [project, ...existing].slice(0, MAX_RECENT_PROJECTS)
  saveRecentProjectsList(next)
  return next
}

export function deleteRecentProject(id: string): PromptRigProject[] {
  const next = loadRecentProjects().filter((p) => p.id !== id)
  saveRecentProjectsList(next)
  return next
}

export function renameRecentProject(id: string, newName: string): PromptRigProject[] {
  const trimmed = newName.trim()
  if (!trimmed) return loadRecentProjects()
  const next = loadRecentProjects().map((p) =>
    p.id === id ? { ...p, name: trimmed, updatedAt: Date.now() } : p
  )
  saveRecentProjectsList(next)
  return next
}

export function parseProjectFileJson(jsonStr: string): {
  project?: PromptRigProject
  error?: string
} {
  try {
    const parsed = JSON.parse(jsonStr) as Partial<PromptRigProject> & {
      nodes?: Record<string, SceneNodeData>
      rootIds?: string[]
    }

    // Modern PromptRigProject v1 format
    if (parsed && parsed.scene && typeof parsed.scene === 'object' && parsed.scene.nodes) {
      const now = Date.now()
      const proj: PromptRigProject = {
        version: 1,
        app: 'PromptRig3D',
        id: typeof parsed.id === 'string' && parsed.id ? parsed.id : `proj_${now}`,
        name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : 'Imported Project',
        projectFolder: typeof parsed.projectFolder === 'string' ? parsed.projectFolder : undefined,
        createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : now,
        updatedAt: now,
        thumbnail: parsed.thumbnail ?? parsed.concept2D?.referenceImage ?? null,
        activeStep:
          parsed.activeStep === 1 ||
          parsed.activeStep === 2 ||
          parsed.activeStep === 3 ||
          parsed.activeStep === 4 ||
          parsed.activeStep === 5
            ? parsed.activeStep
            : 2,
        concept2D: {
          referenceImage: parsed.concept2D?.referenceImage ?? null,
          historyImages: Array.isArray(parsed.concept2D?.historyImages)
            ? parsed.concept2D.historyImages.slice(0, 8)
            : parsed.concept2D?.referenceImage
              ? [parsed.concept2D.referenceImage]
              : []
        },
        scene: {
          nodes: parsed.scene.nodes,
          rootIds: Array.isArray(parsed.scene.rootIds) ? parsed.scene.rootIds : [],
          meshDensity: parsed.scene.meshDensity ?? 'balanced',
          builderCode: parsed.scene.builderCode
        },
        chatMessages: Array.isArray(parsed.chatMessages) ? parsed.chatMessages : [],
        phase2Assets: parsed.phase2Assets ?? {}
      }
      return { project: proj }
    }

    // Legacy { nodes, rootIds } project format
    if (parsed && parsed.nodes && Array.isArray(parsed.rootIds)) {
      const now = Date.now()
      return {
        project: {
          version: 1,
          app: 'PromptRig3D',
          id: `proj_${now}`,
          name: 'Imported Project',
          createdAt: now,
          updatedAt: now,
          thumbnail: null,
          activeStep: 2,
          concept2D: { referenceImage: null, historyImages: [] },
          scene: {
            nodes: parsed.nodes,
            rootIds: parsed.rootIds,
            meshDensity: 'balanced'
          },
          chatMessages: [],
          phase2Assets: {}
        }
      }
    }

    return { error: 'Invalid .prig.json project file.' }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

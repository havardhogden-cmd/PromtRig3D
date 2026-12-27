import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ExportOptions, SceneNodeData } from '../types/scene'
import { getRegisteredObject } from './sceneRegistry'
import { getRiggedScene } from './glbImporter'
import { exportGroupToFbxString } from './fbxExporter'
import { exportGroupToQuadObjString } from './objQuadExporter'

function filterTopLevelIds(nodes: Record<string, SceneNodeData>, ids: string[]): string[] {
  const idSet = new Set(ids)
  return ids.filter((id) => {
    const node = nodes[id]
    if (!node) return false
    let pid = node.parentId
    while (pid) {
      if (idSet.has(pid)) return false
      pid = nodes[pid]?.parentId ?? null
    }
    return true
  })
}

function cloneObjectWithLiveRefs(obj: THREE.Object3D): {
  cloned: THREE.Object3D
  liveRefs: Map<THREE.Object3D, { originalMaterials?: THREE.Material[]; pbrTextures?: Record<string, THREE.Texture | null | undefined> }>
} {
  const savedOnSource: Array<{
    target: THREE.Object3D
    hasOrig: boolean
    orig: unknown
    hasPbr: boolean
    pbr: unknown
    hadRef: boolean
    prevRef: unknown
  }> = []
  const byRefId = new Map<
    number,
    { originalMaterials?: THREE.Material[]; pbrTextures?: Record<string, THREE.Texture | null | undefined> }
  >()

  const detachedHelpers: Array<{ parent: THREE.Object3D; child: THREE.Object3D; index: number }> = []
  let hasSkinned = false
  let refCounter = 1
  obj.traverse((child) => {
    if (child !== obj && (child instanceof THREE.SkeletonHelper || child.userData?.isViewportHelper === true)) {
      if (child.parent) {
        const index = child.parent.children.indexOf(child)
        detachedHelpers.push({ parent: child.parent, child, index })
      }
      return
    }
    if ((child as THREE.SkinnedMesh).isSkinnedMesh) hasSkinned = true
    const ud = child.userData as Record<string, unknown>
    const hasOrig = 'originalMaterials' in ud
    const hasPbr = 'pbrTextures' in ud
    const hadRef = '__prigExportRef' in ud
    if (hasOrig || hasPbr) {
      const refId = refCounter++
      savedOnSource.push({
        target: child,
        hasOrig,
        orig: ud.originalMaterials,
        hasPbr,
        pbr: ud.pbrTextures,
        hadRef,
        prevRef: ud.__prigExportRef
      })
      byRefId.set(refId, {
        originalMaterials: hasOrig ? (ud.originalMaterials as THREE.Material[]) : undefined,
        pbrTextures: hasPbr ? (ud.pbrTextures as Record<string, THREE.Texture | null | undefined>) : undefined
      })
      delete ud.originalMaterials
      delete ud.pbrTextures
      ud.__prigExportRef = refId
    }
  })

  // Detach SkeletonHelper / viewport helpers BEFORE cloning: SkeletonHelper cannot be cloned
  // by Object3D.clone() / SkeletonUtils.clone() and causes "reading 'isBone' of undefined".
  for (const h of detachedHelpers) {
    h.parent.remove(h.child)
  }

  let cloned: THREE.Object3D
  try {
    cloned = hasSkinned ? SkeletonUtils.clone(obj) : obj.clone(true)
  } finally {
    for (let i = detachedHelpers.length - 1; i >= 0; i--) {
      const h = detachedHelpers[i]
      const insertAt = Math.max(0, Math.min(h.index, h.parent.children.length))
      h.parent.children.splice(insertAt, 0, h.child)
      h.child.parent = h.parent
    }
    for (const s of savedOnSource) {
      const ud = s.target.userData as Record<string, unknown>
      if (s.hasOrig) ud.originalMaterials = s.orig
      if (s.hasPbr) ud.pbrTextures = s.pbr
      if (s.hadRef) ud.__prigExportRef = s.prevRef
      else delete ud.__prigExportRef
    }
  }

  const liveRefs = new Map<
    THREE.Object3D,
    { originalMaterials?: THREE.Material[]; pbrTextures?: Record<string, THREE.Texture | null | undefined> }
  >()
  cloned.traverse((child) => {
    const ud = child.userData as Record<string, unknown>
    const refId = ud.__prigExportRef
    if (typeof refId === 'number') {
      const entry = byRefId.get(refId)
      if (entry) liveRefs.set(child, entry)
      delete ud.__prigExportRef
    }
  })

  return { cloned, liveRefs }
}

function buildExportGroup(
  nodes: Record<string, SceneNodeData>,
  rootIds: string[],
  selectedIds: string[],
  options: ExportOptions
): { exportRoot: THREE.Group; tempMaterials: THREE.Material[] } {
  const exportRoot = new THREE.Group()
  exportRoot.name = 'PromptRig3D_Export'
  const tempMaterials: THREE.Material[] = []

  const rawTargetIds =
    options.selectedOnly && selectedIds.length > 0 ? selectedIds : rootIds
  const targetIds = filterTopLevelIds(nodes, rawTargetIds)

  for (const id of targetIds) {
    const node = nodes[id]
    if (!node || !node.visible) continue
    const obj = getRegisteredObject(id)
    if (!obj) continue

    obj.updateWorldMatrix(true, true)
    const { cloned, liveRefs } = cloneObjectWithLiveRefs(obj)
    const helpersToRemove: THREE.Object3D[] = []
    cloned.traverse((child) => {
      if (child instanceof THREE.SkeletonHelper || child.userData?.isViewportHelper === true) {
        helpersToRemove.push(child)
      }
    })
    for (const helper of helpersToRemove) {
      helper.parent?.remove(helper)
    }

    // Reset cloned skinned meshes to bind pose and sanitize materials using live source refs
    cloned.traverse((child) => {
      if ((child as THREE.SkinnedMesh).isSkinnedMesh) {
        try {
          (child as THREE.SkinnedMesh).pose()
        } catch {
          // Ignore if skeleton cannot be posed
        }
      }

      const ud = child.userData as Record<string, unknown>
      const live = liveRefs.get(child)
      const childNodeId = ud.nodeId as string | undefined

      if (child instanceof THREE.Mesh) {
        const origMats = live?.originalMaterials
        if (Array.isArray(origMats) && origMats.length > 0) {
          const cleanMats = origMats.map((orig) => {
            const copy = orig.clone()
            if ('wireframe' in copy) {
              (copy as THREE.MeshStandardMaterial).wireframe = false
            }
            tempMaterials.push(copy)
            return copy
          })
          child.material = Array.isArray(child.material) || cleanMats.length > 1 ? cleanMats : cleanMats[0]
        } else {
          const childNode = childNodeId ? nodes[childNodeId] : undefined
          if (childNode?.material) {
            const pbr = (live?.pbrTextures ?? {}) as {
              map?: THREE.Texture | null
              roughnessMap?: THREE.Texture | null
              metalnessMap?: THREE.Texture | null
              normalMap?: THREE.Texture | null
              aoMap?: THREE.Texture | null
            }
            const geom = child.geometry as THREE.BufferGeometry | undefined
            const hasVertexColors = Boolean(geom?.getAttribute('color'))
            const cleanStd = new THREE.MeshStandardMaterial({
              color: childNode.material.color,
              map: pbr.map ?? null,
              roughnessMap: pbr.roughnessMap ?? null,
              metalnessMap: pbr.metalnessMap ?? null,
              normalMap: pbr.normalMap ?? null,
              aoMap: pbr.aoMap ?? null,
              aoMapIntensity: pbr.aoMap ? 0.85 : 0,
              roughness: childNode.material.roughness,
              metalness: childNode.material.metalness,
              emissive: childNode.material.emissive,
              emissiveIntensity: childNode.material.emissiveIntensity,
              flatShading: childNode.material.flatShading,
              vertexColors: hasVertexColors && !pbr.map,
              side: childNode.externalGeometryId ? THREE.DoubleSide : THREE.FrontSide,
              wireframe: false,
              transparent: false,
              opacity: 1
            })
            tempMaterials.push(cleanStd)
            child.material = cleanStd
          }
        }
      }

      delete ud.originalMaterials
      delete ud.pbrTextures
      delete ud.nodeId
      delete ud.isViewportHelper
      delete ud.__prigExportRef
    })

    // Bake world transform if exporting a selected child directly
    if (options.selectedOnly && node.parentId !== null) {
      const pos = new THREE.Vector3()
      const quat = new THREE.Quaternion()
      const scl = new THREE.Vector3()
      obj.matrixWorld.decompose(pos, quat, scl)
      cloned.position.copy(pos)
      cloned.quaternion.copy(quat)
      cloned.scale.copy(scl)
    }

    exportRoot.add(cloned)
  }

  let exportedMeshCount = 0
  exportRoot.traverse((child) => {
    if (child instanceof THREE.Mesh && child.visible) exportedMeshCount++
  })
  if (exportedMeshCount === 0) {
    for (const mat of tempMaterials) mat.dispose()
    throw new Error('No visible 3D meshes are currently loaded in the 3D viewport to export.')
  }

  exportRoot.updateMatrixWorld(true)

  if (options.pivotBottomCenter && exportRoot.children.length > 0) {
    const box = new THREE.Box3().setFromObject(exportRoot)
    if (!box.isEmpty()) {
      const center = new THREE.Vector3()
      box.getCenter(center)
      const offsetX = -center.x
      const offsetY = -box.min.y
      const offsetZ = -center.z
      for (const child of exportRoot.children) {
        child.position.x += offsetX
        child.position.y += offsetY
        child.position.z += offsetZ
      }
      exportRoot.updateMatrixWorld(true)
    }
  }

  return { exportRoot, tempMaterials }
}

export async function exportSceneToArrayBuffer(
  nodes: Record<string, SceneNodeData>,
  rootIds: string[],
  selectedIds: string[],
  options: ExportOptions
): Promise<ArrayBuffer> {
  const { exportRoot: exportGroup, tempMaterials } = buildExportGroup(nodes, rootIds, selectedIds, options)

  try {
    if (options.format === 'fbx') {
      const fbxText = exportGroupToFbxString(exportGroup)
      const encoder = new TextEncoder()
      return encoder.encode(fbxText).buffer as ArrayBuffer
    }

    if (options.format === 'obj') {
      const text = exportGroupToQuadObjString(exportGroup)
      const encoder = new TextEncoder()
      return encoder.encode(text).buffer as ArrayBuffer
    }

    const animations: THREE.AnimationClip[] = []
    const targetIds =
      options.selectedOnly && selectedIds.length > 0 ? selectedIds : rootIds
    const visitedNodes = new Set<string>()
    const collectClips = (nodeId: string) => {
      if (visitedNodes.has(nodeId)) return
      visitedNodes.add(nodeId)
      const n = nodes[nodeId]
      if (!n || !n.visible) return
      if (n.riggedSceneId) {
        const rigged = getRiggedScene(n.riggedSceneId)
        if (rigged?.animations?.length) {
          animations.push(...rigged.animations)
        }
      }
      for (const child of Object.values(nodes)) {
        if (child.parentId === nodeId) collectClips(child.id)
      }
    }
    for (const id of targetIds) collectClips(id)

    const exporter = new GLTFExporter()
    return await new Promise<ArrayBuffer>((resolve, reject) => {
      exporter.parse(
        exportGroup,
        (result) => {
          if (result instanceof ArrayBuffer) {
            resolve(result)
          } else {
            const json = JSON.stringify(result)
            const encoder = new TextEncoder()
            resolve(encoder.encode(json).buffer as ArrayBuffer)
          }
        },
        (error) => {
          reject(error instanceof Error ? error : new Error(String(error)))
        },
        { binary: true, ...(animations.length > 0 ? { animations } : {}) }
      )
    })
  } finally {
    for (const mat of tempMaterials) {
      mat.dispose()
    }
  }
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

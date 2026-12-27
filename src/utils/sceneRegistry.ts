import * as THREE from 'three'
import { SceneSummary, SceneSummaryNode, SceneNodeData } from '../types/scene'

const objectRegistry = new Map<string, THREE.Object3D>()
const registryListeners = new Set<() => void>()
let notifyRafId: number | null = null

function notifySceneRegistryListeners() {
  if (registryListeners.size === 0) return
  if (typeof requestAnimationFrame !== 'function') {
    for (const listener of registryListeners) listener()
    return
  }
  if (notifyRafId !== null) return
  notifyRafId = requestAnimationFrame(() => {
    notifyRafId = null
    for (const listener of registryListeners) listener()
  })
}

export function subscribeSceneRegistry(listener: () => void): () => void {
  registryListeners.add(listener)
  return () => {
    registryListeners.delete(listener)
  }
}

export function registerSceneObject(id: string, obj: THREE.Object3D | null) {
  const prev = objectRegistry.get(id)
  if ((obj ?? undefined) === prev) return
  if (obj) {
    objectRegistry.set(id, obj)
  } else {
    objectRegistry.delete(id)
  }
  notifySceneRegistryListeners()
}

export function getRegisteredObject(id: string): THREE.Object3D | undefined {
  return objectRegistry.get(id)
}

export function getAllRegisteredObjects(): Map<string, THREE.Object3D> {
  return objectRegistry
}

export function computeObjectBoundingBox(id: string): THREE.Box3 | null {
  const obj = objectRegistry.get(id)
  if (!obj || !obj.visible) return null
  obj.updateWorldMatrix(true, true)

  const box = new THREE.Box3()
  const meshBox = new THREE.Box3()

  const visit = (child: THREE.Object3D) => {
    if (!child.visible) return
    if (child instanceof THREE.SkeletonHelper || child.userData?.isViewportHelper) return
    if (child instanceof THREE.Mesh && child.geometry) {
      if (child instanceof THREE.SkinnedMesh) {
        if (child.skeleton) child.skeleton.update()
        child.computeBoundingBox()
        if (child.boundingBox && !child.boundingBox.isEmpty()) {
          meshBox.copy(child.boundingBox).applyMatrix4(child.matrixWorld)
          box.union(meshBox)
        }
      } else {
        const geom = child.geometry as THREE.BufferGeometry
        if (!geom.boundingBox) geom.computeBoundingBox()
        if (geom.boundingBox && !geom.boundingBox.isEmpty()) {
          meshBox.copy(geom.boundingBox).applyMatrix4(child.matrixWorld)
          box.union(meshBox)
        }
      }
    }
    for (const c of child.children) {
      visit(c)
    }
  }

  visit(obj)
  return box.isEmpty() ? null : box
}

export function computeObjectDimensions(id: string): [number, number, number] {
  const box = computeObjectBoundingBox(id)
  if (!box) return [0, 0, 0]
  const size = new THREE.Vector3()
  box.getSize(size)
  return [
    Number(size.x.toFixed(3)),
    Number(size.y.toFixed(3)),
    Number(size.z.toFixed(3))
  ]
}

function isNodeVisibleWithAncestors(nodes: Record<string, SceneNodeData>, node: SceneNodeData): boolean {
  let curr: SceneNodeData | undefined = node
  const seen = new Set<string>()
  while (curr) {
    if (!curr.visible) return false
    if (seen.has(curr.id)) break
    seen.add(curr.id)
    curr = curr.parentId ? nodes[curr.parentId] : undefined
  }
  return true
}

export function computeTotalTriangles(nodes: Record<string, SceneNodeData>): number {
  let total = 0
  const countedMeshes = new Set<THREE.Mesh>()
  for (const [id, node] of Object.entries(nodes)) {
    if (!isNodeVisibleWithAncestors(nodes, node) || node.kind === 'group') continue
    const obj = objectRegistry.get(id)
    if (!obj) continue
    const visit = (child: THREE.Object3D) => {
      if (!child.visible) return
      if (child instanceof THREE.SkeletonHelper || child.userData?.isViewportHelper) return
      if (child instanceof THREE.Mesh && child.geometry && !countedMeshes.has(child)) {
        countedMeshes.add(child)
        const geom = child.geometry
        if (geom.index) {
          total += Math.floor(geom.index.count / 3)
        } else if (geom.attributes.position) {
          total += Math.floor(geom.attributes.position.count / 3)
        }
      }
      for (const c of child.children) visit(c)
    }
    visit(obj)
  }
  return total
}

export function buildSceneSummary(
  nodes: Record<string, SceneNodeData>,
  selectedIds: string[]
): SceneSummary {
  const objects: SceneSummaryNode[] = Object.values(nodes).map((n) => ({
    id: n.id,
    name: n.name,
    kind: n.kind,
    parentId: n.parentId,
    position: n.position,
    rotation: n.rotation,
    scale: n.scale,
    dimensions: computeObjectDimensions(n.id)
  }))

  const primaryId = selectedIds[0] ?? null
  const selectedObject = primaryId ? objects.find((o) => o.id === primaryId) ?? null : null

  return {
    objects,
    selectedObject,
    selectedIds,
    totalTriangles: computeTotalTriangles(nodes)
  }
}

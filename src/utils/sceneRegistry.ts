import * as THREE from 'three'
import { SceneSummary, SceneSummaryNode, SceneNodeData } from '../types/scene'

const objectRegistry = new Map<string, THREE.Object3D>()

export function registerSceneObject(id: string, obj: THREE.Object3D | null) {
  if (obj) {
    objectRegistry.set(id, obj)
  } else {
    objectRegistry.delete(id)
  }
}

export function getRegisteredObject(id: string): THREE.Object3D | undefined {
  return objectRegistry.get(id)
}

export function getAllRegisteredObjects(): Map<string, THREE.Object3D> {
  return objectRegistry
}

export function computeObjectDimensions(id: string): [number, number, number] {
  const obj = objectRegistry.get(id)
  if (!obj) return [0, 0, 0]
  obj.updateWorldMatrix(true, true)
  const box = new THREE.Box3().setFromObject(obj)
  if (box.isEmpty()) return [0, 0, 0]
  const size = new THREE.Vector3()
  box.getSize(size)
  return [
    Number(size.x.toFixed(3)),
    Number(size.y.toFixed(3)),
    Number(size.z.toFixed(3))
  ]
}

export function computeTotalTriangles(nodes: Record<string, SceneNodeData>): number {
  let total = 0
  for (const [id, node] of Object.entries(nodes)) {
    if (!node.visible || node.kind === 'group') continue
    const obj = objectRegistry.get(id)
    if (!obj) continue
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh && child.geometry) {
        const geom = child.geometry
        if (geom.index) {
          total += Math.floor(geom.index.count / 3)
        } else if (geom.attributes.position) {
          total += Math.floor(geom.attributes.position.count / 3)
        }
      }
    })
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

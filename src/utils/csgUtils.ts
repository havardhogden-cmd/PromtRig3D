import * as THREE from 'three'
import { ADDITION, Brush, Evaluator, INTERSECTION, SUBTRACTION } from 'three-bvh-csg'
import { CSGOperation, SceneNodeData } from '../types/scene'
import { getRegisteredObject } from './sceneRegistry'
import { createDefaultMaterial } from './defaultModel'
import { generateNodeId } from './builderRunner'

export function performCSGOperation(
  nodeA: SceneNodeData,
  nodeB: SceneNodeData,
  operation: CSGOperation
): { success: boolean; error?: string; resultNode?: SceneNodeData } {
  const objA = getRegisteredObject(nodeA.id)
  const objB = getRegisteredObject(nodeB.id)

  if (!(objA instanceof THREE.Mesh) || !(objB instanceof THREE.Mesh)) {
    return {
      success: false,
      error: 'Select two individual parts (meshes) to perform a CSG Boolean operation.'
    }
  }

  try {
    objA.updateWorldMatrix(true, false)
    objB.updateWorldMatrix(true, false)

    const geomA = objA.geometry.clone()
    geomA.applyMatrix4(objA.matrixWorld)

    const geomB = objB.geometry.clone()
    geomB.applyMatrix4(objB.matrixWorld)

    // Ensure non-indexed or clean attributes for three-bvh-csg
    if (!geomA.attributes.uv) {
      const count = geomA.attributes.position.count
      geomA.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
    }
    if (!geomB.attributes.uv) {
      const count = geomB.attributes.position.count
      geomB.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
    }

    const brushA = new Brush(geomA)
    brushA.updateMatrixWorld()

    const brushB = new Brush(geomB)
    brushB.updateMatrixWorld()

    const evaluator = new Evaluator()
    const opMap = {
      union: ADDITION,
      subtract: SUBTRACTION,
      intersect: INTERSECTION
    } as const

    const resultBrush = evaluator.evaluate(brushA, brushB, opMap[operation])
    const resultGeom = resultBrush.geometry.clone()
    resultGeom.computeBoundingBox()

    const center = new THREE.Vector3()
    if (resultGeom.boundingBox && !resultGeom.boundingBox.isEmpty()) {
      resultGeom.boundingBox.getCenter(center)
      resultGeom.translate(-center.x, -center.y, -center.z)
    }
    resultGeom.computeVertexNormals()

    const opLabel =
      operation === 'union' ? 'Union' : operation === 'subtract' ? 'Subtract' : 'Intersect'

    const resultNode: SceneNodeData = {
      id: generateNodeId('csg'),
      name: `${nodeA.name}_${opLabel}`,
      kind: 'csg',
      parentId: null,
      visible: true,
      locked: false,
      position: [
        Number(center.x.toFixed(4)),
        Number(center.y.toFixed(4)),
        Number(center.z.toFixed(4))
      ],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      material: nodeA.material ? { ...nodeA.material } : createDefaultMaterial(),
      serializedGeometry: resultGeom.toJSON() as unknown as Record<string, unknown>
    }

    geomA.dispose()
    geomB.dispose()
    resultBrush.geometry.dispose()

    return { success: true, resultNode }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}

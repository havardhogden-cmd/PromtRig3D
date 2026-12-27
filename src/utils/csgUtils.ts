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

  let geomA: THREE.BufferGeometry | null = null
  let geomB: THREE.BufferGeometry | null = null
  let resultBrushGeom: THREE.BufferGeometry | null = null
  let resultGeom: THREE.BufferGeometry | null = null

  const reverseWindingIfMirrored = (geom: THREE.BufferGeometry, matrix: THREE.Matrix4) => {
    if (matrix.determinant() >= 0) return
    if (geom.index) {
      const idx = geom.index.array
      for (let i = 0; i + 2 < idx.length; i += 3) {
        const tmp = idx[i + 1]
        ;(idx as Uint16Array | Uint32Array)[i + 1] = idx[i + 2]
        ;(idx as Uint16Array | Uint32Array)[i + 2] = tmp
      }
      geom.index.needsUpdate = true
    } else {
      for (const name of Object.keys(geom.attributes)) {
        const attr = geom.getAttribute(name)
        const itemSize = attr.itemSize
        const arr = attr.array as Float32Array
        for (let i = 0; i + 2 < attr.count; i += 3) {
          for (let c = 0; c < itemSize; c++) {
            const p1 = (i + 1) * itemSize + c
            const p2 = (i + 2) * itemSize + c
            const tmp = arr[p1]
            arr[p1] = arr[p2]
            arr[p2] = tmp
          }
        }
        attr.needsUpdate = true
      }
    }
  }

  try {
    objA.updateWorldMatrix(true, false)
    objB.updateWorldMatrix(true, false)

    const gA = objA.geometry.clone()
    geomA = gA
    gA.applyMatrix4(objA.matrixWorld)
    reverseWindingIfMirrored(gA, objA.matrixWorld)
    if (!gA.attributes.normal) gA.computeVertexNormals()

    const gB = objB.geometry.clone()
    geomB = gB
    gB.applyMatrix4(objB.matrixWorld)
    reverseWindingIfMirrored(gB, objB.matrixWorld)
    if (!gB.attributes.normal) gB.computeVertexNormals()

    // Ensure non-indexed or clean attributes for three-bvh-csg
    if (!gA.attributes.uv) {
      const count = gA.attributes.position.count
      gA.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
    }
    if (!gB.attributes.uv) {
      const count = gB.attributes.position.count
      gB.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
    }

    const brushA = new Brush(gA)
    brushA.updateMatrixWorld()

    const brushB = new Brush(gB)
    brushB.updateMatrixWorld()

    const evaluator = new Evaluator()
    const opMap = {
      union: ADDITION,
      subtract: SUBTRACTION,
      intersect: INTERSECTION
    } as const

    const resultBrush = evaluator.evaluate(brushA, brushB, opMap[operation])
    resultBrushGeom = resultBrush.geometry
    resultGeom = resultBrush.geometry.clone()
    if (!resultGeom.attributes.position || resultGeom.attributes.position.count === 0) {
      return {
        success: false,
        error: 'CSG operation produced an empty mesh.'
      }
    }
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

    return { success: true, resultNode }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err)
    }
  } finally {
    geomA?.dispose()
    geomB?.dispose()
    resultBrushGeom?.dispose()
    resultGeom?.dispose()
  }
}

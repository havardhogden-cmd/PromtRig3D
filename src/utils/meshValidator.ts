import * as THREE from 'three'
import { MeshDensityPreset, SceneNodeData } from '../types/scene'
import { getRegisteredObject } from './sceneRegistry'

export interface MeshValidationReport {
  status: 'ok' | 'warning'
  triangleCount: number
  maxTriangles: number
  minY: number
  issues: string[]
}

export function getMeshBudgetForPreset(preset: MeshDensityPreset): {
  maxTriangles: number
  maxRadialSegs: number
  maxHeightSegs: number
} {
  switch (preset) {
    case 'low':
      return { maxTriangles: 6000, maxRadialSegs: 10, maxHeightSegs: 1 }
    case 'high_flow':
      return { maxTriangles: 60000, maxRadialSegs: 28, maxHeightSegs: 4 }
    case 'balanced':
    default:
      return { maxTriangles: 20000, maxRadialSegs: 16, maxHeightSegs: 2 }
  }
}

/**
 * Lightweight automatic validator for generated 3D models & builderCode.
 * Checks triangle budget, oversized primitive segment args, grounding (y = 0), and normals.
 */
export function validateGeneratedMesh(
  rootIds: string[],
  nodes: Record<string, SceneNodeData>,
  meshDensity: MeshDensityPreset,
  builderCode?: string
): MeshValidationReport {
  const budget = getMeshBudgetForPreset(meshDensity)
  const issues: string[] = []

  let triangleCount = 0
  let missingNormals = 0
  const worldBox = new THREE.Box3()
  let hasMeshes = false

  for (const rid of rootIds) {
    const node = nodes[rid]
    if (!node || !node.visible) continue
    const obj = getRegisteredObject(rid)
    if (!obj) continue

    obj.updateWorldMatrix(true, true)
    const objBox = new THREE.Box3().setFromObject(obj)
    if (!objBox.isEmpty()) {
      worldBox.union(objBox)
      hasMeshes = true
    }

    obj.traverse((child) => {
      if (child instanceof THREE.Mesh && child.geometry) {
        const geom = child.geometry as THREE.BufferGeometry
        const pos = geom.getAttribute('position')
        if (pos) {
          const tri = geom.index ? geom.index.count / 3 : pos.count / 3
          triangleCount += Math.round(tri)
        }
        if (!geom.getAttribute('normal')) {
          missingNormals++
        }
      }
    })
  }

  // 1. Triangle budget check
  if (triangleCount > budget.maxTriangles) {
    issues.push(
      `Too many triangles (${triangleCount.toLocaleString()} tris vs. budget ${budget.maxTriangles.toLocaleString()}) for ${meshDensity} mode.`
    )
  }

  // 2. Grounding check (y = 0 within 5 mm tolerance)
  const minY = hasMeshes ? Number(worldBox.min.y.toFixed(3)) : 0
  if (hasMeshes) {
    if (minY > 0.005) {
      issues.push(`Floating approx. ${Math.round(minY * 100)} cm above ground (y = 0).`)
    } else if (minY < -0.005) {
      issues.push(`Sunk approx. ${Math.round(-minY * 100)} cm below ground (y = 0).`)
    }
  }

  // 3. Valid normals check
  if (missingNormals > 0) {
    issues.push(`${missingNormals} mesh(es) missing normals (computeVertexNormals).`)
  }

  // 4. Oversized raw Three.js primitive segments in builderCode
  if (builderCode) {
    const radialChecks: Array<{ regex: RegExp; label: string }> = [
      { regex: /new\s+THREE\.CylinderGeometry\([^,]+,[^,]+,[^,]+,\s*(\d+)/g, label: 'CylinderGeometry' },
      { regex: /new\s+THREE\.ConeGeometry\([^,]+,[^,]+,\s*(\d+)/g, label: 'ConeGeometry' },
      { regex: /new\s+THREE\.SphereGeometry\([^,]+,\s*(\d+)/g, label: 'SphereGeometry' },
      { regex: /new\s+THREE\.TorusGeometry\([^,]+,[^,]+,\s*(\d+)\s*,\s*(\d+)/g, label: 'TorusGeometry' },
      { regex: /new\s+THREE\.TubeGeometry\([^,]+,\s*(\d+)\s*,[^,]+,\s*(\d+)/g, label: 'TubeGeometry' }
    ]

    for (const chk of radialChecks) {
      let m: RegExpExecArray | null
      while ((m = chk.regex.exec(builderCode)) !== null) {
        const segA = Number(m[1])
        const segB = m[2] ? Number(m[2]) : 0
        if (
          (Number.isFinite(segA) && segA > budget.maxRadialSegs) ||
          (Number.isFinite(segB) && segB > budget.maxRadialSegs)
        ) {
          issues.push(
            `High segment count on ${chk.label} (${Math.max(segA, segB)}) – should be reduced to at most ${budget.maxRadialSegs} for ${meshDensity}.`
          )
          break
        }
      }
    }

    // Check excessive heightSegments on CylinderGeometry/ConeGeometry (4th / 5th arg)
    const cylHeightMatch = builderCode.match(
      /new\s+THREE\.CylinderGeometry\([^,]+,[^,]+,[^,]+,[^,]+,\s*(\d+)/
    )
    if (cylHeightMatch && Number(cylHeightMatch[1]) > budget.maxHeightSegs) {
      issues.push(
        `Unnecessarily high heightSegments (${cylHeightMatch[1]}) on CylinderGeometry – use 1 along straight sections.`
      )
    }
  }

  return {
    status: issues.length === 0 ? 'ok' : 'warning',
    triangleCount,
    maxTriangles: budget.maxTriangles,
    minY,
    issues
  }
}

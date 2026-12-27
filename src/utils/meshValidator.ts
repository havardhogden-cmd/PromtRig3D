import * as THREE from 'three'
import { MeshDensityPreset, SceneNodeData } from '../types/scene'
import { computeObjectBoundingBox, getRegisteredObject } from './sceneRegistry'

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

export interface GameReadinessReport {
  triangleCount: number
  vertexCount: number
  meshCount: number
  hasUVs: boolean
  hasNormals: boolean
  hasTangents: boolean
  pbrMaps: {
    albedo: boolean
    normal: boolean
    roughness: boolean
    metalness: boolean
    ao: boolean
  }
  dimensionsCm: [number, number, number]
  minY: number
  isGrounded: boolean
  polyTier: 'mobile' | 'game' | 'hero' | 'high'
}

export function inspectGameReadiness(
  rootIds: string[],
  nodes: Record<string, SceneNodeData>
): GameReadinessReport {
  let triangleCount = 0
  let vertexCount = 0
  let meshCount = 0
  let meshesWithUV = 0
  let meshesWithNormal = 0
  let meshesWithTangent = 0
  let albedo = false
  let normal = false
  let roughness = false
  let metalness = false
  let ao = false

  const worldBox = new THREE.Box3()
  let hasMeshes = false

  const isVisibleSubtree = (node: SceneNodeData): boolean => {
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

  const reachableIds = new Set<string>()
  const collectReachable = (id: string) => {
    if (reachableIds.has(id)) return
    const n = nodes[id]
    if (!n || !isVisibleSubtree(n)) return
    reachableIds.add(id)
    for (const candidate of Object.values(nodes)) {
      if (candidate.parentId === id) collectReachable(candidate.id)
    }
  }
  for (const rid of rootIds) collectReachable(rid)

  for (const id of reachableIds) {
    const node = nodes[id]
    if (node.material?.mapDataUrl) albedo = true
    if (node.material?.normalMapDataUrl) normal = true
    if (node.material?.roughnessMapDataUrl) roughness = true
    if (node.material?.metalnessMapDataUrl) metalness = true
    if (node.material?.aoMapDataUrl) ao = true
  }

  const countedMeshes = new Set<THREE.Mesh>()
  for (const rid of rootIds) {
    const node = nodes[rid]
    if (!node || !node.visible) continue
    const obj = getRegisteredObject(rid)
    if (!obj) continue

    const objBox = computeObjectBoundingBox(rid)
    if (objBox && !objBox.isEmpty()) {
      worldBox.union(objBox)
      hasMeshes = true
    }

    const visit = (child: THREE.Object3D) => {
      if (!child.visible) return
      if (child instanceof THREE.SkeletonHelper || child.userData?.isViewportHelper) return
      if (child instanceof THREE.Mesh && child.geometry && !countedMeshes.has(child)) {
        countedMeshes.add(child)
        const geom = child.geometry as THREE.BufferGeometry
        const pos = geom.getAttribute('position')
        if (pos) {
          meshCount++
          vertexCount += pos.count
          triangleCount += Math.round(geom.index ? geom.index.count / 3 : pos.count / 3)
          if (geom.getAttribute('uv')) meshesWithUV++
          if (geom.getAttribute('normal')) meshesWithNormal++
          if (geom.getAttribute('tangent')) meshesWithTangent++

          const origMats = child.userData?.originalMaterials as THREE.Material[] | undefined
          const mats = Array.isArray(origMats) && origMats.length > 0
            ? origMats
            : Array.isArray(child.material)
              ? child.material
              : [child.material]
          for (const m of mats) {
            if (m instanceof THREE.MeshStandardMaterial) {
              if (m.map) albedo = true
              if (m.normalMap) normal = true
              if (m.roughnessMap) roughness = true
              if (m.metalnessMap) metalness = true
              if (m.aoMap) ao = true
            }
          }
        }
      }
      for (const c of child.children) visit(c)
    }
    visit(obj)
  }

  const size = new THREE.Vector3()
  if (hasMeshes) {
    worldBox.getSize(size)
  }
  const minY = hasMeshes ? Number(worldBox.min.y.toFixed(3)) : 0
  const isGrounded = hasMeshes ? Math.abs(minY) <= 0.015 : false

  const polyTier: GameReadinessReport['polyTier'] =
    triangleCount <= 25000
      ? 'mobile'
      : triangleCount <= 80000
      ? 'game'
      : triangleCount <= 250000
      ? 'hero'
      : 'high'

  return {
    triangleCount,
    vertexCount,
    meshCount,
    hasUVs: meshCount > 0 && meshesWithUV === meshCount,
    hasNormals: meshCount > 0 && meshesWithNormal === meshCount,
    hasTangents: meshCount > 0 && meshesWithTangent === meshCount,
    pbrMaps: { albedo, normal, roughness, metalness, ao },
    dimensionsCm: [Math.round(size.x * 100), Math.round(size.y * 100), Math.round(size.z * 100)],
    minY,
    isGrounded,
    polyTier
  }
}

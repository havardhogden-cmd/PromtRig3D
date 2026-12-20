import * as THREE from 'three'

export type PBRPattern =
  | 'none'
  | 'wood'
  | 'bark'
  | 'brushed_metal'
  | 'metal'
  | 'grid_panel'
  | 'scifi'
  | 'stone'
  | 'brick'

export interface CreatePBRMaterialOptions {
  color?: string | number
  metalness?: number
  roughness?: number
  pattern?: PBRPattern
  emissive?: string | number
  emissiveIntensity?: number
  flatShading?: boolean
  vertexColors?: boolean
}

function toVec3(p: THREE.Vector3 | [number, number, number]): THREE.Vector3 {
  return p instanceof THREE.Vector3 ? p.clone() : new THREE.Vector3(p[0], p[1], p[2])
}

export function toPlainBufferGeometry(geom: THREE.BufferGeometry): THREE.BufferGeometry {
  if (geom.type === 'BufferGeometry') return geom
  const plain = new THREE.BufferGeometry()
  for (const [name, attr] of Object.entries(geom.attributes)) {
    plain.setAttribute(name, attr.clone())
  }
  if (geom.index) {
    plain.setIndex(geom.index.clone())
  }
  plain.computeBoundingBox()
  plain.computeBoundingSphere()
  return plain
}

/**
 * Generates a procedural CanvasTexture pair (color map + roughness map) for game-ready PBR surfaces.
 * Uses a bright white/light-gray base so material.color multiplies without darkening.
 */
function createProceduralTextures(
  pattern: PBRPattern,
  baseRoughness: number
): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 256
  const colorCanvas = document.createElement('canvas')
  colorCanvas.width = size
  colorCanvas.height = size
  const cCtx = colorCanvas.getContext('2d')!

  const roughCanvas = document.createElement('canvas')
  roughCanvas.width = size
  roughCanvas.height = size
  const rCtx = roughCanvas.getContext('2d')!

  // Bright neutral base so material.color is never multiplied by near-black
  cCtx.fillStyle = '#f5f5f5'
  cCtx.fillRect(0, 0, size, size)

  const roughByte = Math.max(0, Math.min(255, Math.round(baseRoughness * 255)))
  rCtx.fillStyle = `rgb(${roughByte}, ${roughByte}, ${roughByte})`
  rCtx.fillRect(0, 0, size, size)

  if (pattern === 'wood' || pattern === 'bark') {
    const isBark = pattern === 'bark'
    // Vertical wood grain / bark fissures running along the V-axis (top to bottom)
    for (let x = 0; x < size; x += 2) {
      const grain =
        Math.sin(x * (isBark ? 0.28 : 0.18)) * (isBark ? 20 : 12) +
        Math.cos(x * (isBark ? 0.65 : 0.42)) * (isBark ? 14 : 7)
      const delta = Math.round(grain)
      const g = Math.max(isBark ? 175 : 200, Math.min(255, 238 + delta))
      cCtx.fillStyle = `rgb(${g}, ${g}, ${g})`
      cCtx.fillRect(x, 0, 2, size)

      const rVal = Math.max(20, Math.min(255, roughByte - delta))
      rCtx.fillStyle = `rgb(${rVal}, ${rVal}, ${rVal})`
      rCtx.fillRect(x, 0, 2, size)
    }
    // Vertical organic cracks / grain streaks
    const streakCount = isBark ? 28 : 14
    for (let i = 0; i < streakCount; i++) {
      const baseX = ((i * 73 + 19) % size)
      cCtx.strokeStyle = isBark ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.12)'
      cCtx.lineWidth = isBark ? 1.5 + (i % 2) : 1.2
      rCtx.strokeStyle = isBark ? 'rgb(242,242,242)' : 'rgb(228,228,228)'
      rCtx.lineWidth = cCtx.lineWidth
      cCtx.beginPath()
      rCtx.beginPath()
      for (let y = 0; y <= size; y += 16) {
        const xOff = Math.sin(y * 0.04 + i * 1.7) * (isBark ? 5 : 2.5)
        if (y === 0) {
          cCtx.moveTo(baseX + xOff, y)
          rCtx.moveTo(baseX + xOff, y)
        } else {
          cCtx.lineTo(baseX + xOff, y)
          rCtx.lineTo(baseX + xOff, y)
        }
      }
      cCtx.stroke()
      rCtx.stroke()
    }
  } else if (pattern === 'brushed_metal' || pattern === 'metal') {
    for (let i = 0; i < 650; i++) {
      const y = (i * 37) % size
      const x = (i * 53) % size
      const len = 30 + (i % 70)
      const bright = (i % 2 === 0 ? 1 : -1) * (8 + (i % 14))
      cCtx.fillStyle = bright > 0 ? 'rgba(255,255,255,0.48)' : 'rgba(0,0,0,0.08)'
      cCtx.fillRect(x, y, len, 1)
      if (x + len > size) {
        cCtx.fillRect(0, y, x + len - size, 1)
      }

      const rv = Math.max(15, Math.min(245, roughByte + bright))
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`
      rCtx.fillRect(x, y, len, 1)
    }
  } else if (pattern === 'grid_panel' || pattern === 'scifi') {
    cCtx.strokeStyle = 'rgba(0,0,0,0.22)'
    cCtx.lineWidth = 3
    rCtx.strokeStyle = 'rgb(220,220,220)'
    rCtx.lineWidth = 3
    const step = 64
    for (let p = 0; p <= size; p += step) {
      cCtx.beginPath()
      cCtx.moveTo(p, 0)
      cCtx.lineTo(p, size)
      cCtx.stroke()
      cCtx.beginPath()
      cCtx.moveTo(0, p)
      cCtx.lineTo(size, p)
      cCtx.stroke()

      rCtx.beginPath()
      rCtx.moveTo(p, 0)
      rCtx.lineTo(p, size)
      rCtx.stroke()
      rCtx.beginPath()
      rCtx.moveTo(0, p)
      rCtx.lineTo(size, p)
      rCtx.stroke()
    }
    // Corner rivets
    cCtx.fillStyle = 'rgba(255,255,255,0.65)'
    for (let x = 8; x < size; x += step) {
      for (let y = 8; y < size; y += step) {
        cCtx.fillRect(x, y, 4, 4)
        cCtx.fillRect(x + step - 20, y, 4, 4)
      }
    }
  } else if (pattern === 'brick') {
    const brickH = 32
    const brickW = 64
    for (let row = 0; row < size / brickH; row++) {
      const y = row * brickH
      const offset = (row % 2) * (brickW / 2)
      for (let col = -1; col <= size / brickW; col++) {
        const x = col * brickW + offset
        const hash = ((row * 17 + col * 31) & 15) - 8
        const shade = Math.max(210, Math.min(252, 236 + hash))
        cCtx.fillStyle = `rgb(${shade},${shade},${shade})`
        cCtx.fillRect(x + 2, y + 2, brickW - 4, brickH - 4)
        const rv = Math.max(40, Math.min(245, roughByte - hash))
        rCtx.fillStyle = `rgb(${rv},${rv},${rv})`
        rCtx.fillRect(x + 2, y + 2, brickW - 4, brickH - 4)
      }
      // Mortar lines
      cCtx.fillStyle = 'rgba(0,0,0,0.18)'
      cCtx.fillRect(0, y, size, 3)
      rCtx.fillStyle = 'rgb(245,245,245)'
      rCtx.fillRect(0, y, size, 3)
    }
  } else if (pattern === 'stone') {
    for (let i = 0; i < 900; i++) {
      const x = (i * 73) % size
      const y = (i * 41) % size
      const s = 2 + (i % 5)
      const light = i % 3 === 0
      cCtx.fillStyle = light ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.1)'
      cCtx.fillRect(x, y, s, s)

      const rv = Math.max(40, Math.min(255, roughByte + (light ? -20 : 20)))
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`
      rCtx.fillRect(x, y, s, s)
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas)
  map.wrapS = THREE.RepeatWrapping
  map.wrapT = THREE.RepeatWrapping
  map.colorSpace = THREE.SRGBColorSpace

  const roughnessMap = new THREE.CanvasTexture(roughCanvas)
  roughnessMap.wrapS = THREE.RepeatWrapping
  roughnessMap.wrapT = THREE.RepeatWrapping

  return { map, roughnessMap }
}

export const builderHelpers = {
  /**
   * Creates a centered BufferGeometry of a box with rounded/beveled edges.
   */
  roundedBox(
    width = 1,
    height = 1,
    depth = 1,
    radius = 0.05,
    smoothness = 4
  ): THREE.BufferGeometry {
    const r = Math.min(Math.max(0.002, radius), width * 0.45, height * 0.45, depth * 0.45)
    const w = Math.max(0.01, width - r * 2)
    const h = Math.max(0.01, height - r * 2)
    const d = Math.max(0.01, depth - r * 2)

    const shape = new THREE.Shape()
    const x = -w / 2
    const y = -h / 2
    const eps = 0.0001

    shape.moveTo(x, y + eps)
    shape.lineTo(x + w, y + eps)
    shape.lineTo(x + w, y + h - eps)
    shape.lineTo(x, y + h - eps)
    shape.closePath()

    const geom = new THREE.ExtrudeGeometry(shape, {
      depth: d,
      bevelEnabled: true,
      bevelSegments: Math.max(1, Math.round(smoothness)),
      steps: 1,
      bevelSize: r,
      bevelThickness: r,
      curveSegments: Math.max(1, Math.round(smoothness))
    })

    geom.center()
    geom.computeVertexNormals()
    const plain = toPlainBufferGeometry(geom)
    geom.dispose()
    return plain
  },

  /**
   * Places and rotates a cylinder mesh automatically between two 3D points.
   */
  cylinderBetween(
    pointA: THREE.Vector3 | [number, number, number],
    pointB: THREE.Vector3 | [number, number, number],
    radiusTop = 0.04,
    radiusBottom = 0.04,
    radialSegments = 16,
    material?: THREE.Material
  ): THREE.Mesh {
    const a = toVec3(pointA)
    const b = toVec3(pointB)
    const dir = new THREE.Vector3().subVectors(b, a)
    const length = Math.max(0.001, dir.length())
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5)

    const geom = new THREE.CylinderGeometry(radiusTop, radiusBottom, length, radialSegments)
    const mat =
      material ??
      new THREE.MeshStandardMaterial({
        color: '#64748b',
        roughness: 0.4,
        metalness: 0.6
      })

    const mesh = new THREE.Mesh(geom, mat)
    mesh.position.copy(mid)
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())
    mesh.castShadow = true
    mesh.receiveShadow = true
    return mesh
  },

  /**
   * Duplicates a mesh or group in a circle around the specified axis ('x' | 'y' | 'z').
   */
  radialArray(
    meshOrGroup: THREE.Object3D,
    count = 8,
    radius = 0.5,
    axis: 'x' | 'y' | 'z' = 'y'
  ): THREE.Group {
    const group = new THREE.Group()
    group.name = `${meshOrGroup.name || 'Radial'}_Array`
    const n = Math.max(1, Math.round(count))

    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2
      const clone = meshOrGroup.clone(true)
      clone.name = `${meshOrGroup.name || 'Part'}_${i + 1}`

      if (axis === 'y') {
        clone.position.set(Math.cos(angle) * radius, clone.position.y, Math.sin(angle) * radius)
        clone.rotation.y += -angle
      } else if (axis === 'x') {
        clone.position.set(clone.position.x, Math.cos(angle) * radius, Math.sin(angle) * radius)
        clone.rotation.x += angle
      } else {
        clone.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, clone.position.z)
        clone.rotation.z += angle
      }

      group.add(clone)
    }

    return group
  },

  /**
   * Mirrors a mesh or group symmetrically across X, Y, or Z without inverting face winding.
   */
  mirror(meshOrGroup: THREE.Object3D, axis: 'x' | 'y' | 'z' = 'x'): THREE.Object3D {
    const clone = meshOrGroup.clone(true)
    clone.name = `${meshOrGroup.name || 'Part'}_Mirror_${axis.toUpperCase()}`

    if (axis === 'x') {
      clone.position.x = -clone.position.x
      clone.rotation.y = -clone.rotation.y
      clone.rotation.z = -clone.rotation.z
    } else if (axis === 'y') {
      clone.position.y = -clone.position.y
      clone.rotation.x = -clone.rotation.x
      clone.rotation.z = -clone.rotation.z
    } else {
      clone.position.z = -clone.position.z
      clone.rotation.x = -clone.rotation.x
      clone.rotation.y = -clone.rotation.y
    }

    return clone
  },

  /**
   * Creates a MeshStandardMaterial with optional procedural CanvasTexture pattern & roughnessMap.
   */
  createPBRMaterial(options: CreatePBRMaterialOptions = {}): THREE.MeshStandardMaterial {
    let color = options.color ?? '#64748b'
    const metalness = Math.min(0.65, Math.max(0, options.metalness ?? 0.3))
    const roughness = options.roughness ?? 0.5
    const pattern: PBRPattern = options.pattern ?? 'none'

    // Guard against near-white bark if AI passes a white highlight color
    if (pattern === 'bark' && !options.vertexColors) {
      const c = new THREE.Color(color)
      const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
      if (lum > 0.55) {
        color = '#4a3525'
      }
    }

    const matParams: THREE.MeshStandardMaterialParameters = {
      color,
      metalness,
      roughness,
      flatShading: options.flatShading ?? false,
      vertexColors: options.vertexColors ?? false
    }

    if (options.emissive !== undefined) {
      matParams.emissive = options.emissive
      matParams.emissiveIntensity = options.emissiveIntensity ?? 1
    }

    if (pattern !== 'none') {
      const { map, roughnessMap } = createProceduralTextures(pattern, roughness)
      matParams.map = map
      matParams.roughnessMap = roughnessMap
      matParams.roughness = 1.0 // Controlled by roughnessMap
    }

    return new THREE.MeshStandardMaterial(matParams)
  },

  /**
   * Builds a LatheGeometry from a 2D profile of [radius, y] pairs.
   */
  latheProfile(
    points: Array<[number, number]>,
    segments = 12,
    flatShading = false
  ): THREE.BufferGeometry {
    const vec2 = points.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y))
    let geom: THREE.BufferGeometry = new THREE.LatheGeometry(vec2, Math.max(3, Math.round(segments)))
    if (flatShading) {
      geom = geom.toNonIndexed()
    }
    geom.computeVertexNormals()
    geom.computeBoundingBox()
    return geom
  },

  /**
   * Applies deterministic organic noise, top tapering, and twist to any BufferGeometry.
   */
  deformGeometry(
    geometry: THREE.BufferGeometry,
    options: { noise?: number; taperTop?: number; twist?: number; flatShading?: boolean } = {}
  ): THREE.BufferGeometry {
    const { noise = 0, taperTop = 0, twist = 0, flatShading = false } = options
    let geom = geometry.clone()
    geom.computeBoundingBox()
    const box = geom.boundingBox
    const minY = box ? box.min.y : -0.5
    const maxY = box ? box.max.y : 0.5
    const height = Math.max(0.001, maxY - minY)

    const pos = geom.attributes.position
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i)
      let y = pos.getY(i)
      let z = pos.getZ(i)
      const t = (y - minY) / height

      // Taper toward top
      if (taperTop !== 0) {
        const taperScale = Math.max(0.05, 1 - taperTop * t)
        x *= taperScale
        z *= taperScale
      }

      // Twist around Y
      if (twist !== 0) {
        const angle = twist * t
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        const nx = x * cos - z * sin
        const nz = x * sin + z * cos
        x = nx
        z = nz
      }

      // Deterministic position-seeded organic noise so shared seams stay watertight
      if (noise > 0) {
        const h1 = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453
        const h2 = Math.sin(x * 39.346 + y * 11.135 + z * 83.155) * 24634.6345
        const h3 = Math.sin(x * 73.156 + y * 52.235 + z * 19.731) * 19283.4712
        const n1 = (h1 - Math.floor(h1)) * 2 - 1
        const n2 = (h2 - Math.floor(h2)) * 2 - 1
        const n3 = (h3 - Math.floor(h3)) * 2 - 1
        x += n1 * noise
        y += n2 * noise * 0.6
        z += n3 * noise
      }

      pos.setXYZ(i, x, y, z)
    }

    pos.needsUpdate = true
    if (flatShading) {
      geom = geom.toNonIndexed()
    }
    geom.computeVertexNormals()
    geom.computeBoundingBox()
    return geom
  },

  /**
   * Measures bounding boxes of both objects and places topObject accurately on top of baseObject.
   */
  placeOnTop(
    baseObject: THREE.Object3D,
    topObject: THREE.Object3D,
    overlap = 0
  ): THREE.Object3D {
    if (!(baseObject instanceof THREE.Object3D) || !(topObject instanceof THREE.Object3D)) {
      throw new Error(
        'helpers.placeOnTop(base, top) krever THREE.Mesh eller THREE.Group (ikke BufferGeometry).'
      )
    }
    baseObject.updateMatrixWorld(true)
    topObject.updateMatrixWorld(true)

    const baseBox = new THREE.Box3().setFromObject(baseObject)
    const topBox = new THREE.Box3().setFromObject(topObject)
    if (baseBox.isEmpty() || topBox.isEmpty()) return topObject

    const baseCenterX = (baseBox.min.x + baseBox.max.x) / 2
    const baseCenterZ = (baseBox.min.z + baseBox.max.z) / 2
    const topCenterX = (topBox.min.x + topBox.max.x) / 2
    const topCenterZ = (topBox.min.z + topBox.max.z) / 2

    topObject.position.x += baseCenterX - topCenterX
    topObject.position.z += baseCenterZ - topCenterZ
    topObject.position.y += baseBox.max.y - topBox.min.y - overlap
    topObject.updateMatrixWorld(true)
    return topObject
  },

  /**
   * Creates an organic multi-tier foliage cluster (tree crown / bush) with color variation.
   */
  createFoliageCluster(
    radius = 0.8,
    height = 1.6,
    tiers = 3,
    color = '#2d6a4f'
  ): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Foliage_Cluster'
    const count = Math.max(1, Math.round(tiers))
    const baseCol = new THREE.Color(color)
    let prevTier: THREE.Mesh | null = null

    for (let i = 0; i < count; i++) {
      const ratio = 1 - (i / count) * 0.45
      const tierRadius = radius * ratio
      const tierHeight = (height / count) * 1.25

      const rawCone = new THREE.ConeGeometry(tierRadius, tierHeight, 7, 1)
      const geom = builderHelpers.deformGeometry(rawCone, {
        noise: tierRadius * 0.12,
        taperTop: 0.1,
        flatShading: true
      })
      rawCone.dispose()

      const tierColor = baseCol.clone().offsetHSL(0, 0.02 * i, 0.04 * i)
      const mat = new THREE.MeshStandardMaterial({
        color: tierColor,
        roughness: 0.85,
        metalness: 0.02,
        flatShading: true
      })

      const mesh = new THREE.Mesh(geom, mat)
      mesh.name = `Foliage_Tier_${i + 1}`
      mesh.rotation.y = i * 0.7
      mesh.castShadow = true
      mesh.receiveShadow = true
      group.add(mesh)

      if (prevTier) {
        builderHelpers.placeOnTop(prevTier, mesh, tierHeight * 0.35)
      }
      prevTier = mesh
    }

    return group
  },

  /**
   * Builds a smooth organic tubular BufferGeometry along a CatmullRomCurve3 with variable radii.
   */
  organicCurve(
    points: Array<[number, number, number] | THREE.Vector3>,
    radii: number[],
    radialSegments = 12
  ): THREE.BufferGeometry {
    const vecPoints = points.map(toVec3)
    if (vecPoints.length < 2) {
      return new THREE.SphereGeometry(radii[0] ?? 0.1, radialSegments, radialSegments)
    }

    const curve = new THREE.CatmullRomCurve3(vecPoints)
    const tubularSegments = Math.max(8, vecPoints.length * 4)
    const rSegs = Math.max(4, Math.round(radialSegments))

    // Curvature-weighted non-uniform sampling: keep loops at bends, fewer loops on straight stretches
    const sampleCount = 48
    const cumWeights = [0]
    const tPrev = new THREE.Vector3()
    const tCurr = new THREE.Vector3()
    for (let s = 1; s <= sampleCount; s++) {
      curve.getTangentAt((s - 1) / sampleCount, tPrev)
      curve.getTangentAt(s / sampleCount, tCurr)
      const bend = 1 - Math.max(-1, Math.min(1, tPrev.dot(tCurr)))
      cumWeights.push(cumWeights[s - 1] + 0.4 + bend * 6.0)
    }
    const totalW = cumWeights[sampleCount] || 1
    const uValues: number[] = []
    for (let i = 0; i <= tubularSegments; i++) {
      if (i === 0) {
        uValues.push(0)
        continue
      }
      if (i === tubularSegments) {
        uValues.push(1)
        continue
      }
      const targetW = (i / tubularSegments) * totalW
      let seg = 0
      while (seg < sampleCount - 1 && cumWeights[seg + 1] < targetW) seg++
      const span = Math.max(1e-6, cumWeights[seg + 1] - cumWeights[seg])
      const frac = (targetW - cumWeights[seg]) / span
      uValues.push((seg + frac) / sampleCount)
    }

    const frames = curve.computeFrenetFrames(tubularSegments, false)

    const safeRadii =
      Array.isArray(radii) && radii.length > 0 ? radii : vecPoints.map(() => 0.1)

    const getRadiusAt = (u: number): number => {
      if (safeRadii.length === 1) return Math.max(0.002, safeRadii[0])
      const scaled = u * (safeRadii.length - 1)
      const idx = Math.floor(scaled)
      const nextIdx = Math.min(safeRadii.length - 1, idx + 1)
      const frac = scaled - idx
      // Smoothstep interpolation
      const s = frac * frac * (3 - 2 * frac)
      return Math.max(0.002, safeRadii[idx] * (1 - s) + safeRadii[nextIdx] * s)
    }

    const positions: number[] = []
    const uvs: number[] = []
    const indices: number[] = []

    const P = new THREE.Vector3()
    const N = new THREE.Vector3()
    const B = new THREE.Vector3()

    for (let i = 0; i <= tubularSegments; i++) {
      const u = uValues[i]
      curve.getPointAt(u, P)
      const frameIdx = Math.min(tubularSegments, Math.round(u * tubularSegments))
      N.copy(frames.normals[frameIdx])
      B.copy(frames.binormals[frameIdx])
      const r = getRadiusAt(u)

      for (let j = 0; j <= rSegs; j++) {
        const v = (j / rSegs) * Math.PI * 2
        const sin = Math.sin(v)
        const cos = -Math.cos(v)

        const vx = P.x + r * (cos * N.x + sin * B.x)
        const vy = P.y + r * (cos * N.y + sin * B.y)
        const vz = P.z + r * (cos * N.z + sin * B.z)

        positions.push(vx, vy, vz)
        uvs.push(u, j / rSegs)
      }
    }

    const ringStride = rSegs + 1
    for (let i = 0; i < tubularSegments; i++) {
      for (let j = 0; j < rSegs; j++) {
        const a = i * ringStride + j
        const b = (i + 1) * ringStride + j
        const c = (i + 1) * ringStride + (j + 1)
        const d = i * ringStride + (j + 1)
        indices.push(a, b, d)
        indices.push(b, c, d)
      }
    }

    // Start cap
    const startCenterIdx = positions.length / 3
    curve.getPointAt(0, P)
    positions.push(P.x, P.y, P.z)
    uvs.push(0, 0.5)
    for (let j = 0; j < rSegs; j++) {
      indices.push(startCenterIdx, j + 1, j)
    }

    // End cap
    const endCenterIdx = positions.length / 3
    curve.getPointAt(1, P)
    positions.push(P.x, P.y, P.z)
    uvs.push(1, 0.5)
    const lastRingStart = tubularSegments * ringStride
    for (let j = 0; j < rSegs; j++) {
      indices.push(endCenterIdx, lastRingStart + j, lastRingStart + j + 1)
    }

    const geom = new THREE.BufferGeometry()
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geom.setIndex(indices)
    geom.computeVertexNormals()
    geom.computeBoundingBox()
    geom.computeBoundingSphere()
    return geom
  },

  /**
   * Builds a seamless tree trunk / stump with organic asymmetric buttress roots,
   * vertical bark fissures, natural lean, and an uneven broken heartwood top cap.
   */
  createRootedTrunk(options: {
    height?: number
    baseRadius?: number
    topRadius?: number
    rootCount?: number
    rootSpread?: number
    color?: string
    topColor?: string
    segments?: number
  } = {}): THREE.Group {
    const height = options.height ?? 1.8
    const baseRadius = options.baseRadius ?? 0.35
    const topRadius = options.topRadius ?? 0.22
    const rootCount = Math.max(3, Math.round(options.rootCount ?? 5))
    // Clamp rootSpread so roots form natural buttresses, never a wide flat pancake
    const rootSpread = THREE.MathUtils.clamp(
      options.rootSpread ?? baseRadius * 0.85,
      baseRadius * 0.2,
      baseRadius * 1.45
    )
    const rawBarkColor = new THREE.Color(options.color ?? '#4a3525')
    const barkLum = 0.2126 * rawBarkColor.r + 0.7152 * rawBarkColor.g + 0.0722 * rawBarkColor.b
    const safeBarkHex = barkLum > 0.55 ? '#4a3525' : `#${rawBarkColor.getHexString()}`
    const topColor = options.topColor ?? '#6b523c'
    const radialSegs = Math.max(16, Math.round(options.segments ?? 24))
    // Non-uniform height rings: denser around root bends & top rim, sparse on straight trunk
    const tValues = [0, 0.04, 0.09, 0.16, 0.25, 0.36, 0.5, 0.66, 0.82, 0.92, 1.0]
    const heightSegs = tValues.length - 1

    // Pre-generate asymmetric buttress root lobes (no starfish symmetry)
    const rootLobes = Array.from({ length: rootCount }, (_, idx) => {
      const hash1 = Math.sin(idx * 12.9898 + 1.37) * 43758.5453
      const r1 = hash1 - Math.floor(hash1)
      const hash2 = Math.sin(idx * 78.233 + 4.19) * 29341.173
      const r2 = hash2 - Math.floor(hash2)
      const hash3 = Math.sin(idx * 41.13 + 7.91) * 18423.91
      const r3 = hash3 - Math.floor(hash3)

      const baseAngle = (idx / rootCount) * Math.PI * 2 + (r1 - 0.5) * (Math.PI / rootCount) * 0.9
      return {
        angle: baseAngle,
        spread: rootSpread * (0.65 + r2 * 0.45),
        widthPower: 3.2 + r3 * 2.2, // Distinct separated buttress root lobes (no flat saucer)
        heightReach: 0.32 + r1 * 0.22,
        sCurveAmp: (r2 - 0.5) * 0.45,
        sCurveFreq: 1.5 + r3 * 1.5
      }
    })

    const positions: number[] = []
    const colors: number[] = []
    const uvs: number[] = []
    const indices: number[] = []

    // Subtle natural trunk lean/curve
    const leanX = baseRadius * 0.24
    const leanZ = -baseRadius * 0.16

    for (let iy = 0; iy <= heightSegs; iy++) {
      const t = tValues[iy]
      const yBase = t * height
      const spineX = Math.sin(t * Math.PI * 0.85) * leanX * t
      const spineZ = Math.sin(t * Math.PI * 1.1) * leanZ * t

      // Smooth trunk taper with gentle organic waist
      const trunkR = baseRadius * (1 - t) + topRadius * t + Math.sin(t * Math.PI) * baseRadius * 0.05

      for (let ix = 0; ix <= radialSegs; ix++) {
        const u = ix / radialSegs
        const angle = u * Math.PI * 2
        // Subtle organic twist along height
        const twistedAngle = angle + Math.sin(t * 1.8) * 0.18 + t * 0.12

        // Sum asymmetric rounded buttress roots with S-curve and soft ground roll-off
        let rootLobe = 0
        for (const lobe of rootLobes) {
          if (t < lobe.heightReach) {
            const localT = t / lobe.heightReach
            const flare = Math.pow(1 - localT, 1.85)
            // Round the root tip softly into y = 0 at the very bottom
            const tipRound = t < 0.06 ? Math.sin((t / 0.06) * (Math.PI * 0.5)) * 0.22 + 0.78 : 1.0
            const sCurveCenter = lobe.angle + Math.sin((1 - localT) * Math.PI * lobe.sCurveFreq) * lobe.sCurveAmp
            let delta = twistedAngle - sCurveCenter
            while (delta > Math.PI) delta -= Math.PI * 2
            while (delta < -Math.PI) delta += Math.PI * 2
            const align = Math.max(0, Math.cos(delta))
            rootLobe += Math.pow(align, lobe.widthPower) * lobe.spread * flare * tipRound
          }
        }

        // Vertical bark ridges and deep vertical fissures running top-to-bottom
        const furrowRaw =
          Math.sin(twistedAngle * 11 + Math.sin(t * 2.5) * 0.35) * 0.58 +
          Math.cos(twistedAngle * 23 - t * 0.9) * 0.42
        const furrowNorm = Math.max(-1, Math.min(1, furrowRaw))
        const barkDisplacement = furrowNorm * (baseRadius * 0.048) * (1 + (rootLobe / Math.max(0.1, baseRadius)) * 0.4)

        const r = Math.max(0.025, trunkR + rootLobe + barkDisplacement)

        // Uneven broken/splintered top rim
        const topMask = t > 0.86 ? (t - 0.86) / 0.14 : 0
        const topJitter =
          topMask > 0
            ? (Math.sin(angle * 3 + 0.7) * 0.055 + Math.cos(angle * 5 - 0.4) * 0.03) * height * topMask
            : 0
        const y = Math.max(0, yBase + topJitter)

        positions.push(spineX + Math.cos(angle) * r, y, spineZ + Math.sin(angle) * r)
        uvs.push(u * 2.5, t * 2)

        // Normalized AO/furrow multiplier (multiplied by safeBarkHex on material.color)
        let shade = furrowNorm >= 0 ? 1.0 + furrowNorm * 0.16 : 1.0 + furrowNorm * 0.45
        if (t < 0.15) {
          shade *= 1 - (1 - t / 0.15) * 0.2
        }
        shade = Math.max(0.45, Math.min(1.18, shade))
        colors.push(shade, shade, shade)
      }
    }

    const stride = radialSegs + 1
    for (let iy = 0; iy < heightSegs; iy++) {
      for (let ix = 0; ix < radialSegs; ix++) {
        const a = iy * stride + ix
        const b = (iy + 1) * stride + ix
        const c = (iy + 1) * stride + (ix + 1)
        const d = iy * stride + (ix + 1)
        indices.push(a, b, d)
        indices.push(b, c, d)
      }
    }

    // Bottom cap at y = 0
    const bottomCenter = positions.length / 3
    positions.push(0, 0, 0)
    colors.push(0.55, 0.55, 0.55)
    uvs.push(0.5, 0.5)
    for (let ix = 0; ix < radialSegs; ix++) {
      indices.push(bottomCenter, ix, ix + 1)
    }

    const trunkGeom = toPlainBufferGeometry(new THREE.BufferGeometry())
    trunkGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    trunkGeom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    trunkGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    trunkGeom.setIndex(indices)
    trunkGeom.computeVertexNormals()
    trunkGeom.computeBoundingBox()
    trunkGeom.computeBoundingSphere()

    const barkMat = builderHelpers.createPBRMaterial({
      color: safeBarkHex,
      roughness: 0.9,
      metalness: 0.0,
      pattern: 'bark',
      vertexColors: true
    })

    const trunkMesh = new THREE.Mesh(trunkGeom, barkMat)
    trunkMesh.name = 'Trunk_Body'
    trunkMesh.castShadow = true
    trunkMesh.receiveShadow = true

    // Uneven broken heartwood top cap (no hidden inner cylinder)
    const topPositions: number[] = []
    const topUvs: number[] = []
    const topIndices: number[] = []
    const topRingStart = heightSegs * stride
    const topCenterX = Math.sin(Math.PI * 0.85) * leanX
    const topCenterZ = Math.sin(Math.PI * 1.1) * leanZ

    topPositions.push(topCenterX, height * 0.96, topCenterZ)
    topUvs.push(0.5, 0.5)
    for (let ix = 0; ix <= radialSegs; ix++) {
      const idx = (topRingStart + ix) * 3
      topPositions.push(positions[idx], positions[idx + 1], positions[idx + 2])
      const ang = (ix / radialSegs) * Math.PI * 2
      topUvs.push(0.5 + Math.cos(ang) * 0.45, 0.5 + Math.sin(ang) * 0.45)
    }
    for (let ix = 1; ix <= radialSegs; ix++) {
      topIndices.push(0, ix + 1, ix)
    }

    const topGeom = toPlainBufferGeometry(new THREE.BufferGeometry())
    topGeom.setAttribute('position', new THREE.Float32BufferAttribute(topPositions, 3))
    topGeom.setAttribute('uv', new THREE.Float32BufferAttribute(topUvs, 2))
    topGeom.setIndex(topIndices)
    topGeom.computeVertexNormals()
    topGeom.computeBoundingBox()
    topGeom.computeBoundingSphere()

    const topMat = builderHelpers.createPBRMaterial({
      color: topColor,
      roughness: 0.86,
      metalness: 0.0,
      pattern: 'wood'
    })

    const topMesh = new THREE.Mesh(topGeom, topMat)
    topMesh.name = 'Trunk_Heartwood'
    topMesh.castShadow = true
    topMesh.receiveShadow = true

    const group = new THREE.Group()
    group.name = 'Rooted_Trunk'
    group.add(trunkMesh)
    group.add(topMesh)
    return group
  },

  /**
   * Adds height- and normal-based cavity/AO vertex shading to any BufferGeometry
   * (darker near ground/crevices, slightly brighter on exposed ridges).
   */
  applyCavityShading(
    geometry: THREE.BufferGeometry,
    intensity = 0.35
  ): THREE.BufferGeometry {
    const geom = toPlainBufferGeometry(geometry)
    const pos = geom.getAttribute('position')
    if (!pos) return geom
    if (!geom.getAttribute('normal')) {
      geom.computeVertexNormals()
    }
    const norm = geom.getAttribute('normal')
    geom.computeBoundingBox()
    const box = geom.boundingBox ?? new THREE.Box3()
    const heightSpan = Math.max(0.001, box.max.y - box.min.y)
    const center = box.getCenter(new THREE.Vector3())

    const existingColor = geom.getAttribute('color')
    const colors = new Float32Array(pos.count * 3)
    const clampedIntensity = Math.max(0, Math.min(0.85, intensity))

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const z = pos.getZ(i)
      const nx = norm ? norm.getX(i) : 0
      const ny = norm ? norm.getY(i) : 1
      const nz = norm ? norm.getZ(i) : 0

      const hNorm = Math.max(0, Math.min(1, (y - box.min.y) / heightSpan))
      const groundAO = hNorm < 0.2 ? 1 - (1 - hNorm / 0.2) * 0.45 * clampedIntensity : 1

      // Outward radial alignment + upward bias approximates cavity exposure
      const dx = x - center.x
      const dz = z - center.z
      const radialLen = Math.hypot(dx, dz) || 1
      const outwardDot = (dx * nx + dz * nz) / radialLen
      const exposure = 0.5 * ny + 0.5 * outwardDot
      const shade = Math.max(
        0.35,
        Math.min(1.12, groundAO * (1 + exposure * 0.22 * clampedIntensity))
      )

      const baseR = existingColor ? existingColor.getX(i) : 1
      const baseG = existingColor ? existingColor.getY(i) : 1
      const baseB = existingColor ? existingColor.getZ(i) : 1
      colors[i * 3] = Math.min(1, baseR * shade)
      colors[i * 3 + 1] = Math.min(1, baseG * shade)
      colors[i * 3 + 2] = Math.min(1, baseB * shade)
    }

    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geom
  },

  /**
   * Extrudes a 2D [x, y] profile with bevels, centers it, and returns a clean BufferGeometry.
   */
  extrudeProfile(
    points2D: Array<[number, number]>,
    depth = 0.2,
    bevelSize = 0.02
  ): THREE.BufferGeometry {
    if (!points2D || points2D.length < 3) {
      return toPlainBufferGeometry(new THREE.BoxGeometry(0.2, 0.2, depth))
    }
    const shape = new THREE.Shape()
    shape.moveTo(points2D[0][0], points2D[0][1])
    for (let i = 1; i < points2D.length; i++) {
      shape.lineTo(points2D[i][0], points2D[i][1])
    }
    shape.closePath()

    const geom = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.01, depth),
      bevelEnabled: bevelSize > 0,
      bevelThickness: bevelSize,
      bevelSize,
      bevelSegments: 3,
      curveSegments: 16
    })
    geom.center()
    geom.computeVertexNormals()
    return toPlainBufferGeometry(geom)
  }
}

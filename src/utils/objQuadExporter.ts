import * as THREE from 'three'

interface TriRecord {
  v: [number, number, number]
  vt: [number, number, number]
  vn: [number, number, number]
  normal: THREE.Vector3
  paired: boolean
}

function quantKey(x: number, y: number, z: number): string {
  return `${Math.round(x * 1e4)}_${Math.round(y * 1e4)}_${Math.round(z * 1e4)}`
}

function edgeKey(a: number, b: number): string {
  return a < b ? `${a}_${b}` : `${b}_${a}`
}

/**
 * Exports a Three.js Object3D hierarchy to Wavefront .OBJ,
 * converting coplanar triangle pairs into 4-sided quads (Blender-friendly Tris-to-Quads).
 */
export function exportGroupToQuadObjString(rootGroup: THREE.Object3D): string {
  rootGroup.updateMatrixWorld(true)

  const lines: string[] = [
    '# PromptRig3D Quad-Preserving OBJ Exporter',
    '# Coplanar triangle pairs merged into quads (Blender-friendly)'
  ]

  let vOffset = 1
  let vtOffset = 1
  let vnOffset = 1
  let meshCounter = 0

  rootGroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return
    const geom = obj.geometry as THREE.BufferGeometry
    const posAttr = geom.getAttribute('position')
    if (!posAttr || posAttr.count < 3) return

    const normAttr = geom.getAttribute('normal')
    const uvAttr = geom.getAttribute('uv')
    const indexAttr = geom.getIndex()

    const normalMatrix = new THREE.Matrix3().getNormalMatrix(obj.matrixWorld)
    const meshName = (obj.name || `Mesh_${++meshCounter}`).replace(/\s+/g, '_')
    lines.push(`o ${meshName}`)

    // Weld vertices by spatial position so shared triangle diagonals match
    const weldedVerts: THREE.Vector3[] = []
    const vertMap = new Map<string, number>()
    const origToWelded = new Int32Array(posAttr.count)
    const tmpPos = new THREE.Vector3()

    for (let i = 0; i < posAttr.count; i++) {
      tmpPos.fromBufferAttribute(posAttr, i).applyMatrix4(obj.matrixWorld)
      const key = quantKey(tmpPos.x, tmpPos.y, tmpPos.z)
      let idx = vertMap.get(key)
      if (idx === undefined) {
        idx = weldedVerts.length
        weldedVerts.push(tmpPos.clone())
        vertMap.set(key, idx)
      }
      origToWelded[i] = idx
    }

    for (const v of weldedVerts) {
      lines.push(`v ${v.x.toFixed(6)} ${v.y.toFixed(6)} ${v.z.toFixed(6)}`)
    }

    const tmpNorm = new THREE.Vector3()
    for (let i = 0; i < posAttr.count; i++) {
      if (uvAttr) {
        lines.push(`vt ${uvAttr.getX(i).toFixed(6)} ${uvAttr.getY(i).toFixed(6)}`)
      } else {
        lines.push('vt 0.000000 0.000000')
      }
      if (normAttr) {
        tmpNorm.fromBufferAttribute(normAttr, i).applyMatrix3(normalMatrix).normalize()
        lines.push(`vn ${tmpNorm.x.toFixed(6)} ${tmpNorm.y.toFixed(6)} ${tmpNorm.z.toFixed(6)}`)
      } else {
        lines.push('vn 0.000000 1.000000 0.000000')
      }
    }

    const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3)
    const tris: TriRecord[] = []
    const edgeToTris = new Map<string, number[]>()

    const getCorner = (tIdx: number) => (indexAttr ? indexAttr.getX(tIdx) : tIdx)
    const flipWinding = obj.matrixWorld.determinant() < 0

    for (let t = 0; t < triCount; t++) {
      const i0 = getCorner(t * 3)
      const i1 = getCorner(t * 3 + (flipWinding ? 2 : 1))
      const i2 = getCorner(t * 3 + (flipWinding ? 1 : 2))
      const w0 = origToWelded[i0]
      const w1 = origToWelded[i1]
      const w2 = origToWelded[i2]
      if (w0 === w1 || w1 === w2 || w0 === w2) continue

      const e1 = new THREE.Vector3().subVectors(weldedVerts[w1], weldedVerts[w0])
      const e2 = new THREE.Vector3().subVectors(weldedVerts[w2], weldedVerts[w0])
      const faceNorm = new THREE.Vector3().crossVectors(e1, e2)
      if (faceNorm.lengthSq() < 1e-12) continue
      faceNorm.normalize()

      const triIdx = tris.length
      tris.push({
        v: [w0, w1, w2],
        vt: [i0, i1, i2],
        vn: [i0, i1, i2],
        normal: faceNorm,
        paired: false
      })

      const edges: Array<[number, number]> = [
        [w0, w1],
        [w1, w2],
        [w2, w0]
      ]
      for (const [ea, eb] of edges) {
        const k = edgeKey(ea, eb)
        const list = edgeToTris.get(k)
        if (list) list.push(triIdx)
        else edgeToTris.set(k, [triIdx])
      }
    }

    const fmtCorner = (w: number, origIdx: number) =>
      `${vOffset + w}/${vtOffset + origIdx}/${vnOffset + origIdx}`

    // Merge coplanar triangle pairs sharing a diagonal edge into quads
    for (const [k, sharedTris] of edgeToTris.entries()) {
      if (sharedTris.length !== 2) continue
      const tA = tris[sharedTris[0]]
      const tB = tris[sharedTris[1]]
      if (tA.paired || tB.paired) continue

      // Must be nearly coplanar (~16 degrees max dihedral angle)
      if (tA.normal.dot(tB.normal) < 0.96) continue

      const [saStr, sbStr] = k.split('_')
      const sa = Number(saStr)
      const sb = Number(sbStr)

      // Find opposite vertex in tA and preserve tA's winding order
      const idxInA = tA.v.findIndex((vv) => vv !== sa && vv !== sb)
      const idxInB = tB.v.findIndex((vv) => vv !== sa && vv !== sb)
      if (idxInA === -1 || idxInB === -1) continue

      const a0 = tA.v[idxInA]
      const a1 = tA.v[(idxInA + 1) % 3]
      const a2 = tA.v[(idxInA + 2) % 3]
      const oppB = tB.v[idxInB]

      const origA0 = tA.vt[idxInA]
      const origA1 = tA.vt[(idxInA + 1) % 3]
      const origA2 = tA.vt[(idxInA + 2) % 3]
      const origOppB = tB.vt[idxInB]

      // Do not merge across UV seams
      if (uvAttr) {
        const findOrigInB = (weldedIdx: number): number => {
          const pos = tB.v.indexOf(weldedIdx)
          return pos >= 0 ? tB.vt[pos] : -1
        }
        const origB1 = findOrigInB(a1)
        const origB2 = findOrigInB(a2)
        if (origB1 < 0 || origB2 < 0) continue
        const uvClose = (uIdx1: number, uIdx2: number) =>
          Math.abs(uvAttr.getX(uIdx1) - uvAttr.getX(uIdx2)) <= 1e-5 &&
          Math.abs(uvAttr.getY(uIdx1) - uvAttr.getY(uIdx2)) <= 1e-5
        if (!uvClose(origA1, origB1) || !uvClose(origA2, origB2)) continue
      }

      // Check convexity of quad (a0 -> a1 -> oppB -> a2) against tA.normal
      const corners = [weldedVerts[a0], weldedVerts[a1], weldedVerts[oppB], weldedVerts[a2]]
      let convex = true
      const edgeA = new THREE.Vector3()
      const edgeB = new THREE.Vector3()
      const crossN = new THREE.Vector3()
      for (let c = 0; c < 4; c++) {
        const pPrev = corners[c]
        const pCurr = corners[(c + 1) % 4]
        const pNext = corners[(c + 2) % 4]
        edgeA.subVectors(pCurr, pPrev)
        edgeB.subVectors(pNext, pCurr)
        crossN.crossVectors(edgeA, edgeB)
        if (crossN.dot(tA.normal) <= 1e-8) {
          convex = false
          break
        }
      }
      if (!convex) continue

      // Quad order around perimeter: a0 -> a1 -> oppB -> a2
      tA.paired = true
      tB.paired = true
      lines.push(
        `f ${fmtCorner(a0, origA0)} ${fmtCorner(a1, origA1)} ${fmtCorner(oppB, origOppB)} ${fmtCorner(a2, origA2)}`
      )
    }

    // Emit remaining unpaired triangles
    for (const t of tris) {
      if (t.paired) continue
      lines.push(
        `f ${fmtCorner(t.v[0], t.vt[0])} ${fmtCorner(t.v[1], t.vt[1])} ${fmtCorner(t.v[2], t.vt[2])}`
      )
    }

    vOffset += weldedVerts.length
    vtOffset += posAttr.count
    vnOffset += posAttr.count
  })

  return lines.join('\n')
}

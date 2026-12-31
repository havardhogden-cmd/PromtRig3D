import * as THREE from 'three'

export type RigSkeletonPreset = 'standard' | 'game17'

export interface SkeletonOptimizeResult {
  applied: boolean
  originalBoneCount: number
  finalBoneCount: number
  removedBones: string[]
  extendedHands: boolean
}

/**
 * Strip common rigging prefixes (e.g. "mixamorig:", "mixamorig_", "Armature|", "Bip01_")
 * to get a normalized canonical bone name for matching.
 */
export function normalizeBoneName(name: string): string {
  return name
    .replace(/^.*[:|]/, '')
    .replace(/^mixamorig[_:\s-]*/i, '')
    .trim()
}

/**
 * Bones removed in the 17-bone Game / Crowd Humanoid preset (from 22-bone Mixamo/MIA).
 * Keeps the 15 Unity Humanoid required bones + LeftShoulder & RightShoulder = 17 bones:
 *   Hips, Spine, Head,
 *   LeftShoulder, LeftArm, LeftForeArm, LeftHand,
 *   RightShoulder, RightArm, RightForeArm, RightHand,
 *   LeftUpLeg, LeftLeg, LeftFoot,
 *   RightUpLeg, RightLeg, RightFoot
 * Also strips any finger bones if present (merging their weights into LeftHand/RightHand).
 */
const GAME17_REMOVE_EXACT = new Set<string>([
  'spine1',
  'spine2',
  'neck',
  'lefttoebase',
  'righttoebase',
  'lefttoe_end',
  'righttoe_end',
  'headtop_end'
])

const FINGER_BONE_PATTERN = /^(left|right)hand(thumb|index|middle|ring|pinky)/i

function shouldRemoveInGame17(boneName: string): boolean {
  const norm = normalizeBoneName(boneName).toLowerCase()
  if (GAME17_REMOVE_EXACT.has(norm)) return true
  if (FINGER_BONE_PATTERN.test(norm)) return true
  return false
}

function isMixamoHumanoidSkeleton(bones: THREE.Bone[]): boolean {
  const normSet = new Set(bones.map((b) => normalizeBoneName(b.name).toLowerCase()))
  return (
    normSet.has('hips') &&
    normSet.has('spine') &&
    normSet.has('head') &&
    normSet.has('leftarm') &&
    normSet.has('rightarm')
  )
}

function findNearestKeptAncestor(bone: THREE.Bone, keptSet: Set<THREE.Bone>): THREE.Bone | null {
  let cur: THREE.Object3D | null = bone.parent
  while (cur) {
    if ((cur as THREE.Bone).isBone && keptSet.has(cur as THREE.Bone)) {
      return cur as THREE.Bone
    }
    cur = cur.parent
  }
  return null
}

/**
 * Ensures finger vertices extending past the wrist are cleanly weighted to LeftHand / RightHand,
 * and extends the hand bone slightly into the palm/finger region so bone length covers the hand
 * without distorting the rest pose (boneInverses are recomputed afterwards).
 */
function extendHandsAndCoverFingers(
  root: THREE.Object3D,
  skinnedMeshes: THREE.SkinnedMesh[],
  keptBones: THREE.Bone[]
): boolean {
  root.updateMatrixWorld(true)
  const boneByNorm = new Map<string, { bone: THREE.Bone; index: number }>()
  keptBones.forEach((b, index) => {
    boneByNorm.set(normalizeBoneName(b.name).toLowerCase(), { bone: b, index })
  })

  const sides: Array<{ forearmKey: string; handKey: string }> = [
    { forearmKey: 'leftforearm', handKey: 'lefthand' },
    { forearmKey: 'rightforearm', handKey: 'righthand' }
  ]

  let anyExtended = false
  const forearmPos = new THREE.Vector3()
  const handPos = new THREE.Vector3()
  const armDir = new THREE.Vector3()
  const vWorld = new THREE.Vector3()
  const rel = new THREE.Vector3()

  for (const { forearmKey, handKey } of sides) {
    const forearmEntry = boneByNorm.get(forearmKey)
    const handEntry = boneByNorm.get(handKey)
    if (!forearmEntry || !handEntry) continue

    forearmEntry.bone.getWorldPosition(forearmPos)
    handEntry.bone.getWorldPosition(handPos)
    armDir.subVectors(handPos, forearmPos)
    const forearmLen = armDir.length()
    if (forearmLen < 1e-4) continue
    armDir.divideScalar(forearmLen)

    const maxLateralDist = forearmLen * 0.55
    const maxAllowedFingerReach = forearmLen * 0.9
    let maxFingerProj = 0

    for (const mesh of skinnedMeshes) {
      const geom = mesh.geometry
      const posAttr = geom.getAttribute('position')
      const skinIdxAttr = geom.getAttribute('skinIndex')
      const skinWtAttr = geom.getAttribute('skinWeight')
      if (!posAttr || !skinIdxAttr || !skinWtAttr) continue

      // Map keptBones index to this mesh's skeleton bone index
      const meshHandIdx = mesh.skeleton.bones.indexOf(handEntry.bone)
      const meshForearmIdx = mesh.skeleton.bones.indexOf(forearmEntry.bone)
      if (meshHandIdx < 0) continue

      let weightsModified = false
      for (let i = 0; i < posAttr.count; i++) {
        vWorld.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld)
        rel.subVectors(vWorld, handPos)
        const proj = rel.dot(armDir)
        if (proj <= 0 || proj > maxAllowedFingerReach) continue

        // Lateral distance from ray (handPos + t * armDir)
        const latSq = rel.lengthSq() - proj * proj
        if (latSq > maxLateralDist * maxLateralDist) continue

        // Check if vertex belongs to hand/forearm or is clearly beyond the wrist
        const i0 = skinIdxAttr.getX(i)
        const i1 = skinIdxAttr.getY(i)
        const i2 = skinIdxAttr.getZ(i)
        const i3 = skinIdxAttr.getW(i)
        const w0 = skinWtAttr.getX(i)
        const w1 = skinWtAttr.getY(i)
        const w2 = skinWtAttr.getZ(i)
        const w3 = skinWtAttr.getW(i)

        let handWeight = 0
        let forearmWeight = 0
        if (i0 === meshHandIdx) handWeight += w0
        if (i1 === meshHandIdx) handWeight += w1
        if (i2 === meshHandIdx) handWeight += w2
        if (i3 === meshHandIdx) handWeight += w3
        if (meshForearmIdx >= 0) {
          if (i0 === meshForearmIdx) forearmWeight += w0
          if (i1 === meshForearmIdx) forearmWeight += w1
          if (i2 === meshForearmIdx) forearmWeight += w2
          if (i3 === meshForearmIdx) forearmWeight += w3
        }

        if (handWeight + forearmWeight >= 0.25 || proj > forearmLen * 0.12) {
          if (proj > maxFingerProj) maxFingerProj = proj
          // Guarantee finger/palm vertices beyond the wrist follow the hand bone cleanly
          if (proj > forearmLen * 0.08 && handWeight < 0.99) {
            skinIdxAttr.setXYZW(i, meshHandIdx, 0, 0, 0)
            skinWtAttr.setXYZW(i, 1, 0, 0, 0)
            weightsModified = true
          }
        }
      }

      if (weightsModified) {
        skinIdxAttr.needsUpdate = true
        skinWtAttr.needsUpdate = true
      }
    }

    // Extend the hand bone outward into the palm/fingers (~65% of measured finger reach)
    if (maxFingerProj > forearmLen * 0.05 && handEntry.bone.parent) {
      const shiftWorld = armDir.clone().multiplyScalar(maxFingerProj * 0.65)
      const targetWorldPos = handPos.clone().add(shiftWorld)
      handEntry.bone.parent.updateMatrixWorld(true)
      const targetLocalPos = handEntry.bone.parent.worldToLocal(targetWorldPos)
      handEntry.bone.position.copy(targetLocalPos)
      anyExtended = true
    }
  }

  if (anyExtended) {
    root.updateMatrixWorld(true)
  }
  return anyExtended
}

/**
 * Optimizes a rigged THREE.Object3D hierarchy in-place according to the requested preset.
 * - `'standard'`: Leaves the skeleton untouched.
 * - `'game17'`: Reduces a Mixamo/MIA humanoid skeleton from 22 (or 52) bones to 17 game-ready
 *   Unity Humanoid-compatible bones by merging redundant spine/chest/neck/toe/finger weights
 *   into their kept ancestors, and extends the hand bones to cover finger vertices cleanly.
 */
export function optimizeHumanoidSkeleton(
  root: THREE.Object3D,
  preset: RigSkeletonPreset,
  animations?: THREE.AnimationClip[]
): SkeletonOptimizeResult {
  const allBones: THREE.Bone[] = []
  const skinnedMeshes: THREE.SkinnedMesh[] = []

  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) allBones.push(obj as THREE.Bone)
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) skinnedMeshes.push(obj as THREE.SkinnedMesh)
  })

  if (preset === 'standard' || allBones.length === 0 || skinnedMeshes.length === 0) {
    return {
      applied: false,
      originalBoneCount: allBones.length,
      finalBoneCount: allBones.length,
      removedBones: [],
      extendedHands: false
    }
  }

  if (!isMixamoHumanoidSkeleton(allBones)) {
    return {
      applied: false,
      originalBoneCount: allBones.length,
      finalBoneCount: allBones.length,
      removedBones: [],
      extendedHands: false
    }
  }

  root.updateMatrixWorld(true)

  const toRemove = new Set<THREE.Bone>()
  const keptBones: THREE.Bone[] = []
  for (const b of allBones) {
    if (shouldRemoveInGame17(b.name)) {
      toRemove.add(b)
    } else {
      keptBones.push(b)
    }
  }

  const keptSet = new Set<THREE.Bone>(keptBones)
  const fallbackRootBone = keptBones[0]

  // Map every original bone to its replacement kept bone
  const boneRedirect = new Map<THREE.Bone, THREE.Bone>()
  for (const b of allBones) {
    if (keptSet.has(b)) {
      boneRedirect.set(b, b)
    } else {
      const ancestor = findNearestKeptAncestor(b, keptSet) ?? fallbackRootBone
      boneRedirect.set(b, ancestor)
    }
  }

  // Reparent children of removed bones to their parent while preserving world transforms, then remove
  const removedNames: string[] = []
  for (const b of allBones) {
    if (!toRemove.has(b)) continue
    const parent = b.parent
    if (parent) {
      const children = [...b.children]
      for (const child of children) {
        parent.attach(child)
      }
      parent.remove(b)
    }
    removedNames.push(b.name)
  }

  root.updateMatrixWorld(true)

  // Rebuild each SkinnedMesh's skeleton and remap skinIndex / skinWeight attributes
  for (const mesh of skinnedMeshes) {
    const oldSkeleton = mesh.skeleton
    const oldBones = oldSkeleton.bones

    // Build ordered list of kept bones for this mesh's skeleton
    const newBones: THREE.Bone[] = []
    const newBoneToIdx = new Map<THREE.Bone, number>()
    for (const ob of oldBones) {
      if (keptSet.has(ob) && !newBoneToIdx.has(ob)) {
        newBoneToIdx.set(ob, newBones.length)
        newBones.push(ob)
      }
    }
    // Ensure any redirect target is present in newBones
    const oldIdxToNewIdx = new Int32Array(oldBones.length)
    for (let i = 0; i < oldBones.length; i++) {
      const target = boneRedirect.get(oldBones[i]) ?? newBones[0]
      let newIdx = newBoneToIdx.get(target)
      if (newIdx === undefined) {
        newIdx = newBones.length
        newBoneToIdx.set(target, newIdx)
        newBones.push(target)
      }
      oldIdxToNewIdx[i] = newIdx
    }

    const geom = mesh.geometry
    const skinIdxAttr = geom.getAttribute('skinIndex')
    const skinWtAttr = geom.getAttribute('skinWeight')

    if (skinIdxAttr && skinWtAttr) {
      const acc = new Map<number, number>()
      for (let v = 0; v < skinIdxAttr.count; v++) {
        acc.clear()
        const idxs = [
          skinIdxAttr.getX(v),
          skinIdxAttr.getY(v),
          skinIdxAttr.getZ(v),
          skinIdxAttr.getW(v)
        ]
        const wts = [
          skinWtAttr.getX(v),
          skinWtAttr.getY(v),
          skinWtAttr.getZ(v),
          skinWtAttr.getW(v)
        ]
        for (let k = 0; k < 4; k++) {
          const w = wts[k]
          if (w <= 0) continue
          const oi = idxs[k]
          const ni = oi >= 0 && oi < oldIdxToNewIdx.length ? oldIdxToNewIdx[oi] : 0
          acc.set(ni, (acc.get(ni) ?? 0) + w)
        }

        const sorted = Array.from(acc.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4)
        let sum = 0
        for (const [, w] of sorted) sum += w
        if (sum <= 1e-8) {
          skinIdxAttr.setXYZW(v, 0, 0, 0, 0)
          skinWtAttr.setXYZW(v, 1, 0, 0, 0)
        } else {
          const outIdx = [0, 0, 0, 0]
          const outWt = [0, 0, 0, 0]
          for (let k = 0; k < sorted.length; k++) {
            outIdx[k] = sorted[k][0]
            outWt[k] = sorted[k][1] / sum
          }
          skinIdxAttr.setXYZW(v, outIdx[0], outIdx[1], outIdx[2], outIdx[3])
          skinWtAttr.setXYZW(v, outWt[0], outWt[1], outWt[2], outWt[3])
        }
      }
      skinIdxAttr.needsUpdate = true
      skinWtAttr.needsUpdate = true
    }

    const newSkeleton = new THREE.Skeleton(newBones)
    mesh.bind(newSkeleton, mesh.matrixWorld)
  }

  // Extend hands to cover finger vertices cleanly, then recompute boneInverses so rest pose is exact
  const extendedHands = extendHandsAndCoverFingers(root, skinnedMeshes, keptBones)
  if (extendedHands) {
    root.updateMatrixWorld(true)
    for (const mesh of skinnedMeshes) {
      mesh.skeleton.calculateInverses()
      mesh.bind(mesh.skeleton, mesh.matrixWorld)
    }
  }

  // Strip animation tracks targeting removed bones so AnimationMixer doesn't warn
  if (animations && animations.length > 0 && removedNames.length > 0) {
    const removedNameSet = new Set(removedNames)
    for (const clip of animations) {
      clip.tracks = clip.tracks.filter((track) => {
        const dotIdx = track.name.indexOf('.')
        const targetName = dotIdx >= 0 ? track.name.slice(0, dotIdx) : track.name
        return !removedNameSet.has(targetName)
      })
    }
  }

  return {
    applied: removedNames.length > 0 || extendedHands,
    originalBoneCount: allBones.length,
    finalBoneCount: keptBones.length,
    removedBones: removedNames,
    extendedHands
  }
}

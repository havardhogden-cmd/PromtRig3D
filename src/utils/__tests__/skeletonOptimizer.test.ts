import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { normalizeBoneName, optimizeHumanoidSkeleton } from '../skeletonOptimizer'

function buildMockMixamo22Rig(): {
  root: THREE.Group
  mesh: THREE.SkinnedMesh
  bones: Record<string, THREE.Bone>
} {
  const root = new THREE.Group()
  const bones: Record<string, THREE.Bone> = {}

  const addBone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => {
    const b = new THREE.Bone()
    b.name = `mixamorig:${name}`
    b.position.set(x, y, z)
    parent.add(b)
    bones[name] = b
    return b
  }

  // 22-bone Mixamo/MIA hierarchy (positions are relative to parent)
  const hips = addBone('Hips', root, 0, 1.0, 0)
  const spine = addBone('Spine', hips, 0, 0.15, 0)
  const spine1 = addBone('Spine1', spine, 0, 0.15, 0)
  const spine2 = addBone('Spine2', spine1, 0, 0.15, 0)
  const neck = addBone('Neck', spine2, 0, 0.12, 0)
  addBone('Head', neck, 0, 0.1, 0)

  const lShoulder = addBone('LeftShoulder', spine2, 0.1, 0.05, 0)
  const lArm = addBone('LeftArm', lShoulder, 0.12, 0, 0)
  const lForeArm = addBone('LeftForeArm', lArm, 0.25, 0, 0)
  addBone('LeftHand', lForeArm, 0.25, 0, 0)

  const rShoulder = addBone('RightShoulder', spine2, -0.1, 0.05, 0)
  const rArm = addBone('RightArm', rShoulder, -0.12, 0, 0)
  const rForeArm = addBone('RightForeArm', rArm, -0.25, 0, 0)
  addBone('RightHand', rForeArm, -0.25, 0, 0)

  const lUpLeg = addBone('LeftUpLeg', hips, 0.1, -0.05, 0)
  const lLeg = addBone('LeftLeg', lUpLeg, 0, -0.45, 0)
  const lFoot = addBone('LeftFoot', lLeg, 0, -0.45, 0)
  addBone('LeftToeBase', lFoot, 0, -0.05, 0.12)

  const rUpLeg = addBone('RightUpLeg', hips, -0.1, -0.05, 0)
  const rLeg = addBone('RightLeg', rUpLeg, 0, -0.45, 0)
  const rFoot = addBone('RightFoot', rLeg, 0, -0.45, 0)
  addBone('RightToeBase', rFoot, 0, -0.05, 0.12)

  const boneList = Object.values(bones)
  const idx = (name: string) => boneList.indexOf(bones[name])

  // Vertices: torso (Spine1+Spine2), neck, left fingertip (past wrist at x=0.88), right fingertip (-0.88), left toe
  const positions = new Float32Array([
    0, 1.35, 0, // v0: torso weighted to Spine1 + Spine2
    0, 1.55, 0, // v1: neck weighted to Neck + Head
    0.88, 1.5, 0, // v2: left fingertip beyond LeftHand (x=0.72), initially noisy weight
    -0.88, 1.5, 0, // v3: right fingertip beyond RightHand (x=-0.72)
    0.1, 0.0, 0.12 // v4: left toe weighted to LeftToeBase
  ])

  const skinIndices = new Uint16Array([
    idx('Spine1'), idx('Spine2'), 0, 0,
    idx('Neck'), idx('Head'), 0, 0,
    idx('LeftHand'), idx('LeftForeArm'), 0, 0,
    idx('RightHand'), idx('RightForeArm'), 0, 0,
    idx('LeftToeBase'), idx('LeftFoot'), 0, 0
  ])
  const skinWeights = new Float32Array([
    0.4, 0.6, 0, 0,
    0.5, 0.5, 0, 0,
    0.5, 0.5, 0, 0,
    0.6, 0.4, 0, 0,
    0.7, 0.3, 0, 0
  ])

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4))
  geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4))

  const mesh = new THREE.SkinnedMesh(geom, new THREE.MeshStandardMaterial())
  root.add(mesh)
  root.updateMatrixWorld(true)

  const skeleton = new THREE.Skeleton(boneList)
  mesh.bind(skeleton, mesh.matrixWorld)

  return { root, mesh, bones }
}

describe('skeletonOptimizer', () => {
  it('normalizes Mixamo and prefixed bone names', () => {
    expect(normalizeBoneName('mixamorig:LeftHand')).toBe('LeftHand')
    expect(normalizeBoneName('mixamorig_Spine2')).toBe('Spine2')
    expect(normalizeBoneName('Armature|Hips')).toBe('Hips')
  })

  it('leaves skeleton untouched when preset is standard', () => {
    const { root } = buildMockMixamo22Rig()
    const res = optimizeHumanoidSkeleton(root, 'standard')
    expect(res.applied).toBe(false)
    expect(res.originalBoneCount).toBe(22)
    expect(res.finalBoneCount).toBe(22)
  })

  it('reduces 22-bone Mixamo rig to 17 Unity Humanoid bones, merges weights, and extends hands', () => {
    const { root, mesh, bones } = buildMockMixamo22Rig()
    const headWorldBefore = new THREE.Vector3()
    bones.Head.getWorldPosition(headWorldBefore)
    const leftHandWorldBefore = new THREE.Vector3()
    bones.LeftHand.getWorldPosition(leftHandWorldBefore)

    const res = optimizeHumanoidSkeleton(root, 'game17')
    expect(res.applied).toBe(true)
    expect(res.originalBoneCount).toBe(22)
    expect(res.finalBoneCount).toBe(17)
    expect(res.removedBones).toHaveLength(5)
    expect(res.extendedHands).toBe(true)
    expect(mesh.skeleton.bones).toHaveLength(17)

    // Head world position must be preserved after reparenting under Spine
    const headWorldAfter = new THREE.Vector3()
    bones.Head.getWorldPosition(headWorldAfter)
    expect(headWorldAfter.distanceTo(headWorldBefore)).toBeLessThan(1e-4)

    // LeftHand must extend outward toward the fingertip (+X)
    const leftHandWorldAfter = new THREE.Vector3()
    bones.LeftHand.getWorldPosition(leftHandWorldAfter)
    expect(leftHandWorldAfter.x).toBeGreaterThan(leftHandWorldBefore.x + 0.05)

    // v0 (was Spine1 0.4 + Spine2 0.6) must now be 100% Spine
    const spineIdx = mesh.skeleton.bones.indexOf(bones.Spine)
    const skinIdx = mesh.geometry.getAttribute('skinIndex')
    const skinWt = mesh.geometry.getAttribute('skinWeight')
    expect(skinIdx.getX(0)).toBe(spineIdx)
    expect(skinWt.getX(0)).toBeCloseTo(1.0, 5)

    // v2 (left fingertip) must be 100% LeftHand
    const leftHandIdx = mesh.skeleton.bones.indexOf(bones.LeftHand)
    expect(skinIdx.getX(2)).toBe(leftHandIdx)
    expect(skinWt.getX(2)).toBeCloseTo(1.0, 5)

    // v4 (left toe, was LeftToeBase 0.7 + LeftFoot 0.3) must now be 100% LeftFoot
    const leftFootIdx = mesh.skeleton.bones.indexOf(bones.LeftFoot)
    expect(skinIdx.getX(4)).toBe(leftFootIdx)
    expect(skinWt.getX(4)).toBeCloseTo(1.0, 5)

    // Rest-pose inverse bind matrices must match current bone world matrices (zero distortion)
    root.updateMatrixWorld(true)
    const product = new THREE.Matrix4()
    for (let i = 0; i < mesh.skeleton.bones.length; i++) {
      product.multiplyMatrices(mesh.skeleton.bones[i].matrixWorld, mesh.skeleton.boneInverses[i])
      expect(product.elements[0]).toBeCloseTo(1, 4)
      expect(product.elements[5]).toBeCloseTo(1, 4)
      expect(product.elements[10]).toBeCloseTo(1, 4)
      expect(product.elements[15]).toBeCloseTo(1, 4)
      expect(product.elements[12]).toBeCloseTo(0, 4)
      expect(product.elements[13]).toBeCloseTo(0, 4)
      expect(product.elements[14]).toBeCloseTo(0, 4)
    }
  })
})

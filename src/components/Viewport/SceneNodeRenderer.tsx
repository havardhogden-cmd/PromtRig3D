import React, { useCallback, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { ThreeEvent, useFrame } from '@react-three/fiber'
import { useEditorStore } from '../../store/useEditorStore'
import { createPrimitiveGeometry } from '../../utils/builderRunner'
import { registerSceneObject } from '../../utils/sceneRegistry'
import { getExternalGeometry, getRiggedScene } from '../../utils/glbImporter'

const geometryLoader = new THREE.BufferGeometryLoader()

interface SceneNodeRendererProps {
  nodeId: string
}

export const SceneNodeRenderer: React.FC<SceneNodeRendererProps> = ({ nodeId }) => {
  const node = useEditorStore((s) => s.nodes[nodeId])
  const allNodes = useEditorStore((s) => s.nodes)
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const wireframe = useEditorStore((s) => s.wireframe)
  const shadingMode = useEditorStore((s) => s.shadingMode)
  const showSkeleton = useEditorStore((s) => s.showSkeleton)
  const activeAnimationIndex = useEditorStore((s) => s.activeAnimationIndex)
  const isAnimationPlaying = useEditorStore((s) => s.isAnimationPlaying)
  const animationSpeed = useEditorStore((s) => s.animationSpeed)
  const animationSeekTime = useEditorStore((s) =>
    s.nodes[nodeId]?.riggedSceneId ? s.animationSeekTime : null
  )
  const setAnimationProgress = useEditorStore((s) => s.setAnimationProgress)
  const selectNode = useEditorStore((s) => s.selectNode)

  const objectRef = useRef<THREE.Object3D | null>(null)
  const mixerRef = useRef<THREE.AnimationMixer | null>(null)
  const activeActionRef = useRef<THREE.AnimationAction | null>(null)
  const setObjectRef = useCallback(
    (el: THREE.Object3D | null) => {
      objectRef.current = el
      registerSceneObject(nodeId, el)
    },
    [nodeId]
  )

  const lastProgressSentRef = useRef<number>(0)
  const riggedEntry = useMemo(() => {
    return node?.riggedSceneId ? getRiggedScene(node.riggedSceneId) : undefined
  }, [node?.riggedSceneId])

  const skeletonHelper = useMemo(() => {
    if (!riggedEntry || !showSkeleton || riggedEntry.boneCount <= 0) return null
    const helper = new THREE.SkeletonHelper(riggedEntry.scene)
    const mat = helper.material as THREE.LineBasicMaterial
    if (mat) {
      mat.depthTest = false
      mat.transparent = true
      mat.opacity = 0.85
    }
    helper.renderOrder = 999
    return helper
  }, [riggedEntry, showSkeleton])

  useEffect(() => {
    return () => {
      skeletonHelper?.dispose()
    }
  }, [skeletonHelper])

  // Apply viewport shading mode non-destructively to rigged meshes (preserving originalMaterials for export)
  useEffect(() => {
    if (!riggedEntry) return
    const tempOverrides: THREE.Material[] = []

    riggedEntry.scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return
      if (!obj.userData.originalMaterials) {
        const raw = Array.isArray(obj.material) ? obj.material : [obj.material]
        obj.userData.originalMaterials = raw
      }
      const originals = obj.userData.originalMaterials as THREE.Material[]
      const wasArray = Array.isArray(obj.material)

      if (shadingMode === 'pbr' || shadingMode === 'wireframe') {
        const nextMats = originals.map((orig) => {
          if ('wireframe' in orig) {
            (orig as THREE.MeshStandardMaterial).wireframe = wireframe
          }
          return orig
        })
        obj.material = wasArray ? nextMats : nextMats[0]
      } else {
        const nextMats = originals.map((orig) => {
          const std = orig instanceof THREE.MeshStandardMaterial ? orig : null
          let override: THREE.Material
          if (shadingMode === 'clay') {
            override = new THREE.MeshStandardMaterial({
              color: '#cbd5e1',
              normalMap: std?.normalMap ?? null,
              roughness: 0.55,
              metalness: 0.05,
              flatShading: std?.flatShading ?? false,
              side: THREE.DoubleSide
            })
          } else if (shadingMode === 'albedo') {
            override = new THREE.MeshBasicMaterial({
              color: std?.map ? '#ffffff' : (std?.color?.clone() ?? new THREE.Color('#cbd5e1')),
              map: std?.map ?? null,
              side: THREE.DoubleSide
            })
          } else {
            override = new THREE.MeshNormalMaterial({
              flatShading: std?.flatShading ?? false,
              side: THREE.DoubleSide
            })
          }
          tempOverrides.push(override)
          return override
        })
        obj.material = wasArray ? nextMats : nextMats[0]
      }
    })

    return () => {
      riggedEntry.scene.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || !obj.userData.originalMaterials) return
        const originals = obj.userData.originalMaterials as THREE.Material[]
        for (const orig of originals) {
          if ('wireframe' in orig) {
            (orig as THREE.MeshStandardMaterial).wireframe = false
          }
        }
        obj.material = originals.length === 1 ? originals[0] : originals
      })
      for (const m of tempOverrides) {
        m.dispose()
      }
    }
  }, [riggedEntry, shadingMode, wireframe])

  // Sync node.material edits (and Undo/Redo) onto rigged originalMaterials only (never temporary Clay overrides)
  useEffect(() => {
    if (!riggedEntry || !node?.material) return
    const mProps = node.material
    riggedEntry.scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return
      const origMats = obj.userData.originalMaterials as THREE.Material[] | undefined
      const targets =
        Array.isArray(origMats) && origMats.length > 0
          ? origMats
          : Array.isArray(obj.material)
            ? obj.material
            : [obj.material]
      for (const m of targets) {
        if (!(m instanceof THREE.MeshStandardMaterial)) continue
        m.color.set(mProps.color)
        m.roughness = mProps.roughness
        m.metalness = mProps.metalness
        m.emissive.set(mProps.emissive)
        m.emissiveIntensity = mProps.emissiveIntensity
        if (m.flatShading !== mProps.flatShading) {
          m.flatShading = mProps.flatShading
          m.needsUpdate = true
        }
      }
    })
  }, [
    riggedEntry,
    node?.material?.color,
    node?.material?.roughness,
    node?.material?.metalness,
    node?.material?.emissive,
    node?.material?.emissiveIntensity,
    node?.material?.flatShading
  ])

  // Setup AnimationMixer for rigged GLB clips
  useEffect(() => {
    if (!riggedEntry || riggedEntry.animations.length === 0) {
      mixerRef.current?.stopAllAction()
      mixerRef.current = null
      activeActionRef.current = null
      return
    }
    const mixer = new THREE.AnimationMixer(riggedEntry.scene)
    mixerRef.current = mixer
    const idx = Math.max(0, Math.min(activeAnimationIndex, riggedEntry.animations.length - 1))
    const clip = riggedEntry.animations[idx]
    const action = mixer.clipAction(clip)
    action.reset().play()
    action.paused = !isAnimationPlaying
    action.timeScale = animationSpeed
    mixer.update(0)
    activeActionRef.current = action
    return () => {
      mixer.stopAllAction()
      mixer.uncacheRoot(riggedEntry.scene)
      mixerRef.current = null
      activeActionRef.current = null
    }
  }, [riggedEntry, activeAnimationIndex])

  useEffect(() => {
    if (activeActionRef.current) {
      activeActionRef.current.paused = !isAnimationPlaying
    }
  }, [isAnimationPlaying])

  useEffect(() => {
    if (activeActionRef.current) {
      activeActionRef.current.timeScale = animationSpeed
    }
  }, [animationSpeed])

  useEffect(() => {
    if (!animationSeekTime || !activeActionRef.current || !mixerRef.current) return
    const dur = activeActionRef.current.getClip().duration
    const clampedTime = dur > 1e-3 ? Math.max(0, Math.min(animationSeekTime.time, dur - 1e-4)) : 0
    activeActionRef.current.time = clampedTime
    mixerRef.current.update(0)
    setAnimationProgress(dur > 0 ? Math.min(1, Math.max(0, animationSeekTime.time / dur)) : 0)
  }, [animationSeekTime, setAnimationProgress])

  useFrame((_, delta) => {
    const mixer = mixerRef.current
    const action = activeActionRef.current
    if (!mixer || !action || action.paused) return
    mixer.update(Math.min(delta, 0.1))
    const now = performance.now()
    if (now - lastProgressSentRef.current > 120) {
      lastProgressSentRef.current = now
      const dur = action.getClip().duration
      if (dur > 0) {
        setAnimationProgress((action.time % dur) / dur)
      }
    }
  })

  useEffect(() => {
    registerSceneObject(nodeId, objectRef.current)
    return () => {
      registerSceneObject(nodeId, null)
    }
  }, [nodeId, node?.kind])

  const childIds = useMemo(() => {
    return Object.values(allNodes)
      .filter((n) => n.parentId === nodeId)
      .map((n) => n.id)
  }, [allNodes, nodeId])

  const geometry = useMemo(() => {
    if (!node) return null
    if (node.kind === 'primitive' && node.primitiveType) {
      return createPrimitiveGeometry(node.primitiveType)
    }
    if (node.externalGeometryId) {
      const cached = getExternalGeometry(node.externalGeometryId)
      if (cached) return cached
    }
    if (node.serializedGeometry) {
      try {
        return geometryLoader.parse(node.serializedGeometry)
      } catch {
        return new THREE.BoxGeometry(0.5, 0.5, 0.5)
      }
    }
    return null
  }, [node?.kind, node?.primitiveType, node?.externalGeometryId, node?.serializedGeometry])

  useEffect(() => {
    return () => {
      if (geometry && !node?.externalGeometryId) {
        geometry.dispose()
      }
    }
  }, [geometry, node?.externalGeometryId])

  const loadTex = (url: string | undefined, srgb: boolean, flipY: boolean | undefined) => {
    if (!url) return null
    const tex = new THREE.TextureLoader().load(url)
    tex.flipY = flipY ?? true
    tex.wrapS = flipY === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping
    tex.wrapT = flipY === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
    tex.needsUpdate = true
    return tex
  }

  const matFlipY = node?.material?.flipY
  const colorUrl = node?.material?.mapDataUrl
  const roughUrl = node?.material?.roughnessMapDataUrl
  const metalUrl = node?.material?.metalnessMapDataUrl
  const normalUrl = node?.material?.normalMapDataUrl
  const aoUrl = node?.material?.aoMapDataUrl

  const textures = useMemo(() => {
    const dataCache = new Map<string, THREE.Texture>()
    const getLinearTex = (url: string | undefined) => {
      if (!url) return null
      const existing = dataCache.get(url)
      if (existing) return existing
      const tex = loadTex(url, false, matFlipY)
      if (tex) dataCache.set(url, tex)
      return tex
    }

    const colorMap = loadTex(colorUrl, true, matFlipY)
    const roughnessMap = getLinearTex(roughUrl)
    const metalnessMap = getLinearTex(metalUrl)
    const normalMap = getLinearTex(normalUrl)
    const aoMap = getLinearTex(aoUrl)
    if (aoMap) aoMap.channel = 0

    const unique = new Set<THREE.Texture>()
    for (const tex of [colorMap, roughnessMap, metalnessMap, normalMap, aoMap]) {
      if (tex) unique.add(tex)
    }

    return { colorMap, roughnessMap, metalnessMap, normalMap, aoMap, unique }
  }, [colorUrl, roughUrl, metalUrl, normalUrl, aoUrl, matFlipY])

  useEffect(() => {
    return () => {
      for (const tex of textures.unique) {
        tex.dispose()
      }
    }
  }, [textures])

  const { colorMap, roughnessMap, metalnessMap, normalMap, aoMap } = textures

  if (!node) return null

  const isSelected = selectedIds.includes(nodeId)

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    if (node.locked) return
    const multi = e.ctrlKey || e.metaKey || e.shiftKey
    selectNode(nodeId, multi)
  }

  if (node.kind === 'group') {
    return (
      <group
        ref={setObjectRef}
        name={node.name}
        visible={node.visible}
        position={node.position}
        rotation={node.rotation}
        scale={node.scale}
      >
        {childIds.map((cid) => (
          <SceneNodeRenderer key={cid} nodeId={cid} />
        ))}
      </group>
    )
  }

  if (riggedEntry) {
    return (
      <group
        ref={setObjectRef}
        name={node.name}
        visible={node.visible}
        position={node.position}
        rotation={node.rotation}
        scale={node.scale}
        onPointerDown={handlePointerDown}
      >
        <primitive object={riggedEntry.scene} />
        {skeletonHelper && <primitive object={skeletonHelper} />}
        {childIds.map((cid) => (
          <SceneNodeRenderer key={cid} nodeId={cid} />
        ))}
      </group>
    )
  }

  if (!geometry) return null

  const mat = node.material ?? {
    color: '#64748b',
    roughness: 0.45,
    metalness: 0.35,
    emissive: '#000000',
    emissiveIntensity: 0,
    flatShading: false
  }

  const hasVertexColors = Boolean(geometry.getAttribute('color'))

  return (
    <mesh
      ref={setObjectRef}
      name={node.name}
      visible={node.visible}
      position={node.position}
      rotation={node.rotation}
      scale={node.scale}
      castShadow
      receiveShadow
      userData={{
        nodeId,
        pbrTextures: {
          map: colorMap,
          roughnessMap,
          metalnessMap,
          normalMap,
          aoMap
        }
      }}
      onPointerDown={handlePointerDown}
    >
      <primitive object={geometry} attach="geometry" />
      {shadingMode === 'clay' ? (
        <meshStandardMaterial
          key={`clay-${mat.flatShading}-${Boolean(normalMap)}-${Boolean(node.externalGeometryId)}`}
          color="#cbd5e1"
          normalMap={normalMap}
          roughness={0.55}
          metalness={0.05}
          emissive={isSelected ? '#0ea5e9' : '#000000'}
          emissiveIntensity={isSelected ? 0.14 : 0}
          flatShading={mat.flatShading}
          side={node.externalGeometryId ? THREE.DoubleSide : THREE.FrontSide}
        />
      ) : shadingMode === 'albedo' ? (
        <meshBasicMaterial
          key={`albedo-${Boolean(colorMap)}-${hasVertexColors}-${Boolean(node.externalGeometryId)}`}
          color={colorMap ? '#ffffff' : mat.color}
          map={colorMap}
          vertexColors={hasVertexColors && !colorMap}
          side={node.externalGeometryId ? THREE.DoubleSide : THREE.FrontSide}
        />
      ) : shadingMode === 'normal' ? (
        <meshNormalMaterial
          key={`normal-${mat.flatShading}-${Boolean(node.externalGeometryId)}`}
          flatShading={mat.flatShading}
          side={node.externalGeometryId ? THREE.DoubleSide : THREE.FrontSide}
        />
      ) : (
        <meshStandardMaterial
          key={`pbr-${mat.flatShading}-${Boolean(colorMap)}-${Boolean(roughnessMap)}-${Boolean(metalnessMap)}-${Boolean(normalMap)}-${Boolean(aoMap)}-${hasVertexColors}-${Boolean(node.externalGeometryId)}`}
          color={mat.color}
          map={colorMap}
          roughnessMap={roughnessMap}
          metalnessMap={metalnessMap}
          normalMap={normalMap}
          aoMap={aoMap}
          aoMapIntensity={aoMap ? 0.85 : 0}
          roughness={mat.roughness}
          metalness={mat.metalness}
          emissive={isSelected ? '#0ea5e9' : mat.emissive}
          emissiveIntensity={isSelected ? Math.max(mat.emissiveIntensity, 0.18) : mat.emissiveIntensity}
          flatShading={mat.flatShading}
          vertexColors={hasVertexColors && !colorMap}
          side={node.externalGeometryId ? THREE.DoubleSide : THREE.FrontSide}
          wireframe={wireframe}
        />
      )}
      {childIds.map((cid) => (
        <SceneNodeRenderer key={cid} nodeId={cid} />
      ))}
    </mesh>
  )
}

import React, { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { ThreeEvent } from '@react-three/fiber'
import { useEditorStore } from '../../store/useEditorStore'
import { createPrimitiveGeometry } from '../../utils/builderRunner'
import { registerSceneObject } from '../../utils/sceneRegistry'
import { getExternalGeometry } from '../../utils/glbImporter'

const geometryLoader = new THREE.BufferGeometryLoader()

interface SceneNodeRendererProps {
  nodeId: string
}

export const SceneNodeRenderer: React.FC<SceneNodeRendererProps> = ({ nodeId }) => {
  const node = useEditorStore((s) => s.nodes[nodeId])
  const allNodes = useEditorStore((s) => s.nodes)
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const wireframe = useEditorStore((s) => s.wireframe)
  const selectNode = useEditorStore((s) => s.selectNode)

  const objectRef = useRef<THREE.Object3D | null>(null)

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

  const isHeavyMesh = useMemo(() => {
    if (!geometry) return false
    const triCount = geometry.index
      ? geometry.index.count / 3
      : (geometry.attributes.position?.count ?? 0) / 3
    return triCount > 40000
  }, [geometry])

  const edgesGeometry = useMemo(() => {
    if (!wireframe || !geometry || isHeavyMesh) return null
    return new THREE.EdgesGeometry(geometry, 12)
  }, [wireframe, geometry, isHeavyMesh])

  useEffect(() => {
    return () => {
      edgesGeometry?.dispose()
    }
  }, [edgesGeometry])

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
        ref={(el) => {
          objectRef.current = el
          registerSceneObject(nodeId, el)
        }}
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
      ref={(el) => {
        objectRef.current = el
        registerSceneObject(nodeId, el)
      }}
      name={node.name}
      visible={node.visible}
      position={node.position}
      rotation={node.rotation}
      scale={node.scale}
      castShadow
      receiveShadow
      onPointerDown={handlePointerDown}
    >
      <primitive object={geometry} attach="geometry" />
      <meshStandardMaterial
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
        wireframe={wireframe && isHeavyMesh}
        transparent={wireframe && !isHeavyMesh}
        opacity={wireframe && !isHeavyMesh ? 0 : 1}
        depthWrite={!wireframe || isHeavyMesh}
      />
      {edgesGeometry && (
        <lineSegments geometry={edgesGeometry} raycast={() => null} scale={1.001}>
          <lineBasicMaterial color={isSelected ? '#38bdf8' : '#e2e8f0'} />
        </lineSegments>
      )}
      {childIds.map((cid) => (
        <SceneNodeRenderer key={cid} nodeId={cid} />
      ))}
    </mesh>
  )
}

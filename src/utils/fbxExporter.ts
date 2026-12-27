import * as THREE from 'three'

const RAD_TO_DEG = 180 / Math.PI

function sanitizeFbxName(name: string): string {
  return (name || 'Object').replace(/["\r\n]/g, '_')
}

function fmt(n: number): string {
  if (Math.abs(n) < 1e-6) return '0'
  return Number(n.toFixed(6)).toString()
}

/**
 * Exports a THREE.Group / THREE.Object3D to a self-contained ASCII FBX 7.4 string
 * with UnitScaleFactor = 100.0 (1 Three.js unit = 1 meter = 100 cm in Blender).
 */
export function exportGroupToFbxString(root: THREE.Object3D): string {
  root.updateMatrixWorld(true)

  let nextId = 1000000
  const allocId = () => ++nextId

  interface MeshEntry {
    geomId: number
    modelId: number
    matId: number
    parentModelId: number
    name: string
    matName: string
    position: [number, number, number]
    rotationDeg: [number, number, number]
    scale: [number, number, number]
    vertices: number[]
    polygonVertexIndex: number[]
    normals: number[]
    uvs: number[]
    diffuse: [number, number, number]
    shininess: number
  }

  const meshes: MeshEntry[] = []

  const collect = (obj: THREE.Object3D, parentModelId: number) => {
    if (obj instanceof THREE.Mesh && obj.geometry) {
      const geom = obj.geometry.clone()
      if (!geom.attributes.normal) {
        geom.computeVertexNormals()
      }

      const posAttr = geom.attributes.position
      if (!posAttr || posAttr.count < 3) {
        geom.dispose()
        for (const child of obj.children) {
          collect(child, parentModelId)
        }
        return
      }
      const normAttr = geom.attributes.normal
      const uvAttr = geom.attributes.uv
      const indexAttr = geom.index

      const vertices: number[] = []
      const normals: number[] = []
      const uvs: number[] = []

      for (let i = 0; i < posAttr.count; i++) {
        vertices.push(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i))
        if (normAttr) {
          normals.push(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i))
        } else {
          normals.push(0, 1, 0)
        }
        if (uvAttr) {
          uvs.push(uvAttr.getX(i), uvAttr.getY(i))
        } else {
          uvs.push(0, 0)
        }
      }

      const polygonVertexIndex: number[] = []
      if (indexAttr) {
        for (let i = 0; i + 2 < indexAttr.count; i += 3) {
          const i0 = indexAttr.getX(i)
          const i1 = indexAttr.getX(i + 1)
          const i2 = indexAttr.getX(i + 2)
          // FBX encodes the last vertex of each polygon as -(index + 1)
          polygonVertexIndex.push(i0, i1, -i2 - 1)
        }
      } else {
        for (let i = 0; i + 2 < posAttr.count; i += 3) {
          polygonVertexIndex.push(i, i + 1, -(i + 2) - 1)
        }
      }

      const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material
      const stdMat = rawMat instanceof THREE.MeshStandardMaterial ? rawMat : null
      const diffuseColor = stdMat
        ? stdMat.color
        : rawMat && 'color' in rawMat && (rawMat as THREE.MeshBasicMaterial).color instanceof THREE.Color
          ? (rawMat as THREE.MeshBasicMaterial).color
          : new THREE.Color('#64748b')
      const roughnessVal = stdMat ? stdMat.roughness : 0.5

      const pos = new THREE.Vector3()
      const quat = new THREE.Quaternion()
      const scl = new THREE.Vector3()
      if (parentModelId === 0) {
        obj.matrixWorld.decompose(pos, quat, scl)
      } else {
        pos.copy(obj.position)
        quat.copy(obj.quaternion)
        scl.copy(obj.scale)
      }
      const euler = new THREE.Euler().setFromQuaternion(quat, 'XYZ')

      const modelId = allocId()
      meshes.push({
        geomId: allocId(),
        modelId,
        matId: allocId(),
        parentModelId,
        name: sanitizeFbxName(obj.name || `Mesh_${meshes.length + 1}`),
        matName: sanitizeFbxName(`${obj.name || 'Mat'}_Material`),
        position: [pos.x, pos.y, pos.z],
        rotationDeg: [
          euler.x * RAD_TO_DEG,
          euler.y * RAD_TO_DEG,
          euler.z * RAD_TO_DEG
        ],
        scale: [scl.x, scl.y, scl.z],
        vertices,
        polygonVertexIndex,
        normals,
        uvs,
        diffuse: [diffuseColor.r, diffuseColor.g, diffuseColor.b],
        shininess: Math.max(2, Math.round((1 - roughnessVal) * 64))
      })

      geom.dispose()
      for (const child of obj.children) {
        collect(child, modelId)
      }
      return
    }

    for (const child of obj.children) {
      collect(child, parentModelId)
    }
  }

  collect(root, 0)

  const lines: string[] = []
  lines.push('; FBX 7.4.0 project file')
  lines.push('; Exported by PromptRig3D')
  lines.push('; ----------------------------------------------------')
  lines.push('')
  lines.push('FBXHeaderExtension:  {')
  lines.push('\tFBXHeaderVersion: 1003')
  lines.push('\tFBXVersion: 7400')
  lines.push('\tCreator: "PromptRig3D ASCII FBX Exporter"')
  lines.push('}')
  lines.push('')
  lines.push('GlobalSettings:  {')
  lines.push('\tVersion: 1000')
  lines.push('\tProperties70:  {')
  lines.push('\t\tP: "UpAxis", "int", "Integer", "",1')
  lines.push('\t\tP: "UpAxisSign", "int", "Integer", "",1')
  lines.push('\t\tP: "FrontAxis", "int", "Integer", "",2')
  lines.push('\t\tP: "FrontAxisSign", "int", "Integer", "",1')
  lines.push('\t\tP: "CoordAxis", "int", "Integer", "",0')
  lines.push('\t\tP: "CoordAxisSign", "int", "Integer", "",1')
  lines.push('\t\tP: "UnitScaleFactor", "double", "Number", "",100')
  lines.push('\t\tP: "OriginalUnitScaleFactor", "double", "Number", "",100')
  lines.push('\t}')
  lines.push('}')
  lines.push('')
  lines.push('Definitions:  {')
  lines.push('\tVersion: 100')
  lines.push(`\tCount: ${meshes.length * 3 + 1}`)
  lines.push('\tObjectType: "GlobalSettings" { Count: 1 }')
  lines.push(`\tObjectType: "Geometry" { Count: ${meshes.length} }`)
  lines.push(`\tObjectType: "Model" { Count: ${meshes.length} }`)
  lines.push(`\tObjectType: "Material" { Count: ${meshes.length} }`)
  lines.push('}')
  lines.push('')
  lines.push('Objects:  {')

  for (const m of meshes) {
    lines.push(`\tGeometry: ${m.geomId}, "Geometry::${m.name}", "Mesh" {`)
    lines.push(`\t\tVertices: *${m.vertices.length} {`)
    lines.push(`\t\t\ta: ${m.vertices.map(fmt).join(',')}`)
    lines.push('\t\t}')
    lines.push(`\t\tPolygonVertexIndex: *${m.polygonVertexIndex.length} {`)
    lines.push(`\t\t\ta: ${m.polygonVertexIndex.join(',')}`)
    lines.push('\t\t}')
    lines.push('\t\tGeometryVersion: 124')
    lines.push('\t\tLayerElementNormal: 0 {')
    lines.push('\t\t\tVersion: 101')
    lines.push('\t\t\tName: ""')
    lines.push('\t\t\tMappingInformationType: "ByVertice"')
    lines.push('\t\t\tReferenceInformationType: "Direct"')
    lines.push(`\t\t\tNormals: *${m.normals.length} {`)
    lines.push(`\t\t\t\ta: ${m.normals.map(fmt).join(',')}`)
    lines.push('\t\t\t}')
    lines.push('\t\t}')
    lines.push('\t\tLayerElementUV: 0 {')
    lines.push('\t\t\tVersion: 101')
    lines.push('\t\t\tName: "UVMap"')
    lines.push('\t\t\tMappingInformationType: "ByVertice"')
    lines.push('\t\t\tReferenceInformationType: "Direct"')
    lines.push(`\t\t\tUV: *${m.uvs.length} {`)
    lines.push(`\t\t\t\ta: ${m.uvs.map(fmt).join(',')}`)
    lines.push('\t\t\t}')
    lines.push('\t\t}')
    lines.push('\t\tLayerElementMaterial: 0 {')
    lines.push('\t\t\tVersion: 101')
    lines.push('\t\t\tName: ""')
    lines.push('\t\t\tMappingInformationType: "AllSame"')
    lines.push('\t\t\tReferenceInformationType: "IndexToDirect"')
    lines.push('\t\t\tMaterials: *1 {')
    lines.push('\t\t\t\ta: 0')
    lines.push('\t\t\t}')
    lines.push('\t\t}')
    lines.push('\t\tLayer: 0 {')
    lines.push('\t\t\tVersion: 100')
    lines.push('\t\t\tLayerElement:  {')
    lines.push('\t\t\t\tType: "LayerElementNormal"')
    lines.push('\t\t\t\tTypedIndex: 0')
    lines.push('\t\t\t}')
    lines.push('\t\t\tLayerElement:  {')
    lines.push('\t\t\t\tType: "LayerElementUV"')
    lines.push('\t\t\t\tTypedIndex: 0')
    lines.push('\t\t\t}')
    lines.push('\t\t\tLayerElement:  {')
    lines.push('\t\t\t\tType: "LayerElementMaterial"')
    lines.push('\t\t\t\tTypedIndex: 0')
    lines.push('\t\t\t}')
    lines.push('\t\t}')
    lines.push('\t}')

    lines.push(`\tModel: ${m.modelId}, "Model::${m.name}", "Mesh" {`)
    lines.push('\t\tVersion: 232')
    lines.push('\t\tProperties70:  {')
    lines.push(
      `\t\t\tP: "Lcl Translation", "Lcl Translation", "", "A",${fmt(m.position[0])},${fmt(m.position[1])},${fmt(m.position[2])}`
    )
    lines.push(
      `\t\t\tP: "Lcl Rotation", "Lcl Rotation", "", "A",${fmt(m.rotationDeg[0])},${fmt(m.rotationDeg[1])},${fmt(m.rotationDeg[2])}`
    )
    lines.push(
      `\t\t\tP: "Lcl Scaling", "Lcl Scaling", "", "A",${fmt(m.scale[0])},${fmt(m.scale[1])},${fmt(m.scale[2])}`
    )
    lines.push('\t\t}')
    lines.push('\t\tShading: T')
    lines.push('\t\tCulling: "CullingOff"')
    lines.push('\t}')

    lines.push(`\tMaterial: ${m.matId}, "Material::${m.matName}", "" {`)
    lines.push('\t\tVersion: 102')
    lines.push('\t\tShadingModel: "phong"')
    lines.push('\t\tMultiLayer: 0')
    lines.push('\t\tProperties70:  {')
    lines.push(
      `\t\t\tP: "DiffuseColor", "Color", "", "A",${fmt(m.diffuse[0])},${fmt(m.diffuse[1])},${fmt(m.diffuse[2])}`
    )
    lines.push('\t\t\tP: "SpecularColor", "Color", "", "A",0.35,0.35,0.35')
    lines.push(`\t\t\tP: "ShininessExponent", "Number", "", "A+",${m.shininess}`)
    lines.push('\t\t}')
    lines.push('\t}')
  }

  lines.push('}')
  lines.push('')
  lines.push('Connections:  {')
  for (const m of meshes) {
    lines.push(`\tC: "OO",${m.modelId},${m.parentModelId}`)
    lines.push(`\tC: "OO",${m.geomId},${m.modelId}`)
    lines.push(`\tC: "OO",${m.matId},${m.modelId}`)
  }
  lines.push('}')
  lines.push('')

  return lines.join('\n')
}

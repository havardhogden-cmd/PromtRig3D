export type ModelFileKind = 'base' | 'lod' | 'refine' | 'rig' | 'anim'

const KIND_PRIORITY: Record<ModelFileKind, number> = {
  rig: 0,
  anim: 1,
  lod: 2,
  refine: 3,
  base: 4
}

export function isOriginalPbrGlb(filename: string): boolean {
  return /\.glb$/i.test(filename) && !/^(lod_|rigged_|anim_|direct3dv3_)/i.test(filename)
}

export function getModelKind(filename: string): ModelFileKind {
  if (/^anim_/i.test(filename)) return 'anim'
  if (/^rigged_/i.test(filename)) return 'rig'
  if (/^lod_/i.test(filename)) return 'lod'
  if (/^direct3dv3_/i.test(filename)) return 'refine'
  return 'base'
}

export function extractModelTimestamp(filename: string): number | null {
  const match = filename.match(/_(\d{10,15})\.[^.]+$/)
  if (!match) return null
  const value = Number(match[1])
  return Number.isFinite(value) ? value : null
}

function getLatestPrecedingOwner(
  childTs: number,
  candidates: string[]
): string | undefined {
  const withTs = candidates
    .map((name) => ({ name, ts: extractModelTimestamp(name) }))
    .filter((entry): entry is { name: string; ts: number } => entry.ts !== null)
    .sort((a, b) => a.ts - b.ts)

  let owner: string | undefined
  for (const entry of withTs) {
    if (entry.ts <= childTs) {
      owner = entry.name
    } else {
      break
    }
  }
  return owner
}

/**
 * Finds all derived model files (rigged, animated, LOD, refined) belonging to
 * targetFilename, using explicit modelParents lineage first and legacy
 * filename/timestamp heuristics for unparented files.
 */
export function findDerivedModels(
  targetFilename: string,
  allModels: string[],
  modelParents: Record<string, string> = {}
): string[] {
  const allModelsSet = new Set(allModels)
  const toDelete = new Set<string>([targetFilename])

  const baseModels = allModels.filter((f) => getModelKind(f) === 'base')
  const rigModels = allModels.filter((f) => getModelKind(f) === 'rig')

  const isUnparented = (file: string): boolean => {
    const parent = modelParents[file]
    return !parent || !allModelsSet.has(parent)
  }

  let changed = true
  while (changed) {
    changed = false

    // 1. Explicit lineage expansion
    for (const file of allModels) {
      if (toDelete.has(file)) continue
      const parent = modelParents[file]
      if (parent && toDelete.has(parent)) {
        toDelete.add(file)
        changed = true
      }
    }

    // 2. Legacy heuristic fallback for unparented files
    const hasBaseInDelete = [...toDelete].some((f) => getModelKind(f) === 'base')
    const hasRigInDelete = [...toDelete].some((f) => getModelKind(f) === 'rig')

    if (hasBaseInDelete) {
      for (const file of allModels) {
        if (toDelete.has(file) || !isUnparented(file)) continue
        const kind = getModelKind(file)
        if (kind === 'base') continue

        if (baseModels.length === 1 && toDelete.has(baseModels[0])) {
          const baseTs = extractModelTimestamp(baseModels[0])
          const childTs = extractModelTimestamp(file)
          if (baseTs === null || childTs === null || childTs >= baseTs) {
            toDelete.add(file)
            changed = true
          }
          continue
        }

        if (baseModels.length > 1) {
          const childTs = extractModelTimestamp(file)
          if (childTs !== null) {
            const owner = getLatestPrecedingOwner(childTs, baseModels)
            if (owner && toDelete.has(owner)) {
              toDelete.add(file)
              changed = true
            }
          }
        }
      }
    }

    if (hasRigInDelete) {
      for (const file of allModels) {
        if (toDelete.has(file) || !isUnparented(file)) continue
        if (getModelKind(file) !== 'anim') continue

        if (rigModels.length === 1 && toDelete.has(rigModels[0])) {
          const rigTs = extractModelTimestamp(rigModels[0])
          const animTs = extractModelTimestamp(file)
          if (rigTs === null || animTs === null || animTs >= rigTs) {
            toDelete.add(file)
            changed = true
          }
          continue
        }

        if (rigModels.length > 1) {
          const animTs = extractModelTimestamp(file)
          if (animTs !== null) {
            const owner = getLatestPrecedingOwner(animTs, rigModels)
            if (owner && toDelete.has(owner)) {
              toDelete.add(file)
              changed = true
            }
          }
        }
      }
    }
  }

  return [...toDelete]
    .filter((f) => f !== targetFilename)
    .sort((a, b) => {
      const pDiff = KIND_PRIORITY[getModelKind(a)] - KIND_PRIORITY[getModelKind(b)]
      return pDiff !== 0 ? pDiff : a.localeCompare(b)
    })
}

/**
 * Finds the best original PBR .GLB donor file for an .FBX model by walking
 * explicit modelParents upward first, then falling back to timestamp/order.
 */
export function findPbrDonorForModel(
  targetFilename: string,
  allModels: string[],
  modelParents: Record<string, string> = {}
): string | undefined {
  if (!/\.fbx$/i.test(targetFilename)) return undefined
  const allModelsSet = new Set(allModels)

  // Walk explicit parent chain (guard cycles)
  const visited = new Set<string>([targetFilename])
  let current = modelParents[targetFilename]
  while (current && !visited.has(current)) {
    visited.add(current)
    if (allModelsSet.has(current) && isOriginalPbrGlb(current)) {
      return current
    }
    current = modelParents[current]
  }

  // Fallback 1: latest original PBR GLB with timestamp <= target timestamp
  const pbrGlbs = allModels.filter(isOriginalPbrGlb)
  if (pbrGlbs.length === 0) return undefined

  const targetTs = extractModelTimestamp(targetFilename)
  if (targetTs !== null) {
    const owner = getLatestPrecedingOwner(targetTs, pbrGlbs)
    if (owner) return owner
  }

  // Fallback 2: first original PBR GLB
  return pbrGlbs[0]
}

/**
 * Finds the immediate parent model file for a derived model (e.g. to restore
 * the base .GLB after deleting a bad rig).
 */
export function findParentModel(
  targetFilename: string,
  allModels: string[],
  modelParents: Record<string, string> = {}
): string | undefined {
  const allModelsSet = new Set(allModels)
  const explicit = modelParents[targetFilename]
  if (explicit && allModelsSet.has(explicit) && explicit !== targetFilename) {
    return explicit
  }

  const kind = getModelKind(targetFilename)
  if (kind === 'base') return undefined

  const baseModels = allModels.filter((f) => getModelKind(f) === 'base' && f !== targetFilename)
  const rigModels = allModels.filter((f) => getModelKind(f) === 'rig' && f !== targetFilename)
  const targetTs = extractModelTimestamp(targetFilename)

  if (kind === 'anim') {
    if (targetTs !== null) {
      const rigOwner = getLatestPrecedingOwner(targetTs, rigModels)
      if (rigOwner) return rigOwner
    }
    if (rigModels.length === 1) {
      const rigTs = extractModelTimestamp(rigModels[0])
      if (targetTs === null || rigTs === null || targetTs >= rigTs) {
        return rigModels[0]
      }
    }
  }

  if (targetTs !== null) {
    const baseOwner = getLatestPrecedingOwner(targetTs, baseModels)
    if (baseOwner) return baseOwner
  }
  if (baseModels.length === 1) {
    const baseTs = extractModelTimestamp(baseModels[0])
    if (targetTs === null || baseTs === null || targetTs >= baseTs) {
      return baseModels[0]
    }
  }
  return undefined
}

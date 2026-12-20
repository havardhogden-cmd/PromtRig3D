import React from 'react'
import { Bone, Box, Check, Film, Image, Layers } from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import { PipelineStage } from '../../types/scene'

const PIPELINE_STEPS: Array<{
  id: PipelineStage
  step: number
  label: string
  subtitle: string
  icon: React.ComponentType<{ className?: string }>
}> = [
  { id: 'concept_2d', step: 1, label: '2D Concept', subtitle: 'Z-Image-Turbo', icon: Image },
  { id: 'mesh_3d', step: 2, label: '3D Mesh', subtitle: 'Trellis 2 + Hi3D', icon: Box },
  {
    id: 'texture_topo',
    step: 3,
    label: 'Topology & Export',
    subtitle: 'Validate & GLB/OBJ',
    icon: Layers
  },
  { id: 'rigging', step: 4, label: 'Rigging', subtitle: 'MIA Auto-Rig', icon: Bone },
  { id: 'animation', step: 5, label: 'Animation', subtitle: 'HY-Motion / FBX', icon: Film }
]

export const PipelineBar: React.FC = () => {
  const pipelineStage = useEditorStore((s) => s.pipelineStage)
  const setPipelineStage = useEditorStore((s) => s.setPipelineStage)
  const referenceImage = useEditorStore((s) => s.referenceImage)
  const rootIds = useEditorStore((s) => s.rootIds)
  const importedGlbName = useEditorStore((s) => s.importedGlbName)

  const isStepDone = (id: PipelineStage): boolean => {
    if (id === 'concept_2d') return Boolean(referenceImage)
    if (id === 'mesh_3d') return Boolean(importedGlbName) || rootIds.length > 0
    return false
  }

  return (
    <nav
      aria-label="Studio Pipeline"
      className="h-9 bg-slate-900/95 border-b border-slate-800 px-2.5 flex items-center gap-1.5 overflow-x-auto shrink-0"
    >
      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 pr-1.5 hidden sm:inline shrink-0">
        Local Pipeline:
      </span>
      {PIPELINE_STEPS.map((item, idx) => {
        const Icon = item.icon
        const active = pipelineStage === item.id
        const done = isStepDone(item.id)
        return (
          <React.Fragment key={item.id}>
            <button
              type="button"
              onClick={() => setPipelineStage(item.id)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium transition shrink-0 border ${
                active
                  ? 'bg-sky-600/25 border-sky-500/70 text-sky-200 shadow-sm'
                  : done
                  ? 'bg-emerald-950/35 border-emerald-800/70 text-emerald-200 hover:border-emerald-600/80'
                  : 'bg-slate-950/60 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              <span
                className={`w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center ${
                  active
                    ? 'bg-sky-500 text-white'
                    : done
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {done && !active ? <Check className="w-2.5 h-2.5" /> : item.step}
              </span>
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{item.label}</span>
              <span className="text-[9px] text-slate-500 hidden lg:inline">· {item.subtitle}</span>
            </button>
            {idx < PIPELINE_STEPS.length - 1 && (
              <span className="text-slate-700 text-xs select-none shrink-0">›</span>
            )}
          </React.Fragment>
        )
      })}
    </nav>
  )
}

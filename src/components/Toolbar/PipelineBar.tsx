import React from 'react'
import { Bone, Box, Check, Film, Image, Layers } from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import { PipelineStage } from '../../types/scene'
import { t } from '../../utils/i18n'

const PIPELINE_STEPS: Array<{
  id: PipelineStage
  step: number
  labelEn: string
  labelNo: string
  subtitleEn: string
  subtitleNo: string
  soon?: boolean
  icon: React.ComponentType<{ className?: string }>
}> = [
  { id: 'concept_2d', step: 1, labelEn: '2D Concept', labelNo: '2D-konsept', subtitleEn: 'Import / Z-Image', subtitleNo: 'Importer / Z-Image', icon: Image },
  { id: 'mesh_3d', step: 2, labelEn: '3D Mesh', labelNo: '3D-modell', subtitleEn: 'Pixal3D / TRELLIS.2', subtitleNo: 'Pixal3D / TRELLIS.2', icon: Box },
  {
    id: 'texture_topo',
    step: 3,
    labelEn: 'Topology & Export',
    labelNo: 'Topologi & Eksport',
    subtitleEn: 'Inspect & GLB/OBJ',
    subtitleNo: 'Inspiser & GLB/OBJ',
    icon: Layers
  },
  { id: 'rigging', step: 4, labelEn: 'Rigging', labelNo: 'Rigging', subtitleEn: 'UniRig / MIA', subtitleNo: 'UniRig / MIA', icon: Bone },
  { id: 'animation', step: 5, labelEn: 'Animation', labelNo: 'Animasjon', subtitleEn: 'Coming Soon', subtitleNo: 'Kommer snart', soon: true, icon: Film }
]

export const PipelineBar: React.FC = () => {
  const pipelineStage = useEditorStore((s) => s.pipelineStage)
  const setPipelineStage = useEditorStore((s) => s.setPipelineStage)
  const referenceImage = useEditorStore((s) => s.referenceImage)
  const rootIds = useEditorStore((s) => s.rootIds)
  const nodes = useEditorStore((s) => s.nodes)
  const importedGlbName = useEditorStore((s) => s.importedGlbName)
  const lang = useEditorStore((s) => s.settings.language)

  const hasRig = Object.values(nodes).some((n) => (n.boneCount ?? 0) > 0)
  const hasAnim = Object.values(nodes).some((n) => (n.animationClips?.length ?? 0) > 0)

  const isStepDone = (id: PipelineStage): boolean => {
    if (id === 'concept_2d') return Boolean(referenceImage)
    if (id === 'mesh_3d') return Boolean(importedGlbName) || rootIds.length > 0
    if (id === 'rigging') return hasRig
    if (id === 'animation') return hasAnim
    return false
  }

  return (
    <nav
      aria-label="Studio Pipeline"
      className="h-9 bg-slate-900/95 border-b border-slate-800 px-2.5 flex items-center gap-1.5 overflow-x-auto shrink-0"
    >
      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 pr-1.5 hidden sm:inline shrink-0">
        {t(lang, 'Local Pipeline:', 'Lokal pipeline:')}
      </span>
      {PIPELINE_STEPS.map((item, idx) => {
        const Icon = item.icon
        const active = pipelineStage === item.id
        const done = isStepDone(item.id)
        return (
          <React.Fragment key={item.id}>
            <button
              type="button"
              disabled={Boolean(item.soon)}
              onClick={() => {
                if (!item.soon) setPipelineStage(item.id)
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium transition shrink-0 border ${
                item.soon
                  ? 'bg-slate-950/40 border-slate-800/60 text-slate-500 opacity-65 cursor-not-allowed'
                  : active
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
              <span>{t(lang, item.labelEn, item.labelNo)}</span>
              <span className={`text-[9px] hidden lg:inline ${item.soon ? 'text-amber-400/80' : 'text-slate-500'}`}>
                · {t(lang, item.subtitleEn, item.subtitleNo)}
              </span>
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

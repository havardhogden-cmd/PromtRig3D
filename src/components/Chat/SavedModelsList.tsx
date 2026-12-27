import React from 'react'
import { FolderArchive, Loader2, Trash2 } from 'lucide-react'
import { AppLanguage } from '../../types/scene'
import { t } from '../../utils/i18n'

interface SavedModelsListProps {
  lang: AppLanguage
  models: string[]
  activeName: string | null
  loadingFile: string | null
  onLoad: (filename: string) => void
  onDelete: (filename: string) => void
  maxHeightClass?: string
}

function getModelBadge(filename: string): { label: string; className: string } | null {
  if (/^anim_/i.test(filename)) {
    return { label: 'ANIM', className: 'bg-purple-950/70 text-purple-300 border-purple-700/60' }
  }
  if (/^rigged_/i.test(filename)) {
    return { label: 'RIG', className: 'bg-indigo-950/70 text-indigo-300 border-indigo-700/60' }
  }
  if (/^lod_/i.test(filename)) {
    return { label: 'LOD', className: 'bg-amber-950/70 text-amber-300 border-amber-700/60' }
  }
  if (/^direct3dv3_/i.test(filename)) {
    return { label: 'CLAY', className: 'bg-slate-800 text-slate-300 border-slate-700' }
  }
  if (/\.glb$/i.test(filename)) {
    return { label: 'PBR', className: 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60' }
  }
  return null
}

export const SavedModelsList: React.FC<SavedModelsListProps> = ({
  lang,
  models,
  activeName,
  loadingFile,
  onLoad,
  onDelete,
  maxHeightClass = 'max-h-32'
}) => {
  if (models.length === 0) return null

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-1.5">
      <div className="flex items-center justify-between text-[10px] font-semibold text-slate-300">
        <span className="flex items-center gap-1.5">
          <FolderArchive className="w-3.5 h-3.5 text-sky-400" />
          {t(lang, 'Saved Versions (models/)', 'Lagrede versjoner (models/)')}
        </span>
        <span className="text-slate-500 font-mono">{models.length}</span>
      </div>
      <div className={`${maxHeightClass} overflow-y-auto space-y-1`}>
        {models.map((file) => {
          const isActive = activeName === file
          const badge = getModelBadge(file)
          return (
            <div key={file} className="flex items-center gap-1">
              <button
                type="button"
                disabled={loadingFile !== null}
                onClick={() => onLoad(file)}
                className={`flex-1 min-w-0 px-2 py-1 rounded text-left text-[10px] flex items-center justify-between gap-1.5 border transition ${
                  isActive
                    ? 'bg-sky-600/20 border-sky-500/70 text-sky-200'
                    : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                <span className="truncate font-mono">{file}</span>
                <span className="flex items-center gap-1 shrink-0">
                  {badge && (
                    <span className={`text-[8px] font-semibold px-1 py-0.5 rounded border ${badge.className}`}>
                      {badge.label}
                    </span>
                  )}
                  {loadingFile === file ? (
                    <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                  ) : isActive ? (
                    <span className="text-[8px] font-semibold text-sky-300 shrink-0">
                      {t(lang, 'ACTIVE', 'AKTIV')}
                    </span>
                  ) : null}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onDelete(file)}
                title={t(lang, `Delete ${file}`, `Slett ${file}`)}
                className="p-1 rounded bg-slate-900/70 hover:bg-rose-950/80 border border-slate-800 hover:border-rose-700/70 text-slate-500 hover:text-rose-300 shrink-0 transition"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

import React, { useState } from 'react'
import {
  Box,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  Lock,
  Plus,
  Trash2,
  Unlock
} from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import { PrimitiveType } from '../../types/scene'
import { PRIMITIVE_LABELS } from '../../utils/defaultModel'
import { t } from '../../utils/i18n'

interface OutlinerRowProps {
  nodeId: string
  depth: number
}

const OutlinerRow: React.FC<OutlinerRowProps> = ({ nodeId, depth }) => {
  const node = useEditorStore((s) => s.nodes[nodeId])
  const allNodes = useEditorStore((s) => s.nodes)
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const selectNode = useEditorStore((s) => s.selectNode)
  const renameNode = useEditorStore((s) => s.renameNode)
  const toggleVisibility = useEditorStore((s) => s.toggleVisibility)
  const toggleLock = useEditorStore((s) => s.toggleLock)
  const deleteSelected = useEditorStore((s) => s.deleteSelected)
  const lang = useEditorStore((s) => s.settings.language)

  const [expanded, setExpanded] = useState(true)
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState('')

  if (!node) return null

  const children = Object.values(allNodes).filter((n) => n.parentId === nodeId)
  const hasChildren = children.length > 0
  const isSelected = selectedIds.includes(nodeId)

  const startRename = () => {
    setDraftName(node.name)
    setEditing(true)
  }

  const commitRename = () => {
    setEditing(false)
    if (draftName.trim()) {
      renameNode(nodeId, draftName.trim())
    }
  }

  return (
    <div>
      <div
        onClick={(e) => {
          const multi = e.ctrlKey || e.metaKey || e.shiftKey
          selectNode(nodeId, multi)
        }}
        onDoubleClick={startRename}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
        className={`group flex items-center justify-between pr-2 py-1 text-xs cursor-pointer transition ${
          isSelected
            ? 'bg-sky-600/25 text-sky-200 border-l-2 border-sky-400'
            : 'text-slate-300 hover:bg-slate-800/70 border-l-2 border-transparent'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {hasChildren ? (
            <button
              onClick={(e) => {
                e.stopPropagation()
                setExpanded(!expanded)
              }}
              className="text-slate-500 hover:text-slate-200"
            >
              {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            </button>
          ) : (
            <span className="w-3" />
          )}

          {node.kind === 'group' ? (
            <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          ) : (
            <Box className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          )}

          {editing ? (
            <input
              autoFocus
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename()
                if (e.key === 'Escape') setEditing(false)
              }}
              onClick={(e) => e.stopPropagation()}
              className="bg-slate-950 border border-sky-500 rounded px-1 py-0.5 text-xs text-white w-full focus:outline-none"
            />
          ) : (
            <span className="truncate">{node.name}</span>
          )}
        </div>

        <div className="flex items-center gap-0.5 opacity-70 group-hover:opacity-100 shrink-0">
          <button
            onClick={(e) => {
              e.stopPropagation()
              toggleVisibility(nodeId)
            }}
            title={node.visible ? t(lang, 'Hide', 'Skjul') : t(lang, 'Show', 'Vis')}
            className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white"
          >
            {node.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3 text-slate-600" />}
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation()
              toggleLock(nodeId)
            }}
            title={node.locked ? t(lang, 'Unlock', 'Lås opp') : t(lang, 'Lock', 'Lås')}
            className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white"
          >
            {node.locked ? <Lock className="w-3 h-3 text-amber-400" /> : <Unlock className="w-3 h-3" />}
          </button>
          {isSelected && (
            <button
              onClick={(e) => {
                e.stopPropagation()
                deleteSelected()
              }}
              title={t(lang, 'Delete', 'Slett')}
              className="p-0.5 rounded hover:bg-rose-900/60 text-slate-400 hover:text-rose-400"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {hasChildren && expanded && (
        <div>
          {children.map((c) => (
            <OutlinerRow key={c.id} nodeId={c.id} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  )
}

export const OutlinerPanel: React.FC = () => {
  const rootIds = useEditorStore((s) => s.rootIds)
  const addPrimitive = useEditorStore((s) => s.addPrimitive)
  const lang = useEditorStore((s) => s.settings.language)
  const [menuOpen, setMenuOpen] = useState(false)

  const primitives: PrimitiveType[] = ['box', 'cylinder', 'sphere', 'cone', 'torus']

  return (
    <div className="flex flex-col h-[42%] min-h-[180px] border-b border-slate-800">
      <div className="px-2.5 py-2 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {t(lang, 'Scene Outliner', 'Scene-oversikt')}
        </span>

        <div className="relative">
          <button
            onClick={() => setMenuOpen(!menuOpen)}
            className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
          >
            <Plus className="w-3 h-3 text-sky-400" />
            <span>{t(lang, 'Primitive', 'Primitiv')}</span>
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-1 w-32 bg-slate-900 border border-slate-700 rounded shadow-xl z-30 py-1">
              {primitives.map((type) => (
                <button
                  key={type}
                  onClick={() => {
                    addPrimitive(type)
                    setMenuOpen(false)
                  }}
                  className="w-full text-left px-3 py-1.5 text-xs text-slate-200 hover:bg-sky-600/30 hover:text-white transition"
                >
                  {PRIMITIVE_LABELS[type]}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-1 bg-slate-950/40">
        {rootIds.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-500">
            {t(lang, 'The scene is empty. Add a primitive or generate a 3D mesh.', 'Scenen er tom. Legg til en primitiv eller lag en 3D-modell.')}
          </div>
        ) : (
          rootIds.map((id) => <OutlinerRow key={id} nodeId={id} depth={0} />)
        )}
      </div>
    </div>
  )
}

import React from 'react'
import { Download, Film, RefreshCw, Upload } from 'lucide-react'
import { AppLanguage } from '../../types/scene'
import { StepGuideCard } from '../Toolbar/StepGuideCard'
import { SavedModelsList } from './SavedModelsList'
import { ActivityLogEntry, JobProgressLog } from './JobProgressLog'
import { t } from '../../utils/i18n'

const ANIM_PRESETS = [
  { labelEn: 'Idle', labelNo: 'Stille', prompt: 'A character standing in an idle breathing stance, subtle arm and shoulder movement' },
  { labelEn: 'Walk', labelNo: 'Gange', prompt: 'A person walking forward steadily in a natural looping game walk cycle' },
  { labelEn: 'Run', labelNo: 'Løpe', prompt: 'A character sprinting forward fast in an athletic running cycle' },
  { labelEn: 'Attack', labelNo: 'Angrep', prompt: 'A warrior swinging a weapon in a powerful forward slash attack and recovering' },
  { labelEn: 'Jump', labelNo: 'Hopp', prompt: 'A character crouching slightly and jumping vertically into the air, landing safely' },
  { labelEn: 'Wave', labelNo: 'Vinke', prompt: 'A friendly character raising one hand and waving hello clearly' }
]

interface Step5AnimPanelProps {
  lang: AppLanguage
  clipCount: number
  rootIdsCount: number
  hymotionInstalled: boolean
  hymotionNodesLoaded: boolean
  motionPrompt: string
  setMotionPrompt: (v: string) => void
  motionDuration: 2 | 4 | 6
  setMotionDuration: (d: 2 | 4 | 6) => void
  motionInPlace: boolean
  setMotionInPlace: (v: boolean) => void
  isRunning: boolean
  isRestartingEngine: boolean
  statusText: string
  jobPercent: number
  activityLog: ActivityLogEntry[]
  errorText: string | null
  projectModels: string[]
  importedGlbName: string | null
  loadingModelFile: string | null
  onOpenSettings: () => void
  onGenerateMotion: () => void
  onImportAnim: () => void
  onExportGlb: () => void
  onCancel: () => void
  onRestartEngine: () => void
  onLoadProjectModel: (file: string) => void
  onDeleteProjectModel: (file: string) => void
}

export const Step5AnimPanel: React.FC<Step5AnimPanelProps> = (props) => {
  const {
    lang,
    clipCount,
    hymotionInstalled,
    hymotionNodesLoaded,
    motionPrompt,
    setMotionPrompt,
    motionDuration,
    setMotionDuration,
    motionInPlace,
    setMotionInPlace,
    isRunning,
    isRestartingEngine,
    statusText,
    jobPercent,
    activityLog,
    errorText,
    projectModels,
    importedGlbName,
    loadingModelFile,
    onOpenSettings,
    onImportAnim,
    onExportGlb,
    onCancel,
    onRestartEngine,
    onLoadProjectModel,
    onDeleteProjectModel
  } = props

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3">
      <StepGuideCard
        step={5}
        title={t(lang, 'Animate & Export Game Asset', 'Animasjon & Eksporter spill-asset')}
        description={t(
          lang,
          'Click a preset animation below or describe a movement in English. Export a complete .GLB with PBR textures, skeleton, and animations!',
          'Klikk på en ferdig animasjon under eller beskriv en bevegelse på engelsk. Eksporter en komplett .GLB med PBR-teksturer, skjelett og animasjoner!'
        )}
        statusLabel={
          clipCount > 0
            ? t(lang, `${clipCount} clip(s)`, `${clipCount} klipp`)
            : t(lang, 'Coming Soon', 'Kommer snart')
        }
        ready={clipCount > 0}
      />

      {hymotionInstalled && !hymotionNodesLoaded && (
        <div className="rounded-lg border border-amber-700/70 bg-amber-950/35 p-2.5 space-y-2 text-[10px] text-amber-200">
          <p className="leading-relaxed">
            {t(
              lang,
              'ComfyUI-HyMotion is downloaded on disk, but HY-Motion nodes are not loaded in ComfyUI yet. Restart ComfyUI or check logs in Settings.',
              'ComfyUI-HyMotion ligger på disken, men HY-Motion-noder er ikke lastet i ComfyUI ennå. Start ComfyUI på nytt eller sjekk logger i Innstillinger.'
            )}
          </p>
          <button
            type="button"
            disabled={isRestartingEngine}
            onClick={onRestartEngine}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-900/80 hover:bg-amber-800 border border-amber-600/60 text-amber-100 font-semibold transition"
          >
            <RefreshCw className={`w-3 h-3 ${isRestartingEngine ? 'animate-spin' : ''}`} />
            {t(lang, 'Restart ComfyUI', 'Start ComfyUI på nytt')}
          </button>
        </div>
      )}

      <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 p-3 space-y-2.5 opacity-80">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
            <Film className="w-3.5 h-3.5 text-amber-400" />
            HY-Motion 1.0 Lite
          </span>
          <span className="px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-700/60 text-amber-300 text-[9px] font-semibold">
            {t(lang, 'Coming Soon', 'Kommer snart')}
          </span>
        </div>

        <p className="text-[10px] text-slate-400 leading-relaxed">
          {t(
            lang,
            'AI text-to-animation generation is coming in a future update. You can still import and preview animated .GLB files or export your rigged model below.',
            'AI tekst-til-animasjon kommer i en senere oppdatering. Du kan fortsatt importere og forhåndsvise animerte .GLB-filer eller eksportere den riggede modellen under.'
          )}
        </p>

        <div className="grid grid-cols-3 gap-1 opacity-50 pointer-events-none">
          {ANIM_PRESETS.map((p) => (
            <button
              key={p.labelEn}
              type="button"
              disabled
              onClick={() => setMotionPrompt(p.prompt)}
              className="py-1 px-1.5 rounded text-[10px] font-medium bg-slate-900 border border-slate-800 text-slate-400"
            >
              {t(lang, p.labelEn, p.labelNo)}
            </button>
          ))}
        </div>

        <textarea
          rows={2}
          disabled
          value={motionPrompt}
          onChange={(e) => setMotionPrompt(e.target.value)}
          placeholder={t(lang, 'Coming soon...', 'Kommer snart...')}
          className="w-full rounded bg-slate-900 border border-slate-800 px-2.5 py-1.5 text-[11px] text-slate-500 opacity-60 cursor-not-allowed"
        />

        <div className="flex items-center justify-between text-[10px] opacity-50 pointer-events-none">
          <span className="text-slate-400">{t(lang, 'Duration', 'Varighet')}</span>
          <div className="flex gap-1">
            {([2, 4, 6] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                disabled
                onClick={() => setMotionDuration(sec)}
                className={`px-2 py-0.5 rounded border font-mono ${
                  motionDuration === sec
                    ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center gap-2 text-[10px] text-slate-400 opacity-50 pointer-events-none">
          <input
            type="checkbox"
            disabled
            checked={motionInPlace}
            onChange={(e) => setMotionInPlace(e.target.checked)}
            className="accent-sky-500"
          />
          {t(
            lang,
            'In-place loop (best for game engines)',
            'Stå på stedet (in-place, best for spillmotorer)'
          )}
        </label>

        <button
          type="button"
          disabled
          className="w-full py-2 px-3 rounded bg-slate-800 text-slate-400 border border-slate-700 text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-not-allowed"
        >
          <Film className="w-3.5 h-3.5" />
          {t(lang, 'Coming Soon', 'Kommer snart')}
        </button>
      </div>

      <div className="rounded-lg border border-emerald-900/50 bg-emerald-950/15 p-3 space-y-2">
        <div className="text-[11px] font-semibold text-emerald-200">
          {t(lang, 'Final Export (Blender / Unity / Unreal / Godot)', 'Endelig eksport (Blender / Unity / Unreal / Godot)')}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onImportAnim}
            className="py-1.5 px-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10px] font-semibold flex items-center justify-center gap-1"
          >
            <Upload className="w-3 h-3" />
            {t(lang, 'Import Anim .GLB', 'Importer anim .GLB')}
          </button>
          <button
            type="button"
            onClick={onExportGlb}
            className="py-1.5 px-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold flex items-center justify-center gap-1"
          >
            <Download className="w-3 h-3" />
            {t(lang, 'Export .GLB', 'Eksporter .GLB')}
          </button>
        </div>
      </div>

      <JobProgressLog
        lang={lang}
        isRunning={isRunning}
        statusText={statusText}
        jobPercent={jobPercent}
        activityLog={activityLog}
        onCancel={onCancel}
      />

      {!isRunning && statusText && !errorText && <p className="text-[10px] text-emerald-300">{statusText}</p>}
      {errorText && (
        <div className="rounded bg-rose-950/60 border border-rose-800/70 px-2.5 py-2 space-y-2 text-[10px] text-rose-200">
          <p className="whitespace-pre-wrap leading-relaxed">{errorText}</p>
          <div className="flex gap-1.5">
            {!hymotionInstalled && (
              <button type="button" onClick={onOpenSettings} className="px-2 py-1 rounded bg-amber-900/80 border border-amber-600/60 text-amber-100 font-medium">
                {t(lang, 'Open Settings', 'Åpne Innstillinger')}
              </button>
            )}
            <button type="button" disabled={isRestartingEngine} onClick={onRestartEngine} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-900/80 border border-rose-600/60 text-rose-100 font-medium">
              <RefreshCw className={`w-3 h-3 ${isRestartingEngine ? 'animate-spin' : ''}`} />
              {t(lang, 'Restart Engine', 'Start motor på nytt')}
            </button>
          </div>
        </div>
      )}

      <SavedModelsList
        lang={lang}
        models={projectModels}
        activeName={importedGlbName}
        loadingFile={loadingModelFile}
        onLoad={onLoadProjectModel}
        onDelete={onDeleteProjectModel}
      />
    </div>
  )
}

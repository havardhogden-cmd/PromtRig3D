import React from 'react'
import { Bone, CheckCircle2, Download, ExternalLink, Loader2, RefreshCw, Upload } from 'lucide-react'
import { AppLanguage } from '../../types/scene'
import { ComfyNodeCapabilities } from '../../utils/comfyUIClient'
import { normalizeBoneName, RigSkeletonPreset, SkeletonOptimizeResult } from '../../utils/skeletonOptimizer'
import { StepGuideCard } from '../Toolbar/StepGuideCard'
import { SavedModelsList } from './SavedModelsList'
import { ActivityLogEntry, JobProgressLog } from './JobProgressLog'
import { t } from '../../utils/i18n'

interface Step4RigPanelProps {
  lang: AppLanguage
  boneCount: number
  rootIdsCount: number
  miaInstalled: boolean
  nodeCaps: ComfyNodeCapabilities
  rigMode: 'mia' | 'unirig_humanoid' | 'unirig'
  setRigMode: (m: 'mia' | 'unirig_humanoid' | 'unirig') => void
  rigSkeletonPreset: RigSkeletonPreset
  setRigSkeletonPreset: (p: RigSkeletonPreset) => void
  lastRigOptimization: SkeletonOptimizeResult | null
  rigNoFingers: boolean
  setRigNoFingers: (v: boolean) => void
  rigResetToRest: boolean
  setRigResetToRest: (v: boolean) => void
  onOptimizeCurrentRig: () => void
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
  onNextStep: () => void
  onAutoRig: () => void
  onExportGlb: () => void
  onImportRig: () => void
  onCancel: () => void
  onRestartEngine: () => void
  onLoadProjectModel: (file: string) => void
  onDeleteProjectModel: (file: string) => void
}

export const Step4RigPanel: React.FC<Step4RigPanelProps> = (props) => {
  const {
    lang,
    boneCount,
    rootIdsCount,
    miaInstalled,
    nodeCaps,
    rigMode,
    setRigMode,
    rigSkeletonPreset,
    setRigSkeletonPreset,
    lastRigOptimization,
    rigNoFingers,
    setRigNoFingers,
    rigResetToRest,
    setRigResetToRest,
    onOptimizeCurrentRig,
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
    onNextStep,
    onAutoRig,
    onExportGlb,
    onImportRig,
    onCancel,
    onRestartEngine,
    onLoadProjectModel,
    onDeleteProjectModel
  } = props

  const selectedModeReady = rigMode === 'mia' ? nodeCaps.hasMia : nodeCaps.hasUniRig
  const anyRigNodeLoaded = nodeCaps.hasMia || nodeCaps.hasUniRig

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3">
      <StepGuideCard
        step={4}
        title={t(lang, 'Auto-Rig Character', 'Auto-Rig Karakter')}
        description={t(
          lang,
          'Add a skeleton and skin weights so your character can move. Use local UniRig/MIA inside ComfyUI, or export to free Mixamo in 1 click.',
          'Legg til skjelett og skin weights så karakteren kan bevege seg. Bruk lokal UniRig/MIA i ComfyUI, eller eksporter til gratis Mixamo med 1 klikk.'
        )}
        tips={[
          t(lang, 'Use Humanoid (MIA) for people/knights, and UniRig for monsters/animals.', 'Bruk Humanoid (MIA) for mennesker/riddere, og UniRig for monstre/dyr.'),
          t(lang, 'Keep "Simplify fingers" ON for clean hands on AI models.', 'La «Forenkle fingre» være PÅ for pene hender på AI-modeller.')
        ]}
        statusLabel={
          boneCount > 0
            ? t(lang, `Rigged (${boneCount} bones)`, `Rigget (${boneCount} bein)`)
            : anyRigNodeLoaded
            ? t(lang, 'Nodes ready', 'Noder klare')
            : miaInstalled
            ? t(lang, 'Nodes missing in ComfyUI', 'Mangler noder i ComfyUI')
            : t(lang, 'Mixamo ready', 'Mixamo klar')
        }
        ready={boneCount > 0}
        nextLabel={t(lang, 'Next: Animation & Export', 'Neste: Animasjon & Eksport')}
        onNext={onNextStep}
      />

      {miaInstalled && !selectedModeReady && (
        <div className="rounded-lg border border-amber-700/70 bg-amber-950/35 p-2.5 space-y-2 text-[10px] text-amber-200">
          <p className="leading-relaxed">
            {rigMode === 'mia'
              ? t(
                  lang,
                  'ComfyUI-UniRig is downloaded on disk, but MIA nodes are not loaded in ComfyUI (it may need a restart or install.py dependencies failed). Check ComfyUI logs in Settings, or use the free Mixamo bridge below!',
                  'ComfyUI-UniRig ligger på disken, men MIA-noder er ikke lastet i ComfyUI (trenger omstart eller så feilet install.py). Sjekk ComfyUI-logger i Innstillinger, eller bruk gratis Mixamo-bro under!'
                )
              : t(
                  lang,
                  'UniRig nodes for this mode are not loaded in ComfyUI yet. Check ComfyUI logs in Settings, switch to Humanoid (MIA), or use Mixamo below!',
                  'UniRig-noder for denne modusen er ikke lastet i ComfyUI ennå. Sjekk ComfyUI-logger i Innstillinger, bytt til Humanoid (MIA), eller bruk Mixamo under!'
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

      <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-100">
            <Bone className="w-3.5 h-3.5 text-sky-400" />
            {t(lang, 'Local Auto-Rig (UniRig + MIA)', 'Lokal Auto-Rig (UniRig + MIA)')}
          </span>
          {!miaInstalled && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="text-[10px] text-amber-300 underline"
            >
              {t(lang, 'Install', 'Installer')}
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            onClick={() => setRigMode('mia')}
            className={`p-1.5 rounded text-left border transition ${
              rigMode === 'mia'
                ? 'bg-sky-600/25 border-sky-500 text-sky-100'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="text-[9px] font-semibold">Humanoid (MIA)</div>
            <div className="text-[8px] opacity-80">{t(lang, 'Fast · A-pose', 'Rask · A-pose')}</div>
          </button>
          <button
            type="button"
            onClick={() => setRigMode('unirig_humanoid')}
            className={`p-1.5 rounded text-left border transition ${
              rigMode === 'unirig_humanoid'
                ? 'bg-emerald-600/25 border-emerald-400 text-emerald-100'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="text-[9px] font-semibold">{t(lang, 'Bulky / Armor', 'Stor / Rustning')}</div>
            <div className="text-[8px] opacity-80">UniRig · Mixamo</div>
          </button>
          <button
            type="button"
            onClick={() => setRigMode('unirig')}
            className={`p-1.5 rounded text-left border transition ${
              rigMode === 'unirig'
                ? 'bg-indigo-600/25 border-indigo-400 text-indigo-100'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="text-[9px] font-semibold">{t(lang, 'Any Creature', 'Alle skapninger')}</div>
            <div className="text-[8px] opacity-80">UniRig · Native</div>
          </button>
        </div>

        {rigMode !== 'unirig' && (
          <div className="space-y-1">
            <div className="text-[10px] font-medium text-slate-300">
              {t(lang, 'Skeleton Preset', 'Skjelett-profil')}
            </div>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setRigSkeletonPreset('standard')}
                className={`p-1.5 rounded text-left border transition ${
                  rigSkeletonPreset === 'standard'
                    ? 'bg-sky-600/25 border-sky-500 text-sky-100'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="text-[9px] font-semibold">
                  {t(lang, 'Standard (22 bones)', 'Standard (22 bein)')}
                </div>
                <div className="text-[8px] opacity-80">
                  {t(lang, 'Full Mixamo torso & toes', 'Full Mixamo-rygg & tær')}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setRigSkeletonPreset('game17')}
                className={`p-1.5 rounded text-left border transition ${
                  rigSkeletonPreset === 'game17'
                    ? 'bg-emerald-600/25 border-emerald-400 text-emerald-100'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="text-[9px] font-semibold">
                  {t(lang, 'Game / Crowd (17 bones)', 'Spill / Crowd (17 bein)')}
                </div>
                <div className="text-[8px] opacity-80">
                  {t(lang, 'Fewer spine bones · Longer arms', 'Færre ryggbein · Lengre armer')}
                </div>
              </button>
            </div>
          </div>
        )}

        {rigMode === 'mia' ? (
          <>
            <label className="flex items-center gap-2 text-[10px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={rigNoFingers}
                onChange={(e) => setRigNoFingers(e.target.checked)}
                className="accent-sky-500"
              />
              {t(
                lang,
                'Simplify fingers (recommended for AI-generated hands)',
                'Forenkle fingre (anbefalt for AI-genererte hender)'
              )}
            </label>
            <label className="flex items-center gap-2 text-[10px] text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={rigResetToRest}
                onChange={(e) => setRigResetToRest(e.target.checked)}
                className="accent-sky-500"
              />
              {t(
                lang,
                'Force T-pose rest (experimental — may stretch wide arms)',
                'Tving T-pose (eksperimentell — kan strekke brede armer)'
              )}
            </label>
          </>
        ) : (
          <p className="text-[9px] text-slate-400 leading-snug bg-slate-900/70 border border-slate-800 rounded px-2 py-1.5">
            {rigMode === 'unirig_humanoid'
              ? t(
                  lang,
                  'Best for bulky mutants, knights, and heavy armor (outputs Mixamo bone names via SIGGRAPH 2025 UniRig).',
                  'Best for brede mutanter, riddere og tung rustning (gir Mixamo-beinnavn via SIGGRAPH 2025 UniRig).'
                )
              : t(
                  lang,
                  'Best for monsters, quadrupeds, birds, dragons, or any non-humanoid shape (native ArticulationXL skeleton).',
                  'Best for monstre, firbeinte, fugler, drager eller andre ikke-humanoide former (native ArticulationXL-skjelett).'
                )}
          </p>
        )}

        <button
          type="button"
          disabled={isRunning || rootIdsCount === 0 || !selectedModeReady}
          onClick={onAutoRig}
          className="w-full py-2 px-3 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
        >
          {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bone className="w-3.5 h-3.5" />}
          {selectedModeReady
            ? t(lang, 'Auto-Rig Character', 'Auto-Rig Karakter')
            : miaInstalled
            ? t(lang, 'Nodes missing in ComfyUI — Restart above', 'Mangler noder i ComfyUI — Start på nytt over')
            : t(lang, 'Install UniRig Pack in Settings', 'Installer UniRig-pakke i Innstillinger')}
        </button>

        {boneCount > 17 && (
          <button
            type="button"
            disabled={isRunning}
            onClick={onOptimizeCurrentRig}
            className="w-full py-1.5 px-2.5 rounded bg-emerald-950/70 hover:bg-emerald-900/80 border border-emerald-600/60 text-emerald-100 text-[10px] font-semibold flex items-center justify-center gap-1.5 transition"
          >
            <Bone className="w-3 h-3 text-emerald-400" />
            {t(
              lang,
              `Optimize current rig (${boneCount} → 17 bones + longer arms)`,
              `Optimaliser nåværende rigg (${boneCount} → 17 bein + lengre armer)`
            )}
          </button>
        )}

        {lastRigOptimization?.applied && boneCount > 0 && boneCount <= 17 && (
          <div className="rounded-lg bg-emerald-950/45 border border-emerald-700/60 p-2.5 space-y-1 text-[10px] text-emerald-100">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>
                {t(
                  lang,
                  `Game / Crowd Rig ready (${lastRigOptimization.originalBoneCount} → ${lastRigOptimization.finalBoneCount} bones)`,
                  `Spill / Crowd-rigg klar (${lastRigOptimization.originalBoneCount} → ${lastRigOptimization.finalBoneCount} bein)`
                )}
              </span>
            </div>
            {lastRigOptimization.removedBones.length > 0 && (
              <p className="text-[9px] text-emerald-200/85 leading-snug">
                {t(lang, 'Merged & removed:', 'Slått sammen og fjernet:')}{' '}
                <span className="font-mono">
                  {lastRigOptimization.removedBones.map(normalizeBoneName).join(', ')}
                </span>
              </p>
            )}
            {lastRigOptimization.extendedHands && (
              <p className="text-[9px] text-emerald-200/85 leading-snug">
                ✓{' '}
                {t(
                  lang,
                  'Arms/hands extended to cover finger vertices cleanly (Unity Humanoid compatible).',
                  'Armer/hender forlenget over finger-vertexene (Unity Humanoid-kompatibel).'
                )}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="rounded-lg border border-emerald-900/50 bg-emerald-950/15 p-3 space-y-2">
        <div className="text-[11px] font-semibold text-emerald-200">
          {t(lang, 'Easy Alternative: Mixamo (Free)', 'Enkelt alternativ: Mixamo (Gratis)')}
        </div>
        <p className="text-[10px] text-slate-400 leading-relaxed">
          {t(
            lang,
            'Need guaranteed rigging right now? Export your .GLB, auto-rig on Mixamo.com, then import the rigged .GLB back here to preview & animate!',
            'Trenger du garantert rigging med en gang? Eksporter .GLB, rigg på Mixamo.com, og importer tilbake hit for å vise skjelett og animasjon!'
          )}
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onExportGlb}
            className="py-1.5 px-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold flex items-center justify-center gap-1"
          >
            <Download className="w-3 h-3" />
            {t(lang, 'Export .GLB', 'Eksporter .GLB')}
          </button>
          <button
            type="button"
            onClick={onImportRig}
            className="py-1.5 px-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10px] font-semibold flex items-center justify-center gap-1"
          >
            <Upload className="w-3 h-3" />
            {t(lang, 'Import Rig', 'Importer Rig')}
          </button>
        </div>
        <button
          type="button"
          onClick={() => void window.promptrig3d?.openExternal('https://www.mixamo.com/')}
          className="w-full py-1 rounded bg-slate-900/70 hover:bg-slate-800 border border-slate-800 text-sky-300 text-[10px] flex items-center justify-center gap-1"
        >
          <ExternalLink className="w-3 h-3" />
          Mixamo.com
        </button>
      </div>

      <JobProgressLog
        lang={lang}
        isRunning={isRunning}
        statusText={statusText}
        jobPercent={jobPercent}
        activityLog={activityLog}
        errorText={errorText}
        onCancel={onCancel}
      />
      {errorText && (
        <div className="rounded bg-rose-950/60 border border-rose-800/70 px-2.5 py-2 space-y-2 text-[10px] text-rose-200">
          <p className="whitespace-pre-wrap leading-relaxed">{errorText}</p>
          <div className="flex gap-1.5">
            {!miaInstalled && (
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

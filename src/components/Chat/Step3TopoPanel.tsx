import React from 'react'
import { CheckCircle2, Download, Layers, Loader2, RefreshCw, Scissors } from 'lucide-react'
import { AppLanguage } from '../../types/scene'
import { GameReadinessReport } from '../../utils/meshValidator'
import { StepGuideCard } from '../Toolbar/StepGuideCard'
import { SavedModelsList } from './SavedModelsList'
import { ActivityLogEntry, JobProgressLog } from './JobProgressLog'
import { t } from '../../utils/i18n'

interface Step3TopoPanelProps {
  lang: AppLanguage
  totalTriangles: number
  rootIdsCount: number
  gameReadiness: GameReadinessReport
  isActiveModelLod: boolean
  latestOriginalPbrModel: string | null
  lodTargetTriangles: number
  setLodTargetTriangles: (n: number) => void
  lodFillHoles: boolean
  setLodFillHoles: (v: boolean) => void
  isRunning: boolean
  statusText: string
  jobPercent: number
  activityLog: ActivityLogEntry[]
  errorText: string | null
  projectModels: string[]
  importedGlbName: string | null
  loadingModelFile: string | null
  onNextStep: () => void
  onExport: () => void
  onOptimizeMesh: () => void
  onCancel: () => void
  onLoadProjectModel: (file: string) => void
  onDeleteProjectModel: (file: string) => void
}

export const Step3TopoPanel: React.FC<Step3TopoPanelProps> = (props) => {
  const {
    lang,
    totalTriangles,
    rootIdsCount,
    gameReadiness,
    isActiveModelLod,
    latestOriginalPbrModel,
    lodTargetTriangles,
    setLodTargetTriangles,
    lodFillHoles,
    setLodFillHoles,
    isRunning,
    statusText,
    jobPercent,
    activityLog,
    errorText,
    projectModels,
    importedGlbName,
    loadingModelFile,
    onNextStep,
    onExport,
    onOptimizeMesh,
    onCancel,
    onLoadProjectModel,
    onDeleteProjectModel
  } = props

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3">
      <StepGuideCard
        step={3}
        title={t(lang, 'Check Topology & Export', 'Sjekk topologi & Eksporter')}
        description={t(
          lang,
          'Inspect game-readiness, create lightweight LOD meshes via local ComfyUI, and export a game-ready .GLB.',
          'Sjekk spillklarhet, lag lettere LOD-modeller via lokal ComfyUI, og eksporter spillklar .GLB.'
        )}
        tips={[
          t(lang, 'Use the shading bar in the viewport (PBR / Clay / Albedo / Normal / Wire).', 'Bruk visningslinjen i 3D-visningen (PBR / Leire / Albedo / Normal / Wire).'),
          t(lang, 'Export .GLB for full PBR textures in Blender, Unity, Godot, and Unreal.', 'Eksporter .GLB for fulle PBR-teksturer i Blender, Unity, Godot og Unreal.')
        ]}
        statusLabel={`${totalTriangles.toLocaleString('en-US')} tris`}
        ready={rootIdsCount > 0}
        nextLabel={t(lang, 'Next: Auto-Rigging', 'Neste: Auto-Rigging')}
        onNext={onNextStep}
      />

      <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-100">
            <Layers className="w-3.5 h-3.5 text-sky-400" />
            {t(lang, 'Game-Readiness Inspector', 'Spillklarhet-sjekk')}
          </span>
          <span
            title={t(
              lang,
              'Poly-count tiers: MOBILE ≤ 25k · GAME ≤ 80k · HERO ≤ 250k · HIGH > 250k triangles',
              'Poly-terskler: MOBILE ≤ 25k · GAME ≤ 80k · HERO ≤ 250k · HIGH > 250k triangler'
            )}
            className="text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-sky-300 cursor-help"
          >
            {gameReadiness.polyTier}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 text-[10px]">
          <div className="rounded bg-slate-900 border border-slate-800 p-1.5">
            <div className="text-slate-500">{t(lang, 'Triangles', 'Triangler')}</div>
            <div className="text-slate-100 font-mono font-semibold">
              {gameReadiness.triangleCount.toLocaleString('en-US')}
            </div>
          </div>
          <div className="rounded bg-slate-900 border border-slate-800 p-1.5">
            <div className="text-slate-500">{t(lang, 'Vertices', 'Vertekser')}</div>
            <div className="text-slate-100 font-mono font-semibold">
              {gameReadiness.vertexCount.toLocaleString('en-US')}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-1 text-[9px]">
          {[
            { label: 'UVs', ok: gameReadiness.hasUVs },
            { label: 'Normals', ok: gameReadiness.hasNormals },
            { label: 'Tangents', ok: gameReadiness.hasTangents },
            { label: 'Albedo', ok: gameReadiness.pbrMaps.albedo },
            { label: 'Normal Map', ok: gameReadiness.pbrMaps.normal },
            { label: 'Rough/Metal', ok: gameReadiness.pbrMaps.roughness || gameReadiness.pbrMaps.metalness },
            { label: 'AO', ok: gameReadiness.pbrMaps.ao },
            { label: t(lang, 'Grounded (Y=0)', 'På bakken (Y=0)'), ok: gameReadiness.isGrounded }
          ].map((badge) => (
            <span
              key={badge.label}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
                badge.ok
                  ? 'bg-emerald-950/45 border-emerald-700/60 text-emerald-300'
                  : 'bg-slate-900 border-slate-800 text-slate-500'
              }`}
            >
              {badge.ok && <CheckCircle2 className="w-2.5 h-2.5" />}
              {badge.label}
            </span>
          ))}
        </div>
        <button
          type="button"
          onClick={onExport}
          className="w-full py-2 px-3 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
        >
          <Download className="w-3.5 h-3.5" />
          {t(lang, 'Export (.GLB PBR / .OBJ / .FBX)', 'Eksporter (.GLB PBR / .OBJ / .FBX)')}
        </button>
      </div>

      <div className="rounded-lg border border-sky-900/50 bg-sky-950/15 p-2.5 space-y-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-200">
          <Scissors className="w-3.5 h-3.5 text-sky-400" />
          {t(lang, 'LOD / Decimate Optimizer', 'LOD / Decimate-optimalisering')}
        </div>
        <div className="rounded bg-amber-950/35 border border-amber-700/60 px-2 py-1.5 text-[9px] text-amber-200 leading-relaxed">
          {t(
            lang,
            'Note: ComfyUI DecimateMesh creates a geometry-only LOD copy (UVs & PBR textures are NOT preserved). Your original full-PBR .glb stays safe in models/. Tip: Lower "Target Faces" in Step 2 to generate a lower-poly model WITH baked PBR.',
            'Merk: ComfyUI DecimateMesh lager en geometri-kopi (UV og PBR-teksturer følger IKKE med). Original .glb med full PBR beholdes urørt i models/. Tips: Senk «Mål-triangler» i Steg 2 hvis du vil ha lavere poly MED bakt PBR.'
          )}
        </div>
        {isActiveModelLod && latestOriginalPbrModel && (
          <button
            type="button"
            disabled={loadingModelFile !== null}
            onClick={() => onLoadProjectModel(latestOriginalPbrModel)}
            className="w-full py-1.5 px-2.5 rounded bg-emerald-900/50 hover:bg-emerald-800/60 border border-emerald-600/60 text-emerald-200 text-[10px] font-semibold flex items-center justify-center gap-1.5 transition"
          >
            <RefreshCw className="w-3 h-3" />
            {t(
              lang,
              `Back to original PBR (${latestOriginalPbrModel})`,
              `Tilbake til original PBR (${latestOriginalPbrModel})`
            )}
          </button>
        )}
        <div className="grid grid-cols-3 gap-1">
          {[
            { label: '15k LOD2', value: 15000 },
            { label: '35k LOD1', value: 35000 },
            { label: '60k Game', value: 60000 }
          ].map((p) => (
            <button
              key={p.value}
              type="button"
              onClick={() => setLodTargetTriangles(p.value)}
              className={`py-1 px-1 rounded text-[10px] font-medium border transition ${
                lodTargetTriangles === p.value
                  ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2 text-[10px]">
          <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={lodFillHoles}
              onChange={(e) => setLodFillHoles(e.target.checked)}
              className="accent-sky-500"
            />
            {t(lang, 'Fill small holes', 'Tett små hull')}
          </label>
          <input
            type="number"
            min={1000}
            max={300000}
            step={5000}
            value={lodTargetTriangles}
            onChange={(e) => setLodTargetTriangles(Math.max(1000, Number(e.target.value) || 15000))}
            className="w-24 rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-200 font-mono"
          />
        </div>
        <button
          type="button"
          disabled={isRunning || rootIdsCount === 0}
          onClick={onOptimizeMesh}
          className="w-full py-1.5 px-3 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
        >
          {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Scissors className="w-3.5 h-3.5" />}
          {t(
            lang,
            `Generate ~${Math.round(lodTargetTriangles / 1000)}k LOD`,
            `Lag ~${Math.round(lodTargetTriangles / 1000)}k LOD`
          )}
        </button>
      </div>

      <JobProgressLog
        lang={lang}
        isRunning={isRunning}
        statusText={statusText}
        jobPercent={jobPercent}
        activityLog={activityLog}
        onCancel={onCancel}
      />

      {!isRunning && statusText && !errorText && (
        <p className="text-[10px] text-emerald-300">{statusText}</p>
      )}
      {errorText && (
        <div className="rounded bg-rose-950/60 border border-rose-800/70 px-2.5 py-2 text-[10px] text-rose-200 whitespace-pre-wrap">
          {errorText}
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

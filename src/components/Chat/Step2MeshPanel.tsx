import React from 'react'
import {
  Box,
  ChevronDown,
  ChevronRight,
  Loader2,
  RefreshCw,
  Shuffle,
  Upload,
  Wand2
} from 'lucide-react'
import { AppLanguage, GameAssetGoal, Hi3DResolution } from '../../types/scene'
import { StepGuideCard } from '../Toolbar/StepGuideCard'
import { SavedModelsList } from './SavedModelsList'
import { JobProgressLog } from './JobProgressLog'
import { t } from '../../utils/i18n'

export type TrellisPreset = 'fast' | 'game-ready' | 'max-detail'

interface Step2MeshPanelProps {
  lang: AppLanguage
  assetGoal: GameAssetGoal
  applyAssetGoalPreset: (goal: GameAssetGoal) => void
  referenceImage: string | null
  importedGlbName: string | null
  rootIdsCount: number
  baseMeshModel: 'trellis2' | 'pixal3d'
  setBaseMeshModel: (m: 'trellis2' | 'pixal3d') => void
  trellisPreset: TrellisPreset
  setTrellisPreset: (p: TrellisPreset) => void
  targetTriangles: number
  setTargetTriangles: (n: number) => void
  shapeSteps: number
  setShapeSteps: (n: number) => void
  textureResolution: 2048 | 4096
  setTextureResolution: (n: 2048 | 4096) => void
  pixal3dFov: number
  setPixal3dFov: (n: number) => void
  bakePbrUv: boolean
  setBakePbrUv: (v: boolean) => void
  bakeNormalAndAo: boolean
  setBakeNormalAndAo: (v: boolean) => void
  useRemeshSolid: boolean
  setUseRemeshSolid: (v: boolean) => void
  useDirect3DV3Inline: boolean
  setUseDirect3DV3Inline: (v: boolean) => void
  remeshResolution: 512 | 768
  setRemeshResolution: (n: 512 | 768) => void
  showAdvanced3D: boolean
  setShowAdvanced3D: (fn: (v: boolean) => boolean) => void
  seedMode: 'random' | 'fixed'
  setSeedMode: (m: 'random' | 'fixed') => void
  fixedSeed: number
  setFixedSeed: (n: number) => void
  lastUsedSeed: number | null
  hi3dResolution: Hi3DResolution
  onChangeHi3dResolution: (r: Hi3DResolution) => void
  hi3dDecimate: boolean
  setHi3dDecimate: (v: boolean) => void
  pixal3dInstalled: boolean
  trellisInstalled: boolean
  direct3dInstalled: boolean
  isRunning: boolean
  isRestartingEngine: boolean
  statusText: string
  jobPercent: number
  activityLog: Array<{ time: string; text: string }>
  errorText: string | null
  projectModels: string[]
  loadingModelFile: string | null
  onOpenSettings: () => void
  onNextStep: () => void
  onGenerateBase: () => void
  onOpenGlbImport: () => void
  onRefineDirect3DV3: () => void
  onCancel: () => void
  onRestartEngine: () => void
  onLoadProjectModel: (file: string) => void
  onDeleteProjectModel: (file: string) => void
}

export const Step2MeshPanel: React.FC<Step2MeshPanelProps> = (props) => {
  const {
    lang,
    assetGoal,
    applyAssetGoalPreset,
    referenceImage,
    importedGlbName,
    rootIdsCount,
    baseMeshModel,
    setBaseMeshModel,
    trellisPreset,
    setTrellisPreset,
    targetTriangles,
    setTargetTriangles,
    shapeSteps,
    setShapeSteps,
    textureResolution,
    setTextureResolution,
    pixal3dFov,
    setPixal3dFov,
    bakePbrUv,
    setBakePbrUv,
    bakeNormalAndAo,
    setBakeNormalAndAo,
    useRemeshSolid,
    setUseRemeshSolid,
    useDirect3DV3Inline,
    setUseDirect3DV3Inline,
    remeshResolution,
    setRemeshResolution,
    showAdvanced3D,
    setShowAdvanced3D,
    seedMode,
    setSeedMode,
    fixedSeed,
    setFixedSeed,
    lastUsedSeed,
    hi3dResolution,
    onChangeHi3dResolution,
    hi3dDecimate,
    setHi3dDecimate,
    pixal3dInstalled,
    trellisInstalled,
    direct3dInstalled,
    isRunning,
    isRestartingEngine,
    statusText,
    jobPercent,
    activityLog,
    errorText,
    projectModels,
    loadingModelFile,
    onOpenSettings,
    onNextStep,
    onGenerateBase,
    onOpenGlbImport,
    onRefineDirect3DV3,
    onCancel,
    onRestartEngine,
    onLoadProjectModel,
    onDeleteProjectModel
  } = props

  const selectedModelInstalled = baseMeshModel === 'pixal3d' ? pixal3dInstalled : trellisInstalled

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3">
      <StepGuideCard
        step={2}
        title={t(lang, 'Generate 3D Mesh & PBR', 'Lag 3D-modell & PBR')}
        description={t(
          lang,
          'Turn your Step 1 reference image into a solid 3D mesh with full 2K/4K PBR textures using Pixal3D or TRELLIS.2.',
          'Gjør om referansebildet fra Steg 1 til en solid 3D-modell med fulle 2K/4K PBR-teksturer med Pixal3D eller TRELLIS.2.'
        )}
        tips={[
          t(lang, 'Game Ready (120k) gives the best balance for game engines.', 'Spillklar (120k) gir best balanse for spillmotorer.'),
          t(lang, 'Keep Solid Remesh enabled to prevent holes and missing limbs.', 'Behold Solid Remesh på for å hindre hull og manglende lemmer.')
        ]}
        statusLabel={
          importedGlbName
            ? t(lang, 'Mesh ready', 'Modell klar')
            : referenceImage
            ? t(lang, 'Ready to run', 'Klar til kjøring')
            : t(lang, 'Needs Step 1 image', 'Trenger bilde fra Steg 1')
        }
        ready={Boolean(importedGlbName) || rootIdsCount > 0}
        nextLabel={t(lang, 'Next: Topology & Export', 'Neste: Topologi & Eksport')}
        onNext={onNextStep}
      />

      {/* Beginner 1-click "What are you making?" selector */}
      <div className="space-y-1">
        <div className="text-[10px] font-semibold text-slate-400">
          {t(lang, 'Quick Preset (What are you making?)', 'Hurtigvalg (Hva lager du?)')}
        </div>
        <div className="grid grid-cols-4 gap-1">
          {([
            { id: 'character', labelEn: 'Character', labelNo: 'Karakter' },
            { id: 'hero_character', labelEn: 'Hero/Boss', labelNo: 'Helt/Boss' },
            { id: 'weapon_prop', labelEn: 'Prop/Item', labelNo: 'Våpen/Ting' },
            { id: 'creature', labelEn: 'Creature', labelNo: 'Skapning' }
          ] as Array<{ id: GameAssetGoal; labelEn: string; labelNo: string }>).map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => applyAssetGoalPreset(g.id)}
              className={`py-1 px-1 rounded text-[9px] font-semibold border transition ${
                assetGoal === g.id
                  ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {t(lang, g.labelEn, g.labelNo)}
            </button>
          ))}
        </div>
      </div>

      {/* Base generator */}
      <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-slate-100 flex items-center gap-1.5">
            <Box className="w-3.5 h-3.5 text-sky-400" />
            {t(lang, '1. Base Mesh (Image → 3D)', '1. Base-modell (Bilde → 3D)')}
          </span>
          {!pixal3dInstalled && !trellisInstalled && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="text-[10px] text-amber-300 underline"
            >
              {t(lang, 'Install', 'Installer')}
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={() => (pixal3dInstalled ? setBaseMeshModel('pixal3d') : onOpenSettings())}
            className={`py-1.5 px-2 rounded text-[10px] font-semibold border transition text-left ${
              baseMeshModel === 'pixal3d'
                ? 'bg-emerald-600/25 border-emerald-500 text-emerald-200'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span>Pixal3D</span>
              {!pixal3dInstalled && (
                <span className="text-[8px] text-amber-300 font-normal">8.2 GB</span>
              )}
            </div>
            <div className="text-[8px] font-normal opacity-80">
              {pixal3dInstalled
                ? t(lang, 'Default · Best faces!', 'Standard · Best ansikt!')
                : t(lang, 'Install primary model', 'Installer hovedmodell')}
            </div>
          </button>
          <button
            type="button"
            onClick={() => (trellisInstalled ? setBaseMeshModel('trellis2') : onOpenSettings())}
            className={`py-1.5 px-2 rounded text-[10px] font-semibold border transition text-left ${
              baseMeshModel === 'trellis2'
                ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span>TRELLIS.2</span>
              {!trellisInstalled && (
                <span className="text-[8px] text-slate-400 font-normal">opt.</span>
              )}
            </div>
            <div className="text-[8px] font-normal opacity-80">
              {trellisInstalled
                ? t(lang, 'Optional alternative', 'Valgfritt alternativ')
                : t(lang, 'Optional (not installed)', 'Valgfri (ikke installert)')}
            </div>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1">
          {(['fast', 'game-ready', 'max-detail'] as TrellisPreset[]).map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setTrellisPreset(preset)
                if (preset === 'fast') {
                  setTargetTriangles(50000)
                  setRemeshResolution(512)
                  setShapeSteps(12)
                  setTextureResolution(2048)
                } else if (preset === 'max-detail') {
                  setTargetTriangles(500000)
                  setRemeshResolution(768)
                  setShapeSteps(36)
                  setTextureResolution(4096)
                } else {
                  setTargetTriangles(120000)
                  setRemeshResolution(512)
                  setShapeSteps(24)
                  setTextureResolution(2048)
                }
              }}
              className={`py-1.5 px-1 rounded text-[10px] font-medium border transition ${
                trellisPreset === preset
                  ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {preset === 'fast'
                ? t(lang, 'Fast Preview', 'Rask test')
                : preset === 'game-ready'
                ? t(lang, 'Game Ready ★', 'Spillklar ★')
                : t(lang, 'Hero Quality', 'Hero-kvalitet')}
            </button>
          ))}
        </div>

        <div className="space-y-1.5">
          <label className="flex items-center gap-2 text-[10px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={useRemeshSolid}
              onChange={(e) => setUseRemeshSolid(e.target.checked)}
              className="accent-sky-500"
            />
            {t(
              lang,
              'Watertight Solid Remesh before Decimate (prevents holes & missing limbs)',
              'Tett Solid Remesh før Decimate (hindrer hull og manglende lemmer)'
            )}
          </label>
          {trellisPreset === 'fast' ? (
            <p className="text-[9px] text-amber-300/85 pl-1">
              {t(
                lang,
                'Fast preview outputs untextured geometry only. Choose Game or Hero for full 2K/4K PBR textures.',
                'Fast gir kun geometri uten teksturer. Velg Game eller Hero for full 2K/4K PBR-tekstur.'
              )}
            </p>
          ) : (
            <>
              {direct3dInstalled && (
                <label className="flex items-center gap-2 text-[10px] text-indigo-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useDirect3DV3Inline}
                    onChange={(e) => setUseDirect3DV3Inline(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  {t(
                    lang,
                    'Experimental: Direct3D-V3 1.1 INT8 (best for hard armor; may distort beard/face on color photos)',
                    'Eksperimentell: Direct3D-V3 1.1 INT8 (best for hard rustning; kan gi klumper på ansikt/skjegg fra fargefoto)'
                  )}
                </label>
              )}
              <label className="flex items-center gap-2 text-[10px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bakePbrUv}
                  onChange={(e) => setBakePbrUv(e.target.checked)}
                  className="accent-sky-500"
                />
                {t(
                  lang,
                  `Bake ${textureResolution}px UV PBR Texture (albedo + metallic + roughness)`,
                  `Bake ${textureResolution}px UV PBR-tekstur (farge + metallic + roughness)`
                )}
              </label>
              {bakePbrUv && (
                <label className="flex items-center gap-2 text-[10px] text-slate-300 cursor-pointer pl-4">
                  <input
                    type="checkbox"
                    checked={bakeNormalAndAo}
                    onChange={(e) => setBakeNormalAndAo(e.target.checked)}
                    className="accent-sky-500"
                  />
                  {t(
                    lang,
                    `Also bake Normal Map (${textureResolution}px) + AO (1024px)`,
                    `Bake også Normal Map (${textureResolution}px) + AO (1024px)`
                  )}
                </label>
              )}
            </>
          )}
        </div>

        <div className="flex gap-1.5">
          <button
            type="button"
            disabled={isRunning || !referenceImage || !selectedModelInstalled}
            onClick={onGenerateBase}
            className="flex-1 py-2 px-3 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
          >
            {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Box className="w-3.5 h-3.5" />}
            {baseMeshModel === 'pixal3d'
              ? pixal3dInstalled
                ? t(lang, 'Generate with Pixal3D', 'Lag med Pixal3D')
                : t(lang, 'Install Pixal3D first', 'Installer Pixal3D først')
              : trellisInstalled
              ? t(lang, 'Generate with TRELLIS.2', 'Lag med TRELLIS.2')
              : t(lang, 'Install TRELLIS.2 first', 'Installer TRELLIS.2 først')}
          </button>

          <button
            type="button"
            onClick={onOpenGlbImport}
            className="px-2.5 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10px] flex items-center gap-1"
            title={t(lang, 'Import existing .GLB / .FBX mesh', 'Importer eksisterende .GLB / .FBX-modell')}
          >
            <Upload className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Direct3D-V3 1.1 INT8 Refiner */}
      <div className="rounded-lg border border-indigo-900/60 bg-indigo-950/20 p-2.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-indigo-200 flex items-center gap-1.5">
            <Wand2 className="w-3.5 h-3.5 text-indigo-400" />
            {t(lang, '2. Sharpen Geometry (Direct3D-V3 1.1)', '2. Skarp opp geometri (Direct3D-V3 1.1)')}
          </span>
          {!direct3dInstalled && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="text-[10px] text-amber-300 underline"
            >
              {t(lang, 'Install (4.5 GB)', 'Installer (4,5 GB)')}
            </button>
          )}
        </div>

        <p className="text-[10px] text-slate-300 leading-relaxed">
          {t(
            lang,
            'Native ComfyUI Direct3D-V3 1.1 INT8 refiner — sharpens faces, buckles, hair, straps, and weapon edges. Tip: install it once and check the inline option above to keep full 2K/4K PBR textures!',
            'Innebygget Direct3D-V3 1.1 INT8-forfiner — skarper opp ansikt, spenner, hår, belter og våpenkanter. Tips: huk av i boks 1 over for å beholde full 2K/4K PBR-tekstur!'
          )}
        </p>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onChangeHi3dResolution('1024')}
            className={`p-1.5 rounded text-left border transition ${
              hi3dResolution === '1024'
                ? 'bg-indigo-600/25 border-indigo-400 text-indigo-100'
                : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="text-[10px] font-semibold">1024³ · {t(lang, 'Best Quality', 'Best kvalitet')}</div>
            <div className="text-[9px] opacity-80">INT8 · 512→1024 (12 GB safe)</div>
          </button>
          <button
            type="button"
            onClick={() => onChangeHi3dResolution('512')}
            className={`p-1.5 rounded text-left border transition ${
              hi3dResolution === '512'
                ? 'bg-indigo-600/25 border-indigo-400 text-indigo-100'
                : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="text-[10px] font-semibold">512³ · {t(lang, 'Fast & Safe', 'Rask & trygg')}</div>
            <div className="text-[9px] opacity-80">INT8 · 1-stage</div>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowAdvanced3D((v) => !v)}
          className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-slate-200"
        >
          {showAdvanced3D ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          {t(lang, 'Advanced', 'Avansert')}
        </button>

        {showAdvanced3D && (
          <div className="rounded bg-slate-900/80 border border-slate-800 p-2 space-y-2 text-[10px]">
            <label className="flex items-center justify-between gap-2">
              <span className="text-slate-400">{t(lang, 'PBR Texture Size', 'PBR-tekstur')}</span>
              <select
                value={textureResolution}
                onChange={(e) => setTextureResolution(Number(e.target.value) as 2048 | 4096)}
                className="rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-200"
              >
                <option value={2048}>2048 px ({t(lang, 'Fast', 'Rask')})</option>
                <option value={4096}>4096 px (4K Hero)</option>
              </select>
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-slate-400">{t(lang, 'Shape Steps', 'Form-steg (Shape)')}</span>
              <select
                value={shapeSteps}
                onChange={(e) => setShapeSteps(Number(e.target.value))}
                className="rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-200"
              >
                <option value={12}>12 ({t(lang, 'Fast', 'Rask')})</option>
                <option value={20}>20 ({t(lang, 'Standard', 'Standard')})</option>
                <option value={24}>24 ({t(lang, 'Game Ready', 'Spillklar')})</option>
                <option value={28}>28 ({t(lang, 'Detailed', 'Detaljert')})</option>
                <option value={32}>32 ({t(lang, 'Hero', 'Hero')})</option>
                <option value={36}>36 ({t(lang, 'Hero High', 'Hero høy')})</option>
                <option value={44}>44 ({t(lang, 'Max', 'Maks')})</option>
              </select>
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Pixal3D FOV</span>
              <select
                value={pixal3dFov}
                onChange={(e) => setPixal3dFov(Number(e.target.value))}
                className="rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-200"
              >
                <option value={25}>25° ({t(lang, 'Studio / T-Pose', 'Studio / T-Pose')})</option>
                <option value={35}>35° ({t(lang, 'Portrait (Default)', 'Portrett (Standard)')})</option>
                <option value={49.13}>49.13° ({t(lang, 'Wide (Original)', 'Vidvinkel (Original)')})</option>
              </select>
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Remesh Grid</span>
              <select
                value={remeshResolution}
                onChange={(e) => setRemeshResolution(Number(e.target.value) as 512 | 768)}
                className="rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-200"
              >
                <option value={512}>512 ({t(lang, 'Fast & Clean · 12 GB safe', 'Rask & ren · 12 GB trygg')})</option>
                <option value={768}>768 ({t(lang, 'Official Hero Quality', 'Høyest detaljnivå')})</option>
              </select>
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-slate-400">{t(lang, 'Target Faces (Decimate)', 'Mål-triangler (Decimate)')}</span>
              <input
                type="number"
                step={10000}
                min={10000}
                max={700000}
                value={targetTriangles}
                onChange={(e) => setTargetTriangles(Number(e.target.value))}
                className="w-24 rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-200"
              />
            </label>
            <div className="space-y-1 pt-1 border-t border-slate-800/80">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Seed</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSeedMode(seedMode === 'random' ? 'fixed' : 'random')}
                    className={`px-1.5 py-0.5 rounded border text-[9px] font-medium transition ${
                      seedMode === 'fixed'
                        ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                        : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {seedMode === 'fixed' ? t(lang, 'Fixed', 'Fast') : t(lang, 'Random', 'Tilfeldig')}
                  </button>
                  {seedMode === 'fixed' && (
                    <button
                      type="button"
                      onClick={() => setFixedSeed(Math.floor(Math.random() * 1_000_000_000))}
                      title={t(lang, 'Pick random seed', 'Velg tilfeldig seed')}
                      className="p-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300 hover:text-white"
                    >
                      <Shuffle className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
              {seedMode === 'fixed' && (
                <input
                  type="number"
                  min={0}
                  max={2147483647}
                  value={fixedSeed}
                  onChange={(e) => setFixedSeed(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-200 font-mono"
                />
              )}
              {lastUsedSeed !== null && (
                <div className="flex items-center justify-between text-[9px] text-slate-500">
                  <span>{t(lang, 'Last seed:', 'Siste seed:')} {lastUsedSeed}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setFixedSeed(lastUsedSeed)
                      setSeedMode('fixed')
                    }}
                    className="text-sky-400 hover:underline"
                  >
                    {t(lang, 'Lock', 'Lås')}
                  </button>
                </div>
              )}
            </div>
            <label className="flex items-center gap-2 text-slate-300">
              <input
                type="checkbox"
                checked={hi3dDecimate}
                onChange={(e) => setHi3dDecimate(e.target.checked)}
                className="accent-indigo-500"
              />
              {t(lang, 'Auto-decimate after standalone refine', 'Auto-decimate etter frittstående forfining')}
            </label>
          </div>
        )}

        <button
          type="button"
          disabled={isRunning || !direct3dInstalled || !referenceImage || rootIdsCount === 0}
          onClick={onRefineDirect3DV3}
          className="w-full py-2 px-3 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
        >
          <Wand2 className="w-3.5 h-3.5" />
          {direct3dInstalled
            ? t(
                lang,
                `Refine Clay Only (${hi3dResolution}³ · No Texture)`,
                `Forfin kun geometri (${hi3dResolution}³ · Uten farge)`
              )
            : t(
                lang,
                'Install Direct3D-V3 1.1 in Settings (4.5 GB)',
                'Installer Direct3D-V3 1.1 i Innstillinger (4,5 GB)'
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
        <div className="rounded bg-rose-950/60 border border-rose-800/70 px-2.5 py-2 space-y-2 text-[10px] text-rose-200">
          <p className="whitespace-pre-wrap leading-relaxed">{errorText}</p>
          <button
            type="button"
            disabled={isRestartingEngine}
            onClick={onRestartEngine}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-900/80 hover:bg-rose-800 border border-rose-600/60 text-rose-100 font-medium transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${isRestartingEngine ? 'animate-spin' : ''}`} />
            {isRestartingEngine
              ? t(lang, 'Restarting...', 'Restarter...')
              : t(lang, 'Restart ComfyUI Engine', 'Start ComfyUI på nytt')}
          </button>
        </div>
      )}

      <SavedModelsList
        lang={lang}
        models={projectModels}
        activeName={importedGlbName}
        loadingFile={loadingModelFile}
        onLoad={onLoadProjectModel}
        onDelete={onDeleteProjectModel}
        maxHeightClass="max-h-28"
      />
    </div>
  )
}

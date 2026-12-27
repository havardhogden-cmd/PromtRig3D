import React, { useEffect, useState } from 'react'
import { Sliders, Palette, Move3d, Ruler } from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import { computeObjectDimensions, subscribeSceneRegistry } from '../../utils/sceneRegistry'
import { t } from '../../utils/i18n'

const RAD_TO_DEG = 180 / Math.PI
const DEG_TO_RAD = Math.PI / 180

export const InspectorPanel: React.FC = () => {
  const nodes = useEditorStore((s) => s.nodes)
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const updateNodeTransform = useEditorStore((s) => s.updateNodeTransform)
  const updateNodeMaterial = useEditorStore((s) => s.updateNodeMaterial)
  const updateNodeParameter = useEditorStore((s) => s.updateNodeParameter)
  const scaleObjectToHeightCm = useEditorStore((s) => s.scaleObjectToHeightCm)
  const lang = useEditorStore((s) => s.settings.language)

  const primaryId = selectedIds[0] ?? null
  const node = primaryId ? nodes[primaryId] : null

  const [dims, setDims] = useState<[number, number, number]>([0, 0, 0])
  const [targetHeightInput, setTargetHeightInput] = useState('')

  useEffect(() => {
    if (!primaryId) {
      setDims([0, 0, 0])
      setTargetHeightInput('')
      return
    }
    const measure = () => {
      const d = computeObjectDimensions(primaryId)
      setDims(d)
      setTargetHeightInput(String(Math.round(d[1] * 100)))
    }
    const timer = requestAnimationFrame(measure)
    const unsubscribe = subscribeSceneRegistry(measure)
    return () => {
      cancelAnimationFrame(timer)
      unsubscribe()
    }
  }, [primaryId, nodes])

  // If a child mesh is selected, check its parent group for AI parametric sliders
  const parametricOwner =
    node?.parameters && Object.keys(node.parameters).length > 0
      ? node
      : node?.parentId && nodes[node.parentId]?.parameters
      ? nodes[node.parentId]
      : null

  if (!node) {
    return (
      <div className="flex-1 flex flex-col bg-slate-900">
        <div className="px-2.5 py-2 border-b border-slate-800">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {t(lang, 'Inspector', 'Inspektør')}
          </span>
        </div>
        <div className="flex-1 flex items-center justify-center p-4 text-center text-xs text-slate-500">
          {t(
            lang,
            'Select an object in the 3D viewport or Outliner to edit its transform, materials, and parameters.',
            'Velg et objekt i 3D-visningen eller scene-oversikten for å endre posisjon, materialer og parametere.'
          )}
        </div>
      </div>
    )
  }

  const updateVectorField = (
    field: 'position' | 'rotation' | 'scale',
    axisIndex: 0 | 1 | 2,
    rawVal: string
  ) => {
    const parsed = parseFloat(rawVal)
    if (Number.isNaN(parsed)) return
    const next: [number, number, number] = [...node[field]]
    next[axisIndex] = field === 'rotation' ? parsed * DEG_TO_RAD : parsed
    updateNodeTransform(node.id, { [field]: next }, true)
  }

  const axes = ['X', 'Y', 'Z'] as const

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-slate-900">
      <div className="px-2.5 py-2 border-b border-slate-800 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {t(lang, 'Inspector', 'Inspektør')}
        </span>
        <span className="text-[11px] text-sky-400 font-medium truncate max-w-[160px]">
          {node.name}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
        {/* Dimensions in cm & m + Exact Height Scaler */}
        <section className="bg-slate-950/70 border border-slate-800 rounded-lg p-2 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1 font-semibold text-slate-300">
              <Ruler className="w-3.5 h-3.5 text-sky-400" />
              <span>{t(lang, 'Dimensions (1 unit = 1 m)', 'Dimensjoner (1 enhet = 1 m)')}</span>
            </span>
            <span className="text-[10px] text-slate-400 font-mono">
              {dims[1].toFixed(2)} m {t(lang, 'tall', 'høy')}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 text-[10px] font-mono text-center">
            <div className="bg-slate-900 rounded py-1 border border-slate-800/80">
              <div className="text-slate-500">{t(lang, 'Height', 'Høyde')}</div>
              <div className="text-sky-300 font-semibold">{dims[1].toFixed(2)} m</div>
              <div className="text-[9px] text-slate-400">{Math.round(dims[1] * 100)} cm</div>
            </div>
            <div className="bg-slate-900 rounded py-1 border border-slate-800/80">
              <div className="text-slate-500">{t(lang, 'Width', 'Bredde')}</div>
              <div className="text-slate-200">{dims[0].toFixed(2)} m</div>
              <div className="text-[9px] text-slate-400">{Math.round(dims[0] * 100)} cm</div>
            </div>
            <div className="bg-slate-900 rounded py-1 border border-slate-800/80">
              <div className="text-slate-500">{t(lang, 'Depth', 'Dybde')}</div>
              <div className="text-slate-200">{dims[2].toFixed(2)} m</div>
              <div className="text-[9px] text-slate-400">{Math.round(dims[2] * 100)} cm</div>
            </div>
          </div>

          <div className="flex flex-wrap gap-1 pt-0.5">
            {[
              { label: t(lang, 'Prop 0.5m', 'Ting 0.5m'), cm: 50 },
              { label: t(lang, 'Weapon 1.1m', 'Våpen 1.1m'), cm: 110 },
              { label: t(lang, 'Human 1.8m', 'Menneske 1.8m'), cm: 180 },
              { label: t(lang, 'Boss 2.2m', 'Boss 2.2m'), cm: 220 },
              { label: t(lang, 'Giant 2.8m', 'Kjempe 2.8m'), cm: 280 }
            ].map((p) => (
              <button
                key={p.cm}
                type="button"
                onClick={() => scaleObjectToHeightCm(node.id, p.cm)}
                className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-sky-950/70 border border-slate-800 hover:border-sky-600/60 text-[9px] text-slate-300 hover:text-sky-200 transition"
                title={t(lang, `Scale to ${p.cm} cm (keeps Y=0 grounded)`, `Skaler til ${p.cm} cm (beholder Y=0)`)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              const cm = parseFloat(targetHeightInput)
              if (!Number.isNaN(cm) && cm > 0) {
                scaleObjectToHeightCm(node.id, cm)
              }
            }}
            className="flex items-center gap-1.5 pt-0.5"
          >
            <label className="text-[10px] text-slate-400 shrink-0">
              {t(lang, 'Scale height (cm):', 'Skaler høyde (cm):')}
            </label>
            <input
              type="number"
              min={1}
              step={1}
              value={targetHeightInput}
              onChange={(e) => setTargetHeightInput(e.target.value)}
              className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-slate-100 font-mono focus:outline-none focus:border-sky-500"
            />
            <button
              type="submit"
              className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-medium transition"
            >
              {t(lang, 'Apply', 'Bruk')}
            </button>
          </form>
        </section>

        {/* Transform Section */}
        <section className="space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
            <Move3d className="w-3.5 h-3.5 text-sky-400" />
            <span>{t(lang, 'Transform', 'Transformasjon')}</span>
          </div>

          {/* Position */}
          <div className="space-y-1">
            <div className="text-[10px] text-slate-400">{t(lang, 'Position (m)', 'Posisjon (m)')}</div>
            <div className="grid grid-cols-3 gap-1">
              {axes.map((axis, idx) => (
                <label key={axis} className="flex items-center bg-slate-950 border border-slate-800 rounded px-1.5 py-0.5">
                  <span className="text-[10px] font-semibold text-slate-500 mr-1">{axis}</span>
                  <input
                    type="number"
                    step={0.05}
                    value={Number(node.position[idx].toFixed(3))}
                    onChange={(e) => updateVectorField('position', idx as 0 | 1 | 2, e.target.value)}
                    className="w-full bg-transparent text-[11px] text-slate-200 focus:outline-none font-mono"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Rotation (Degrees) */}
          <div className="space-y-1">
            <div className="text-[10px] text-slate-400">{t(lang, 'Rotation (°)', 'Rotasjon (°)')}</div>
            <div className="grid grid-cols-3 gap-1">
              {axes.map((axis, idx) => (
                <label key={axis} className="flex items-center bg-slate-950 border border-slate-800 rounded px-1.5 py-0.5">
                  <span className="text-[10px] font-semibold text-slate-500 mr-1">{axis}</span>
                  <input
                    type="number"
                    step={1}
                    value={Number((node.rotation[idx] * RAD_TO_DEG).toFixed(1))}
                    onChange={(e) => updateVectorField('rotation', idx as 0 | 1 | 2, e.target.value)}
                    className="w-full bg-transparent text-[11px] text-slate-200 focus:outline-none font-mono"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Scale */}
          <div className="space-y-1">
            <div className="text-[10px] text-slate-400">{t(lang, 'Scale', 'Skala')}</div>
            <div className="grid grid-cols-3 gap-1">
              {axes.map((axis, idx) => (
                <label key={axis} className="flex items-center bg-slate-950 border border-slate-800 rounded px-1.5 py-0.5">
                  <span className="text-[10px] font-semibold text-slate-500 mr-1">{axis}</span>
                  <input
                    type="number"
                    step={0.05}
                    value={Number(node.scale[idx].toFixed(3))}
                    onChange={(e) => updateVectorField('scale', idx as 0 | 1 | 2, e.target.value)}
                    className="w-full bg-transparent text-[11px] text-slate-200 focus:outline-none font-mono"
                  />
                </label>
              ))}
            </div>
          </div>
        </section>

        {/* PBR Material Section (for meshes/primitives/csg) */}
        {node.material && (
          <section className="space-y-2.5 pt-2 border-t border-slate-800">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
              <Palette className="w-3.5 h-3.5 text-sky-400" />
              <span>{t(lang, 'Material (PBR)', 'Materiale (PBR)')}</span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400">{t(lang, 'Base Color', 'Grunnfarge')}</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={node.material.color}
                  onChange={(e) => updateNodeMaterial(node.id, { color: e.target.value })}
                  className="w-6 h-6 rounded bg-transparent border border-slate-700 cursor-pointer"
                />
                <span className="text-[11px] font-mono text-slate-300 uppercase">
                  {node.material.color}
                </span>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Roughness</span>
                <span className="font-mono text-slate-300">{node.material.roughness.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={node.material.roughness}
                onChange={(e) =>
                  updateNodeMaterial(node.id, { roughness: parseFloat(e.target.value) })
                }
                className="w-full h-1.5 bg-slate-800 rounded-lg cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Metalness</span>
                <span className="font-mono text-slate-300">{node.material.metalness.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={node.material.metalness}
                onChange={(e) =>
                  updateNodeMaterial(node.id, { metalness: parseFloat(e.target.value) })
                }
                className="w-full h-1.5 bg-slate-800 rounded-lg cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-slate-400">{t(lang, 'Emissive Color', 'Glødefarge')}</span>
              <input
                type="color"
                value={node.material.emissive}
                onChange={(e) => updateNodeMaterial(node.id, { emissive: e.target.value })}
                className="w-6 h-6 rounded bg-transparent border border-slate-700 cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">{t(lang, 'Emissive Intensity', 'Glødestyrke')}</span>
                <span className="font-mono text-slate-300">
                  {node.material.emissiveIntensity.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={5}
                step={0.05}
                value={node.material.emissiveIntensity}
                onChange={(e) =>
                  updateNodeMaterial(node.id, { emissiveIntensity: parseFloat(e.target.value) })
                }
                className="w-full h-1.5 bg-slate-800 rounded-lg cursor-pointer"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={node.material.flatShading}
                onChange={(e) => updateNodeMaterial(node.id, { flatShading: e.target.checked }, true)}
                className="rounded border-slate-700 bg-slate-950 text-sky-500"
              />
              <span>Flat Shading (Low-Poly)</span>
            </label>
          </section>
        )}

        {/* Dynamic AI Parametric Sliders */}
        {parametricOwner && parametricOwner.parameters && (
          <section className="space-y-2.5 pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                <Sliders className="w-3.5 h-3.5 text-sky-400" />
                <span>AI Parameters</span>
              </div>
              <span className="text-[10px] text-slate-500 truncate max-w-[110px]">
                {parametricOwner.name}
              </span>
            </div>

            <div className="space-y-2.5">
              {Object.entries(parametricOwner.parameters)
                .filter(([, def]) => def && typeof def.value === 'number')
                .map(([key, def]) => (
                <div key={key} className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-300">{def.label || key}</span>
                    <span className="font-mono text-sky-400">{def.value}</span>
                  </div>
                  <input
                    type="range"
                    min={def.min}
                    max={def.max}
                    step={def.step}
                    value={def.value}
                    onChange={(e) =>
                      updateNodeParameter(parametricOwner.id, key, parseFloat(e.target.value))
                    }
                    className="w-full h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                  />
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

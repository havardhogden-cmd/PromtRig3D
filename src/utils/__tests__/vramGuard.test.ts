import { describe, expect, it } from 'vitest'
import {
  buildGpuVramReport,
  classifyGpuProcess,
  evaluateVramPreFlight
} from '../vramGuard'

describe('vramGuard', () => {
  it('classifies system, comfyui, self, and groups user apps with summed VRAM', () => {
    const selfPids = new Set([19944])
    expect(classifyGpuProcess({ pid: 11492, processName: 'dwm' , vramMb: 700 }, selfPids).category).toBe('system')
    expect(classifyGpuProcess({ pid: 19064, processName: 'explorer', vramMb: 50 }, selfPids).category).toBe('system')
    expect(
      classifyGpuProcess(
        {
          pid: 6124,
          processName: 'python',
          exePath: 'C:\\VSProjects\\3dGameArtist\\local-3d-engine\\python_embeded\\python.exe',
          vramMb: 9500
        },
        selfPids
      ).category
    ).toBe('comfyui')
    expect(classifyGpuProcess({ pid: 19944, processName: 'electron', vramMb: 300 }, selfPids).category).toBe('self')

    const report = buildGpuVramReport(
      { name: 'RTX 4070 Ti', totalMb: 12282, usedMb: 11000, freeMb: 1282 },
      [
        { pid: 11492, processName: 'dwm', vramMb: 700 },
        { pid: 6124, processName: 'python', exePath: 'C:\\app\\local-3d-engine\\python.exe', vramMb: 9000 },
        { pid: 19944, processName: 'electron', vramMb: 300 },
        { pid: 1001, processName: 'msedge', vramMb: 250 },
        { pid: 1002, processName: 'msedge', vramMb: 350, windowTitle: 'YouTube' },
        { pid: 2001, processName: 'blender', vramMb: 400 }
      ],
      [19944]
    )

    expect(report.comfyUsedMb).toBe(9000)
    expect(report.selfUsedMb).toBe(300)
    expect(report.externalAppsUsedMb).toBe(1000)
    const edge = report.processes.find((p) => p.name === 'Microsoft Edge')
    expect(edge?.vramMb).toBe(600)
    expect(edge?.pids).toEqual([1001, 1002])
  })

  it('returns ok when ComfyUI itself holds cached VRAM that will be cleared automatically', () => {
    const report = buildGpuVramReport(
      { name: 'RTX 4070 Ti', totalMb: 12282, usedMb: 11200, freeMb: 1082 },
      [
        { pid: 6124, processName: 'python', exePath: 'C:\\app\\local-3d-engine\\python.exe', vramMb: 9500 },
        { pid: 11492, processName: 'dwm', vramMb: 700 },
        { pid: 19944, processName: 'electron', vramMb: 300 },
        { pid: 3001, processName: 'Discord', vramMb: 120 }
      ],
      [19944]
    )

    const evalRes = evaluateVramPreFlight(report, 'comfy-anim')
    expect(evalRes.status).toBe('ok')
    expect(evalRes.effectiveAvailableMb).toBeGreaterThanOrEqual(9500)
  })

  it('warns critically with sorted user_app suggestions and never suggests system/self/comfyui', () => {
    const report = buildGpuVramReport(
      { name: 'RTX 4070 Ti', totalMb: 12282, usedMb: 11200, freeMb: 1082 },
      [
        { pid: 11492, processName: 'dwm', vramMb: 800 },
        { pid: 6124, processName: 'python', exePath: 'C:\\app\\local-3d-engine\\python.exe', vramMb: 4000 },
        { pid: 19944, processName: 'electron', vramMb: 300 },
        { pid: 4001, processName: 'blender', vramMb: 3500 },
        { pid: 4002, processName: 'msedge', vramMb: 600 },
        { pid: 4003, processName: 'Discord', vramMb: 20 }
      ],
      [19944]
    )

    const evalRes = evaluateVramPreFlight(report, 'comfy-anim')
    expect(evalRes.status).toBe('critical')
    expect(evalRes.suggestedAppsToClose.map((p) => p.name)).toEqual([
      'Blender',
      'Microsoft Edge'
    ])
    expect(evalRes.reclaimableByClosingMb).toBe(4100)
    expect(evalRes.suggestedAppsToClose.every((p) => p.category === 'user_app')).toBe(true)
  })
})

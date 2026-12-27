import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { URL } from 'node:url'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js'
import { z } from 'zod'

export interface RendererBridge {
  getSceneState: () => Promise<unknown>
  executeBuilder: (payload: {
    builderCode: string
    parameters?: Record<string, unknown>
    action: 'create' | 'modify_selected' | 'add_parts'
    name?: string
  }) => Promise<{ success: boolean; error?: string; summary?: unknown }>
  transformObject: (payload: {
    target: string
    position?: [number, number, number]
    rotation?: [number, number, number]
    scale?: [number, number, number]
  }) => Promise<{ success: boolean; error?: string; summary?: unknown }>
  exportModel: (payload: {
    outputPath: string
    pivotBottomCenter?: boolean
    selectedOnly?: boolean
  }) => Promise<{ success: boolean; base64Data?: string; error?: string }>
}

export interface McpStatus {
  running: boolean
  port: number
  host: string
  error?: string
}

function validateGlbOutputPath(outputPath: string): { valid: boolean; normalized?: string; error?: string } {
  if (!outputPath || typeof outputPath !== 'string') {
    return { valid: false, error: 'outputPath must be a non-empty string' }
  }
  const trimmed = outputPath.trim()
  if (trimmed.includes('\0')) {
    return { valid: false, error: 'Invalid null byte in outputPath' }
  }
  const ext = path.extname(trimmed).toLowerCase()
  if (ext !== '.glb') {
    return { valid: false, error: `Invalid file extension "${ext}". outputPath must end with .glb` }
  }
  return { valid: true, normalized: path.resolve(trimmed) }
}

const MAX_BODY_BYTES = 10 * 1024 * 1024

class HttpBodyError extends Error {
  statusCode: number
  constructor(statusCode: number, message: string) {
    super(message)
    this.statusCode = statusCode
  }
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.length
    if (total > MAX_BODY_BYTES) {
      throw new HttpBodyError(413, 'Request body too large (max 10 MB).')
    }
    chunks.push(buf)
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim()
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new HttpBodyError(400, 'JSON request body must be an object.')
    }
    return parsed as Record<string, unknown>
  } catch (err) {
    if (err instanceof HttpBodyError) throw err
    throw new HttpBodyError(400, 'Invalid JSON in request body.')
  }
}

const EXECUTE_BODY_SCHEMA = z.object({
  action: z.enum(['create', 'modify_selected', 'add_parts']).default('create'),
  builderCode: z.string().min(1),
  parameters: z.record(z.string(), z.unknown()).optional(),
  name: z.string().optional()
})

const TRANSFORM_BODY_SCHEMA = z.object({
  target: z.string().min(1),
  position: z.tuple([z.number(), z.number(), z.number()]).optional(),
  rotation: z.tuple([z.number(), z.number(), z.number()]).optional(),
  scale: z.tuple([z.number(), z.number(), z.number()]).optional()
})

const LOCALHOST_ORIGIN_RE = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i
const LOCALHOST_HOST_RE = /^(127\.0\.0\.1|localhost)(:\d+)?$/i

function getAllowedLocalOrigin(req: http.IncomingMessage): string | undefined {
  const origin = req.headers.origin
  if (typeof origin === 'string' && LOCALHOST_ORIGIN_RE.test(origin)) {
    return origin
  }
  return undefined
}

function isAllowedLocalRequest(req: http.IncomingMessage): boolean {
  const host = req.headers.host
  if (typeof host === 'string' && !LOCALHOST_HOST_RE.test(host.trim())) {
    return false
  }
  const origin = req.headers.origin
  if (typeof origin === 'string' && !LOCALHOST_ORIGIN_RE.test(origin.trim())) {
    return false
  }
  return true
}

function sendJson(res: http.ServerResponse, statusCode: number, data: unknown, allowOrigin?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8'
  }
  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
    headers['Access-Control-Allow-Headers'] = 'Content-Type'
  }
  res.writeHead(statusCode, headers)
  res.end(JSON.stringify(data))
}

export class PromptRig3DMcpServer {
  private server: http.Server | null = null
  private transports = new Map<string, SSEServerTransport>()
  private status: McpStatus = { running: false, port: 3845, host: '127.0.0.1' }
  private bridge: RendererBridge

  constructor(bridge: RendererBridge) {
    this.bridge = bridge
  }

  public getStatus(): McpStatus {
    return { ...this.status }
  }

  private createMcpInstance(): McpServer {
    const mcp = new McpServer({
      name: 'promptrig3d',
      version: '1.0.0'
    })

    mcp.tool(
      'get_scene_state',
      'Returnerer liste over alle objekter i 3D-scenen, posisjoner, rotasjon, skala, dimensjoner og hva som er markert.',
      {},
      async () => {
        const state = await this.bridge.getSceneState()
        return {
          content: [{ type: 'text', text: JSON.stringify(state, null, 2) }]
        }
      }
    )

    mcp.tool(
      'generate_or_update_model',
      'Generer eller oppdater en 3D-modell i PromptRig3D ved hjelp av en synkron Three.js builderCode-funksjonskropp som tar (THREE, params) og returnerer en THREE.Group.',
      {
        action: z.enum(['create', 'modify_selected', 'add_parts']),
        builderCode: z
          .string()
          .describe('Ren synkron JavaScript-funksjonskropp for (THREE, params) som returnerer THREE.Group'),
        parameters: z
          .record(
            z.string(),
            z.object({
              value: z.number(),
              min: z.number(),
              max: z.number(),
              step: z.number(),
              label: z.string()
            })
          )
          .optional()
          .describe('Parametriske tall-verdier for sliders i Inspector'),
        name: z.string().optional().describe('Valgfritt navn på rotgruppen')
      },
      async ({ action, builderCode, parameters, name }) => {
        const result = await this.bridge.executeBuilder({
          action,
          builderCode,
          parameters,
          name
        })
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          isError: !result.success
        }
      }
    )

    mcp.tool(
      'transform_object',
      'Flytter, roterer (radianer) eller skalerer et navngitt objekt eller id i scenen.',
      {
        target: z.string().describe('Objektets id eller navn i scenen'),
        position: z.tuple([z.number(), z.number(), z.number()]).optional(),
        rotation: z.tuple([z.number(), z.number(), z.number()]).optional(),
        scale: z.tuple([z.number(), z.number(), z.number()]).optional()
      },
      async ({ target, position, rotation, scale }) => {
        const result = await this.bridge.transformObject({ target, position, rotation, scale })
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          isError: !result.success
        }
      }
    )

    mcp.tool(
      'export_model',
      'Eksporterer hele scenen eller valgt objekt som .glb/.gltf direkte til en oppgitt lokal filsti.',
      {
        outputPath: z.string().describe('Lokal filsti som må slutte på .glb eller .gltf'),
        pivotBottomCenter: z.boolean().optional().default(true),
        selectedOnly: z.boolean().optional().default(false)
      },
      async ({ outputPath, pivotBottomCenter, selectedOnly }) => {
        const validation = validateGlbOutputPath(outputPath)
        if (!validation.valid || !validation.normalized) {
          return {
            content: [{ type: 'text', text: JSON.stringify({ success: false, error: validation.error }) }],
            isError: true
          }
        }
        const exported = await this.bridge.exportModel({
          outputPath: validation.normalized,
          pivotBottomCenter,
          selectedOnly
        })
        if (!exported.success || !exported.base64Data) {
          return {
            content: [{ type: 'text', text: JSON.stringify({ success: false, error: exported.error ?? 'Export failed' }) }],
            isError: true
          }
        }
        await fs.mkdir(path.dirname(validation.normalized), { recursive: true })
        await fs.writeFile(validation.normalized, Buffer.from(exported.base64Data, 'base64'))
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ success: true, filePath: validation.normalized }, null, 2)
            }
          ]
        }
      }
    )

    return mcp
  }

  public async start(port = 3845): Promise<void> {
    if (this.server) {
      await this.stop()
    }

    this.status = { running: false, port, host: '127.0.0.1' }

    const httpServer = http.createServer(async (req, res) => {
      const allowOrigin = getAllowedLocalOrigin(req)
      try {
        if (!isAllowedLocalRequest(req)) {
          sendJson(res, 403, { error: 'Forbidden origin or host' })
          return
        }

        if (req.method === 'OPTIONS') {
          const headers: Record<string, string> = {}
          if (allowOrigin) {
            headers['Access-Control-Allow-Origin'] = allowOrigin
            headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
            headers['Access-Control-Allow-Headers'] = 'Content-Type'
          }
          res.writeHead(204, headers)
          res.end()
          return
        }

        const reqUrl = new URL(req.url ?? '/', `http://127.0.0.1:${port}`)

        if (req.method === 'GET' && reqUrl.pathname === '/api/health') {
          sendJson(res, 200, { status: 'ok', service: 'PromptRig3D', port }, allowOrigin)
          return
        }

        if (req.method === 'GET' && reqUrl.pathname === '/sse') {
          const transport = new SSEServerTransport('/messages', res)
          this.transports.set(transport.sessionId, transport)
          res.on('close', () => {
            this.transports.delete(transport.sessionId)
          })
          const mcp = this.createMcpInstance()
          await mcp.connect(transport)
          return
        }

        if (req.method === 'POST' && reqUrl.pathname === '/messages') {
          const sessionId = reqUrl.searchParams.get('sessionId') ?? ''
          const transport = this.transports.get(sessionId)
          if (!transport) {
            sendJson(res, 404, { error: 'Unknown MCP sessionId' }, allowOrigin)
            return
          }
          await transport.handlePostMessage(req, res)
          return
        }

        if (req.method === 'GET' && reqUrl.pathname === '/api/scene') {
          const state = await this.bridge.getSceneState()
          sendJson(res, 200, state, allowOrigin)
          return
        }

        if (req.method === 'POST' && reqUrl.pathname === '/api/execute') {
          const body = await readJsonBody(req)
          const parsed = EXECUTE_BODY_SCHEMA.safeParse(body)
          if (!parsed.success) {
            sendJson(res, 400, { success: false, error: parsed.error.message }, allowOrigin)
            return
          }
          const result = await this.bridge.executeBuilder(parsed.data)
          sendJson(res, result.success ? 200 : 400, result, allowOrigin)
          return
        }

        if (req.method === 'POST' && reqUrl.pathname === '/api/transform') {
          const body = await readJsonBody(req)
          const parsed = TRANSFORM_BODY_SCHEMA.safeParse(body)
          if (!parsed.success) {
            sendJson(res, 400, { success: false, error: parsed.error.message }, allowOrigin)
            return
          }
          const result = await this.bridge.transformObject(parsed.data)
          sendJson(res, result.success ? 200 : 400, result, allowOrigin)
          return
        }

        if (req.method === 'POST' && reqUrl.pathname === '/api/export') {
          const body = await readJsonBody(req)
          const outputPath = String(body.outputPath ?? '')
          const validation = validateGlbOutputPath(outputPath)
          if (!validation.valid || !validation.normalized) {
            sendJson(res, 400, { success: false, error: validation.error }, allowOrigin)
            return
          }
          const exported = await this.bridge.exportModel({
            outputPath: validation.normalized,
            pivotBottomCenter: body.pivotBottomCenter !== false,
            selectedOnly: body.selectedOnly === true
          })
          if (!exported.success || !exported.base64Data) {
            sendJson(res, 500, { success: false, error: exported.error ?? 'Export failed' }, allowOrigin)
            return
          }
          await fs.mkdir(path.dirname(validation.normalized), { recursive: true })
          await fs.writeFile(validation.normalized, Buffer.from(exported.base64Data, 'base64'))
          sendJson(res, 200, { success: true, filePath: validation.normalized }, allowOrigin)
          return
        }

        sendJson(res, 404, { error: 'Not found' }, allowOrigin)
      } catch (err) {
        const statusCode = err instanceof HttpBodyError ? err.statusCode : 500
        const message = err instanceof Error ? err.message : String(err)
        if (!res.headersSent) {
          sendJson(res, statusCode, { error: message }, allowOrigin)
        }
      }
    })

    await new Promise<void>((resolve) => {
      httpServer.once('error', (err) => {
        this.status = { running: false, port, host: '127.0.0.1', error: err.message }
        resolve()
      })
      httpServer.listen(port, '127.0.0.1', () => {
        this.server = httpServer
        this.status = { running: true, port, host: '127.0.0.1' }
        resolve()
      })
    })
  }

  public async stop(): Promise<void> {
    for (const transport of this.transports.values()) {
      try {
        await transport.close()
      } catch {
        // Ignore close errors during shutdown
      }
    }
    this.transports.clear()

    if (this.server) {
      const srv = this.server
      this.server = null
      if (typeof srv.closeAllConnections === 'function') {
        srv.closeAllConnections()
      }
      await new Promise<void>((resolve) => {
        srv.close(() => resolve())
      })
    }
    this.status = { running: false, port: this.status.port, host: '127.0.0.1' }
  }

  public async restart(port: number): Promise<void> {
    await this.stop()
    await this.start(port)
  }
}

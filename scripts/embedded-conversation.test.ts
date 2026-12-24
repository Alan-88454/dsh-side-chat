import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { expect, test, vi } from 'vitest'
import { apply } from '../src/index.ts'
import { SUBCHAT_PREFS_DEFAULTS } from '../src/settings-shared.ts'

test('panelRenderer defaults to embedded', () => {
  expect(SUBCHAT_PREFS_DEFAULTS.panelRenderer).toBe('embedded')
})

test('installArchiveGuard re-archives side chat when turn/end fires from embedded composer outside sidechat.followup', async () => {
  process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'dsh-side-chat-emb-'))
  let route: any
  const agentListeners = new Map<string, Array<() => void>>()
  let resolveIdle!: () => void
  const archiveSession = vi.fn(async () => {})
  const unarchiveSession = vi.fn(async () => {})

  const parentAgent: any = {
    id: 'parent-1',
    options: { provider: 'p1', model: 'm1' },
    session: { id: 'parent-1', header: { cwd: '/repo' }, requestHeader: () => ({ config: { provider: 'p1', model: 'm1' } }) },
    ctx: {},
    inject: vi.fn(),
  }

  const ctx: any = {
    fiber: { entry: { options: { id: 'sc' } } },
    settings: {
      configure: vi.fn(() => () => {}),
      describe: () => [{ ns: 'sc', value: { ...SUBCHAT_PREFS_DEFAULTS }, revision: 0 }],
      update: vi.fn(),
    },
    webServer: {
      host: '127.0.0.1',
      protocol: 'http:',
      register: (r: any) => { route = r; return () => {} },
    },
    workspaceRegistry: {
      archiveSession,
      unarchiveSession,
    },
    sessionQuery: {
      readSession: vi.fn(async () => ({ events: [] })),
      listSessions: vi.fn(async () => ({ items: [] })),
    },
    sessions: {
      get: vi.fn(),
      list: vi.fn(() => []),
    },
    agentPresets: {
      composeFrom: vi.fn(),
    },
    agents: {
      get: (id: string) => (id === 'parent-1' ? parentAgent : undefined),
      create: vi.fn(async (opts: any) => {
        const agentCtx: any = {
          on: (event: string, fn: () => void) => {
            const list = agentListeners.get(event) ?? []
            list.push(fn)
            agentListeners.set(event, list)
            return () => {}
          },
          get: () => undefined,
        }
        opts.setup?.(agentCtx)
        return {
          agent: {
            id: opts.sessionId,
            options: opts.agentOptions,
            session: { id: opts.sessionId, header: opts.meta, append: vi.fn() },
            ctx: agentCtx,
            inject: vi.fn(),
            followup: vi.fn(),
            whenIdle: () => new Promise<void>((r) => { resolveIdle = r }),
            cancel: vi.fn(),
          },
          dispose: vi.fn(async () => {}),
        }
      }),
    },
    permissionPresets: {
      list: () => [],
      current: () => 'auto',
      set: vi.fn(),
    },
    attachments: {
      imageLimits: { mediaTypes: ['image/png'], maxImageBytes: 1024, maxImagesPerMessage: 4, maxMessageImageBytes: 4096, maxImagePixels: 1000 },
      saveImage: vi.fn(),
      readImage: vi.fn(),
    },
    llm: { list: () => [] },
    commands: { list: () => [], execute: vi.fn(), register: vi.fn(() => () => {}) },
    effect: (fn: () => void) => { fn() },
    inject: (_deps: unknown, fn: (c: unknown) => void) => { fn(ctx) },
    on: () => () => {},
    get: () => undefined,
  }

  apply(ctx)

  const req = Object.assign(Readable.from([JSON.stringify({
    parentSessionId: 'parent-1',
    content: [{ type: 'text', text: '测试嵌入式归档保护' }],
    lookupEnabled: false,
  })]), {
    method: 'POST',
    url: '/sidechat/api/sidechat.start',
    headers: { host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
  })
  let status = 0
  let payload = ''
  await route.handler(req, {
    writeHead: (code: number) => { status = code },
    end: (chunk?: string) => { if (chunk) payload += chunk },
  })
  expect(status).toBe(200)
  const started = JSON.parse(payload)
  expect(started.ok).toBe(true)
  const childId: string = started.value.childId

  // While the initial turn is still running (pendingTurns === 1), firing turn/end
  // must NOT prematurely archive the session.
  const turnEndHandlers = agentListeners.get('turn/end') ?? []
  expect(turnEndHandlers.length).toBeGreaterThan(0)
  for (const fn of turnEndHandlers) fn()
  await Promise.resolve()
  expect(archiveSession).not.toHaveBeenCalled()

  // Settle initial turn -> archived once
  resolveIdle()
  await new Promise((r) => setTimeout(r, 10))
  expect(archiveSession).toHaveBeenCalledTimes(1)
  expect(archiveSession).toHaveBeenLastCalledWith(childId)

  // Now simulate a follow-up sent directly from the official embedded composer
  // (pendingTurns === 0): when turn/end fires, the guard re-archives immediately.
  for (const fn of turnEndHandlers) fn()
  await new Promise((r) => setTimeout(r, 10))
  expect(archiveSession).toHaveBeenCalledTimes(2)
  expect(archiveSession).toHaveBeenLastCalledWith(childId)
})

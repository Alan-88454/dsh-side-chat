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

test('installArchiveGuard unarchives on agent/pre-step and re-archives on agent/status idle for legacy (non-native) embedded side chats', async () => {
  process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'dsh-side-chat-emb-'))
  let route: any
  const agentListeners = new Map<string, Array<(...args: any[]) => any>>()
  const preStepOptions: Array<unknown> = []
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
        // Simulate an older DSH runtime that does not accept origin: 'side'
        if (opts.meta?.origin === 'side') {
          throw new Error('unsupported origin: side')
        }
        const agentCtx: any = {
          on: (event: string, fn: (...args: any[]) => any, options?: unknown) => {
            const list = agentListeners.get(event) ?? []
            list.push(fn)
            agentListeners.set(event, list)
            if (event === 'agent/pre-step') preStepOptions.push(options)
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
  }, { principal: { kind: 'owner' } })
  expect(status).toBe(200)
  const started = JSON.parse(payload)
  expect(started.ok).toBe(true)
  const childId: string = started.value.childId

  // Pre-step guard must register with { prepend: true } so it runs before ArchivedSessionGate.
  const preStepHandlers = agentListeners.get('agent/pre-step') ?? []
  expect(preStepHandlers.length).toBeGreaterThan(0)
  expect(preStepOptions[0]).toEqual({ prepend: true })

  // While the initial turn is still running (pendingTurns === 1), firing agent/status
  // idle or session/event turn/end must NOT prematurely archive the session.
  const statusHandlers = agentListeners.get('agent/status') ?? []
  const sessionEventHandlers = agentListeners.get('session/event') ?? []
  expect(statusHandlers.length).toBeGreaterThan(0)
  expect(sessionEventHandlers.length).toBeGreaterThan(0)
  for (const fn of statusHandlers) fn('idle')
  for (const fn of sessionEventHandlers) fn({ id: childId }, { type: 'turn/end' })
  await Promise.resolve()
  expect(archiveSession).not.toHaveBeenCalled()

  // Settle initial turn -> archived once
  resolveIdle()
  await new Promise((r) => setTimeout(r, 10))
  expect(archiveSession).toHaveBeenCalledTimes(1)
  expect(archiveSession).toHaveBeenLastCalledWith(childId)

  // Simulate turn 2 submitted directly from the official embedded composer:
  // 1) agent/pre-step unarchives before passing through to next()
  const unarchiveCallsBefore = unarchiveSession.mock.calls.length
  const next = vi.fn(async () => ({ kind: 'continue' }))
  await preStepHandlers[0]({ agent: { id: childId } }, next)
  expect(unarchiveSession.mock.calls.length).toBe(unarchiveCallsBefore + 1)
  expect(next).toHaveBeenCalledTimes(1)

  // 2) when agent/status transitions to idle (pendingTurns === 0), the guard re-archives.
  for (const fn of statusHandlers) fn('idle')
  await new Promise((r) => setTimeout(r, 10))
  expect(archiveSession).toHaveBeenCalledTimes(2)
  expect(archiveSession).toHaveBeenLastCalledWith(childId)
})

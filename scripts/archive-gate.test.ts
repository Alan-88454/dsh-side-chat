/**
 * DSH 0.1.7 admits no model step for a session in the workspace archive set:
 * its archived-session gate answers `{ kind: 'reject' }` on `agent/pre-step`,
 * which ends the turn as `blocked` before the first request. A side chat is
 * archived to stay out of every list, so the host half must lift that archive
 * for exactly as long as a turn has to run and restore it once the agent
 * settles. These tests pin that flow: unarchive strictly before the delivery,
 * no archive while a turn is outstanding, archive again at the last settle.
 */
import { Readable } from 'node:stream'
import { expect, test, vi } from 'vitest'

const home = vi.hoisted(() => `${process.env.TEMP ?? process.env.TMP ?? '/tmp'}/dsh-side-chat-archive-gate-test`)

// Keep the durable record file out of the real harness home.
vi.mock('@deepseek-ai/dsh-home-paths', () => ({
  dshHomePath: (...parts: string[]) => [home, ...parts].join('/'),
}))

// The model-selection installer is a DSH-monorepo export; the request-only
// fallback path is enough here and needs nothing from the agent context.
vi.mock('@deepseek-ai/dsh-agent', () => ({ installModelSelection: undefined }))

const { apply } = await import('../src/index.ts')

interface Harness {
  call: (method: string, payload?: unknown) => Promise<{ status?: number; body: any }>
  log: string[]
  settle: (childId: string) => Promise<void>
  archived: Set<string>
  createCalls: any[]
  runPreStep: (childId: string) => Promise<any>
  emitAgentStatus: (childId: string, status: 'running' | 'idle') => Promise<void>
  disposePlugin: () => Promise<void>
}

function mount(options: {
  failUnarchive?: boolean
  nativeSideOrigin?: boolean
  rejectSideOrigin?: boolean
} = {}): Harness {
  const log: string[] = []
  const idle = new Map<string, Array<() => void>>()
  const agents = new Map<string, any>()
  const archived = new Set<string>()
  const createCalls: any[] = []
  const effectCleanups: Array<() => void> = []
  const preStepListeners: Array<(payload: any, next: () => Promise<any>) => Promise<any>> = [
    // Simulate DSH's global ArchivedSessionGate registered before plugin setup.
    async (payload, next) => {
      const id = payload?.agent?.id
      if (typeof id === 'string' && archived.has(id)) {
        log.push(`gate:reject:${id}`)
        return { kind: 'reject' }
      }
      log.push(`gate:allow:${id}`)
      return next()
    },
  ]
  const statusListeners = new Map<string, Array<(payload: any) => void>>()
  let route: any

  agents.set('parent-1', {
    id: 'parent-1',
    status: 'idle',
    options: { provider: 'hyper', model: 'v4', maxTokens: 4096 },
    session: {
      header: { cwd: 'C:/work' },
      requestHeader: () => ({ config: { provider: 'hyper', model: 'v4', reasoningEffort: 'high' } }),
    },
    ctx: {},
    followup: vi.fn(),
    inject: vi.fn(),
    cancel: vi.fn(),
    whenIdle: async () => {},
  })

  const ctx: any = {
    // The Loader records the owning entry on the FIBER; a bare `ctx.entry` does
    // not exist at runtime (see settingsNamespaceOf).
    fiber: { entry: { options: { id: 'side-chat-entry' } } },
    get: () => undefined,
    inject: () => {},
    effect: (callback: () => unknown, label?: string) => {
      if (label?.includes('re-archive')) return undefined
      const cleanup = callback()
      if (typeof cleanup === 'function') effectCleanups.push(cleanup as () => void)
      return undefined
    },
    agents: {
      get: (id: string) => agents.get(id),
      create: async (createOpts: any) => {
        createCalls.push(createOpts)
        if (options.rejectSideOrigin === true && createOpts.meta?.origin === 'side') {
          throw new Error('Invalid session header origin: side')
        }
        const header = options.nativeSideOrigin === true && createOpts.meta?.origin === 'side'
          ? { ...createOpts.meta }
          : undefined
        const agent = {
          id: createOpts.sessionId,
          status: 'idle',
          options: createOpts.agentOptions,
          session: header === undefined ? { id: createOpts.sessionId } : { id: createOpts.sessionId, header },
          ctx: {},
          followup: () => { log.push(`followup:${createOpts.sessionId}`) },
          inject: vi.fn(),
          cancel: vi.fn(),
          whenIdle: () => new Promise<void>((resolve) => {
            const queue = idle.get(createOpts.sessionId) ?? []
            queue.push(resolve)
            idle.set(createOpts.sessionId, queue)
          }),
        }
        agents.set(createOpts.sessionId, agent)
        createOpts.setup?.({
          on: (event: string, listener: any, opts?: { prepend?: boolean }) => {
            if (event === 'agent/pre-step') {
              if (opts?.prepend) preStepListeners.unshift(listener)
              else preStepListeners.push(listener)
            } else if (event === 'agent/status') {
              const list = statusListeners.get(createOpts.sessionId) ?? []
              list.push(listener)
              statusListeners.set(createOpts.sessionId, list)
            }
          },
        })
        return { agent, dispose: async () => { log.push(`dispose:${createOpts.sessionId}`) } }
      },
    },
    workspaceRegistry: {
      archivedSessionIds: archived,
      archiveSession: async (id: string) => {
        archived.add(id)
        log.push(`archive:${id}`)
      },
      unarchiveSession: async (id: string) => {
        log.push(`unarchive:${id}`)
        if (options.failUnarchive === true) throw new Error('registry unavailable')
        archived.delete(id)
      },
    },
    permissionPresets: { current: () => 'workspace-write', set: () => {} },
    agentPresets: { composeFrom: () => undefined },
    attachments: { imageLimits: { maxImagesPerMessage: 4 } },
    sessions: { get: () => undefined },
    webServer: { register: (registered: unknown) => { route = registered; return () => {} } },
  }

  apply(ctx)

  const flush = async () => {
    await new Promise((resolve) => setImmediate(resolve))
    await new Promise((resolve) => setImmediate(resolve))
  }

  const settle = async (childId: string) => {
    const queue = idle.get(childId) ?? []
    const next = queue.shift()
    idle.set(childId, queue)
    next?.()
    // Let the settle continuation and the queued registry write run.
    await flush()
  }

  const runPreStep = async (childId: string) => {
    const agent = agents.get(childId)
    const dispatch = (index: number): Promise<any> => {
      const fn = preStepListeners[index]
      if (!fn) return Promise.resolve({ kind: 'proceed' })
      return fn({ agent }, () => dispatch(index + 1))
    }
    return dispatch(0)
  }

  const emitAgentStatus = async (childId: string, status: 'running' | 'idle') => {
    const agent = agents.get(childId)
    if (agent) agent.status = status
    for (const listener of statusListeners.get(childId) ?? []) {
      listener({ status })
    }
    await flush()
  }

  const disposePlugin = async () => {
    for (const cleanup of effectCleanups) cleanup()
    await flush()
  }

  const call = async (method: string, payload: unknown = {}) => {
    const req: any = Readable.from([Buffer.from(JSON.stringify(payload))])
    req.headers = { host: 'localhost' }
    req.method = 'POST'
    req.url = `/sidechat/api/${method}`
    let status: number | undefined
    let body: any
    await route.handler(req, {
      writeHead: (code: number) => { status = code },
      end: (chunk: string) => { body = JSON.parse(chunk) },
    }, { principal: { kind: 'owner' } })
    return { status, body }
  }

  return { call, log, settle, archived, createCalls, runPreStep, emitAgentStatus, disposePlugin }
}

test('the first prompt is delivered only after the session is unarchived, and re-archived at settle', async () => {
  const h = mount()
  const started = await h.call('sidechat.start', {
    parentSessionId: 'parent-1',
    content: [{ type: 'text', text: 'hello' }],
  })
  expect(started.status).toBe(200)
  const childId = started.body.value.childId

  // Unarchive strictly precedes the delivery that opens the turn; archiving
  // before it is exactly what DSH 0.1.7 answers with `blocked`.
  expect(h.log).toEqual([`unarchive:${childId}`, `followup:${childId}`])

  await h.settle(childId)
  expect(h.log).toEqual([`unarchive:${childId}`, `followup:${childId}`, `archive:${childId}`])
})

test('a followup sent mid-turn keeps the session unarchived until the last settle', async () => {
  const h = mount()
  const started = await h.call('sidechat.start', {
    parentSessionId: 'parent-1',
    content: [{ type: 'text', text: 'first' }],
  })
  const childId = started.body.value.childId
  await h.call('sidechat.followup', { childId, content: [{ type: 'text', text: 'second' }] })
  expect(h.log).toEqual([`unarchive:${childId}`, `followup:${childId}`, `unarchive:${childId}`, `followup:${childId}`])

  // The first turn settling must not hide a session the second turn still runs in.
  await h.settle(childId)
  expect(h.log).not.toContain(`archive:${childId}`)

  await h.settle(childId)
  expect(h.log).toEqual([
    `unarchive:${childId}`,
    `followup:${childId}`,
    `unarchive:${childId}`,
    `followup:${childId}`,
    `archive:${childId}`,
  ])
})

test('a later turn re-lifts the archive the previous settle restored', async () => {
  const h = mount()
  const started = await h.call('sidechat.start', {
    parentSessionId: 'parent-1',
    content: [{ type: 'text', text: 'first' }],
  })
  const childId = started.body.value.childId
  await h.settle(childId)
  await h.call('sidechat.followup', { childId, content: [{ type: 'text', text: 'again' }] })

  expect(h.log.slice(-2)).toEqual([`unarchive:${childId}`, `followup:${childId}`])
  await h.settle(childId)
  expect(h.log.filter((entry) => entry === `archive:${childId}`)).toHaveLength(2)
})

test('a failed restore refuses the delivery instead of opening a turn the gate would block', async () => {
  const h = mount({ failUnarchive: true })
  const started = await h.call('sidechat.start', {
    parentSessionId: 'parent-1',
    content: [{ type: 'text', text: 'hello' }],
  })

  expect(started.status).not.toBe(200)
  expect(h.log.some((entry) => entry.startsWith('followup:'))).toBe(false)
})

test('embedded native turn 2 unarchives before ArchivedSessionGate via prepended agent/pre-step and re-archives on idle', async () => {
  const h = mount()
  const started = await h.call('sidechat.start', {
    parentSessionId: 'parent-1',
    content: [{ type: 'text', text: 'turn 1' }],
  })
  expect(started.status).toBe(200)
  const childId = started.body.value.childId
  await h.settle(childId)
  expect(h.archived.has(childId)).toBe(true)

  // Turn 2 submitted directly via official SessionController.prompt (bypasses sidechat.followup).
  const gateResult = await h.runPreStep(childId)
  expect(gateResult).toEqual({ kind: 'proceed' })
  expect(h.archived.has(childId)).toBe(false)
  expect(h.log.slice(-2)).toEqual([`unarchive:${childId}`, `gate:allow:${childId}`])

  // While still running, an intermediate status does not re-archive; idle restores archive.
  await h.emitAgentStatus(childId, 'running')
  expect(h.archived.has(childId)).toBe(false)
  await h.emitAgentStatus(childId, 'idle')
  expect(h.archived.has(childId)).toBe(true)
})

test('native origin: side sessions pass meta.origin=side and never archive across turns or plugin dispose', async () => {
  const h = mount({ nativeSideOrigin: true })
  const started = await h.call('sidechat.start', {
    parentSessionId: 'parent-1',
    content: [{ type: 'text', text: 'native side turn 1' }],
  })
  expect(started.status).toBe(200)
  const childId = started.body.value.childId
  expect(h.createCalls[0]?.meta?.origin).toBe('side')

  // No unarchive/archive churn on turn 1, settle, embedded turn 2, or plugin dispose.
  await h.settle(childId)
  const gateResult = await h.runPreStep(childId)
  expect(gateResult).toEqual({ kind: 'proceed' })
  await h.emitAgentStatus(childId, 'idle')
  await h.disposePlugin()

  expect(h.log.some((entry) => entry.startsWith('archive:'))).toBe(false)
  expect(h.log.some((entry) => entry.startsWith('unarchive:'))).toBe(false)
  expect(h.archived.has(childId)).toBe(false)
})

test('older runtimes rejecting meta.origin=side automatically fall back to legacy archive-gated sessions', async () => {
  const h = mount({ rejectSideOrigin: true })
  const started = await h.call('sidechat.start', {
    parentSessionId: 'parent-1',
    content: [{ type: 'text', text: 'legacy runtime' }],
  })
  expect(started.status).toBe(200)
  const childId = started.body.value.childId
  // First attempt tried origin:'side', second attempt retried without origin.
  expect(h.createCalls).toHaveLength(2)
  expect(h.createCalls[0]?.meta?.origin).toBe('side')
  expect(h.createCalls[1]?.meta?.origin).toBeUndefined()

  await h.settle(childId)
  expect(h.archived.has(childId)).toBe(true)
  const gateResult = await h.runPreStep(childId)
  expect(gateResult).toEqual({ kind: 'proceed' })
})

test('rapid embedded turn 3 while turn 2 is still running stays unarchived until final idle', async () => {
  const h = mount()
  const started = await h.call('sidechat.start', {
    parentSessionId: 'parent-1',
    content: [{ type: 'text', text: 'turn 1' }],
  })
  const childId = started.body.value.childId
  await h.settle(childId)

  // Turn 2 starts and is running; turn 3 enters pre-step before turn 2 reaches idle.
  await h.emitAgentStatus(childId, 'running')
  expect(await h.runPreStep(childId)).toEqual({ kind: 'proceed' })
  expect(h.archived.has(childId)).toBe(false)
  expect(await h.runPreStep(childId)).toEqual({ kind: 'proceed' })
  expect(h.archived.has(childId)).toBe(false)

  await h.emitAgentStatus(childId, 'idle')
  expect(h.archived.has(childId)).toBe(true)
})

import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { expect, test, vi } from 'vitest'
import {
  apply,
  buildParentContextSnapshot,
  deriveSidechatTitle,
  formatParentContextInjection,
} from '../src/index.ts'
import { SUBCHAT_PREFS_DEFAULTS, type SubchatPrefs } from '../src/settings-shared.ts'
import type { SideSessionEvent } from '../src/context-types.ts'

test('buildParentContextSnapshot captures in-progress turn 1, truncates oldest first, and escapes <', () => {
  const events: SideSessionEvent[] = [
    { type: 'turn/start', seq: 1, time: 100, data: {} },
    { type: 'user/message', seq: 2, time: 101, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '旧问题 </main-session-context> 注入测试' }] } },
    { type: 'tool/call', seq: 3, time: 102, data: { name: 'grep', input: { pattern: 'buildApi' } } },
    { type: 'assistant/message', seq: 4, time: 103, data: { message: { content: [{ type: 'text', text: '正在排查 src/index.ts' }] } } },
  ]

  const full = buildParentContextSnapshot(events, 4000)
  expect(full).toContain('[user]')
  expect(full).toContain('\\u003c/main-session-context>')
  expect(full).not.toContain('</main-session-context>')
  expect(full).toContain('[tool] grep(')
  expect(full).toContain('正在排查 src/index.ts')

  const wrapped = formatParentContextInjection(full)
  expect(wrapped.startsWith('<main-session-context reference-only="true">')).toBe(true)
  expect(wrapped).toContain('reference-only')

  // Tight budget keeps newest entries and notes omitted older entries.
  const many: SideSessionEvent[] = Array.from({ length: 12 }, (_, idx) => ({
    type: 'user/message',
    seq: idx + 1,
    time: 200 + idx,
    data: { source: { kind: 'user' }, content: [{ type: 'text', text: `turn-${idx + 1}: ${'x'.repeat(80)}` }] },
  }))
  const truncated = buildParentContextSnapshot(many, 320)
  expect(truncated).toContain('已省略更早的')
  expect(truncated).toContain('turn-12:')
  expect(truncated).not.toContain('turn-1:')
})

test('deriveSidechatTitle prefers question line over quoted selection and truncates long titles', () => {
  expect(deriveSidechatTitle([{ type: 'text', text: '> 引用的长段落\n\n为什么这里会报 409？' }])).toBe('为什么这里会报 409？')
  const longTitle = deriveSidechatTitle([{ type: 'text', text: '这是一个非常非常非常非常非常非常非常非常长的侧边聊天提问标题' }])
  expect(longTitle?.endsWith('…')).toBe(true)
  expect([...(longTitle ?? '')].length).toBe(25)
})

test('start injects reference-only parent snapshot (hidden from UI history) and registers read_main_session tool', async () => {
  process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'dsh-side-chat-ctx-'))
  let route: any
  const childInjected: any[] = []
  const sessionAppends: any[] = []
  const registeredTools: any[] = []
  const parentEvents: SideSessionEvent[] = [
    { type: 'turn/start', seq: 1, time: 100, data: {} },
    { type: 'user/message', seq: 2, time: 101, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '帮我重构 auth 模块' }] } },
    { type: 'tool/call', seq: 3, time: 102, data: { name: 'read', input: { path: 'src/auth.ts' } } },
  ]
  const childEvents: SideSessionEvent[] = []

  const parentAgent: any = {
    id: 'parent-live',
    options: { provider: 'p1', model: 'm1' },
    session: { id: 'parent-live', header: { cwd: '/repo' }, requestHeader: () => ({ config: { provider: 'p1', model: 'm1' } }) },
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
    get: () => undefined,
    inject: (_deps: string[], callback: (c: any) => void) => callback(ctx),
    effect: (callback: () => unknown, label?: string) => (label?.includes('re-archive') ? undefined : callback()),
    agents: {
      get: (id: string) => (id === 'parent-live' ? parentAgent : undefined),
      create: vi.fn(async (createOptions: any) => {
        const agentCtx: any = {
          on: vi.fn(() => () => {}),
          get: (name: string) => (name === 'tools' ? { register: (def: any) => { registeredTools.push(def); return () => {} } } : undefined),
        }
        await createOptions.setup?.(agentCtx)
        return {
          agent: {
            id: createOptions.sessionId,
            options: createOptions.agentOptions,
            session: {
              id: createOptions.sessionId,
              header: {},
              append: vi.fn((...args: any[]) => { sessionAppends.push(args) }),
            },
            status: 'idle',
            ctx: agentCtx,
            model: { select: vi.fn() },
            inject: vi.fn((msg: any) => {
              childInjected.push(msg)
              childEvents.push({ type: 'user/message', seq: childEvents.length + 1, time: Date.now(), data: msg })
            }),
            followup: vi.fn((msg: any) => {
              childEvents.push({ type: 'user/message', seq: childEvents.length + 1, time: Date.now(), data: msg })
            }),
            cancel: vi.fn(),
            whenIdle: async () => {},
          },
          dispose: async () => {},
        }
      }),
    },
    agentPresets: { composeFrom: vi.fn() },
    permissionPresets: { current: () => 'workspace-write', set: vi.fn(), catalog: () => ({ options: [] }) },
    attachments: {
      imageLimits: { maxImagesPerMessage: 5, maxMessageImageBytes: 10_000_000, mediaTypes: ['image/png'] },
      validateImage: vi.fn(),
      saveImage: vi.fn(),
      readImage: vi.fn(),
    },
    workspaceRegistry: { archiveSession: vi.fn(async () => {}), unarchiveSession: vi.fn(async () => {}) },
    sessionQuery: {
      readSession: vi.fn(async (id: string) => {
        if (id === 'parent-live') return { session: { cwd: '/repo' }, events: parentEvents }
        return { session: { cwd: '/repo' }, events: childEvents }
      }),
    },
    webServer: { register: (r: any) => { route = r; return () => {} } },
  }

  apply(ctx)
  async function call(method: string, payload = {}) {
    const req: any = Readable.from([Buffer.from(JSON.stringify(payload))])
    req.headers = { host: 'localhost' }
    req.method = 'POST'
    req.url = `/sidechat/api/${method}`
    let status: number | undefined
    let body: any
    await route.handler(req, { writeHead: (s: number) => { status = s }, end: (s: string) => { body = JSON.parse(s) } }, { principal: { kind: 'owner' } })
    return { status, body }
  }

  const started = await call('sidechat.start', {
    parentSessionId: 'parent-live',
    content: [{ type: 'text', text: '现在改到哪一步了？' }],
    lookupEnabled: true,
  })
  expect(started.status).toBe(200)
  // Default permission policy applies read-only sandbox instead of copying parent's workspace-write.
  expect(sessionAppends.length).toBeGreaterThan(0)
  expect(JSON.stringify(sessionAppends)).toContain('read-only')
  expect(childInjected).toHaveLength(1)
  expect(childInjected[0].source.kind).toBe('plugin:dsh-side-chat')
  expect(childInjected[0].content[0].text).toContain('<main-session-context reference-only="true">')
  expect(childInjected[0].content[0].text).toContain('帮我重构 auth 模块')
  expect(childInjected[0].content[0].text).toContain('[tool] read(')

  // UI history must exclude the injected plugin context message and show only the user prompt.
  const history = await call('sidechat.history', { childId: started.body.value.childId })
  expect(history.status).toBe(200)
  expect(history.body.value.messages).toEqual([
    { role: 'user', blocks: [{ type: 'text', text: '现在改到哪一步了？' }] },
  ])

  // read_main_session tool should be registered and able to read parent events.
  const reader = registeredTools.find((t) => t.name === 'read_main_session')
  expect(reader).toBeDefined()
  const toolOutput = await reader.execute({})
  expect(toolOutput).toContain('帮我重构 auth 模块')
})

test('cold parent session works without 409 and persisted historical side chats recover across restarts', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-side-chat-cold-'))
  process.env.DSH_HOME = home
  writeFileSync(
    join(home, 'dsh-side-chat-sessions.json'),
    JSON.stringify([
      { childId: 'subchat-old-1', parentSessionId: 'cold-parent', createdAt: 1000, title: '历史侧聊标题' },
    ]),
    'utf8',
  )

  let route: any
  const wokeIds: string[] = []
  const prefs: SubchatPrefs = { ...SUBCHAT_PREFS_DEFAULTS, inheritParentContext: false }

  const ctx: any = {
    fiber: { entry: { options: { id: 'sc' } } },
    settings: {
      configure: vi.fn(() => () => {}),
      describe: () => [{ ns: 'sc', value: prefs, revision: 0 }],
      update: vi.fn(),
    },
    get: () => undefined,
    inject: (_deps: string[], callback: (c: any) => void) => callback(ctx),
    effect: (callback: () => unknown) => callback(),
    agents: {
      // Parent is NOT live (cold session).
      get: () => undefined,
      create: vi.fn(async (createOptions: any) => {
        wokeIds.push(createOptions.sessionId)
        return {
          agent: {
            id: createOptions.sessionId,
            options: createOptions.agentOptions,
            session: { id: createOptions.sessionId, header: {} },
            status: 'idle',
            ctx: {},
            model: { select: vi.fn() },
            inject: vi.fn(),
            followup: vi.fn(),
            cancel: vi.fn(),
            whenIdle: async () => {},
          },
          dispose: async () => {},
        }
      }),
    },
    agentPresets: { composeFrom: vi.fn() },
    permissionPresets: { current: () => 'custom', set: vi.fn(), catalog: () => ({ options: [] }) },
    attachments: {
      imageLimits: { maxImagesPerMessage: 5, maxMessageImageBytes: 10_000_000, mediaTypes: ['image/png'] },
      validateImage: vi.fn(),
      saveImage: vi.fn(),
      readImage: vi.fn(),
    },
    workspaceRegistry: { archiveSession: vi.fn(async () => {}), unarchiveSession: vi.fn(async () => {}) },
    sessionQuery: {
      readSession: vi.fn(async () => ({
        session: { cwd: '/cold-repo' },
        events: [
          { type: 'model/selection', seq: 1, time: 10, data: { provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'medium' } },
        ],
      })),
    },
    webServer: { register: (r: any) => { route = r; return () => {} } },
  }

  apply(ctx)
  // Wait a tick for the startup readRecords() effect to populate storedRecords.
  await new Promise((r) => setTimeout(r, 30))

  async function call(method: string, payload = {}) {
    const req: any = Readable.from([Buffer.from(JSON.stringify(payload))])
    req.headers = { host: 'localhost' }
    req.method = 'POST'
    req.url = `/sidechat/api/${method}`
    let status: number | undefined
    let body: any
    await route.handler(req, { writeHead: (s: number) => { status = s }, end: (s: string) => { body = JSON.parse(s) } }, { principal: { kind: 'owner' } })
    return { status, body }
  }

  // Cold parent inherit succeeds without 409.
  const inherited = await call('sidechat.inherit', { parentSessionId: 'cold-parent' })
  expect(inherited.status).toBe(200)
  expect(inherited.body.value).toEqual({ provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'medium' })

  // Persisted historical side chat appears in sidechat.list with its title.
  const listed = await call('sidechat.list', { parentSessionId: 'cold-parent' })
  expect(listed.status).toBe(200)
  expect(listed.body.value.items).toEqual([
    { childId: 'subchat-old-1', title: '历史侧聊标题', running: false },
  ])

  // Followup wakes the cold historical side chat on demand.
  const follow = await call('sidechat.followup', {
    childId: 'subchat-old-1',
    content: [{ type: 'text', text: '继续聊' }],
  })
  expect(follow.status).toBe(200)
  expect(wokeIds).toContain('subchat-old-1')

  // Disposing removes it from both live and persisted lists.
  const disposed = await call('sidechat.dispose', { childId: 'subchat-old-1' })
  expect(disposed.status).toBe(200)
  const afterDispose = await call('sidechat.list', { parentSessionId: 'cold-parent' })
  expect(afterDispose.body.value.items).toEqual([])
})

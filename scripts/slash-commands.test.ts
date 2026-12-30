import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { expect, test, vi } from 'vitest'
import { apply } from '../src/index.ts'
import { SUBCHAT_PREFS_DEFAULTS, type SubchatPrefs } from '../src/settings-shared.ts'
import type { SideCommandDefinition } from '../src/context-types.ts'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'dsh-side-chat-slash-'))

function mountSlash(options: {
  loaderEntries?: Array<{ disabled?: boolean; options?: { id?: string; name?: string; disabled?: boolean } }>
  prefs?: Partial<SubchatPrefs>
} = {}) {
  let route: any
  const registeredCommands = new Map<string, SideCommandDefinition>()
  const createdAgents: Array<{ sessionId: string; meta: any; followups: any[]; injects: any[] }> = []
  let prefsValue: SubchatPrefs = { ...SUBCHAT_PREFS_DEFAULTS, ...options.prefs }

  const parentAgent: any = {
    id: 'parent-1',
    options: { provider: 'p1', model: 'm1', maxTokens: 4096 },
    session: {
      id: 'parent-1',
      header: { cwd: '/repo' },
      requestHeader: () => ({ config: { provider: 'p1', model: 'm1', maxTokens: 4096 } }),
    },
    ctx: {},
    inject: vi.fn(),
    followup: vi.fn(),
    cancel: vi.fn(),
    whenIdle: async () => {},
  }

  const liveAgents = new Map<string, any>([['parent-1', parentAgent]])

  const saveImage = vi.fn()
  const ctx: any = {
    fiber: { entry: { options: { id: 'sidechat-entry' } } },
    settings: {
      configure: vi.fn(() => () => {}),
      describe: () => [{ ns: 'sidechat-entry', value: prefsValue, revision: 0 }],
      update: vi.fn(async (_ns: unknown, patch: Partial<SubchatPrefs>) => {
        prefsValue = { ...prefsValue, ...patch }
      }),
    },
    get: (name: string) => {
      if (name === 'loader' && options.loaderEntries !== undefined) {
        return { entries: () => options.loaderEntries! }
      }
      return undefined
    },
    inject: (_deps: string[], callback: (c: any) => void) => callback(ctx),
    effect: (callback: () => unknown, label?: string) => (label?.includes('re-archive') ? undefined : callback()),
    commands: {
      list: () => [...registeredCommands.values()].map((c) => ({ name: c.name, description: c.description })),
      execute: vi.fn(),
      register: vi.fn((def: SideCommandDefinition) => {
        registeredCommands.set(def.name, def)
        return () => { registeredCommands.delete(def.name) }
      }),
    },
    agents: {
      get: (id: string) => liveAgents.get(id),
      create: vi.fn(async (createOptions: any) => {
        const followups: any[] = []
        const injects: any[] = []
        const entry = { sessionId: createOptions.sessionId, meta: createOptions.meta, followups, injects }
        createdAgents.push(entry)
        const agent = {
          id: createOptions.sessionId,
          options: createOptions.agentOptions,
          session: { id: createOptions.sessionId, header: { parentSession: createOptions.meta?.parentSession } },
          status: 'idle',
          ctx: {},
          model: { select: vi.fn() },
          followup: vi.fn((msg: any) => { followups.push(msg) }),
          inject: vi.fn((msg: any) => { injects.push(msg) }),
          cancel: vi.fn(),
          whenIdle: async () => {},
        }
        liveAgents.set(createOptions.sessionId, agent)
        return { agent, dispose: async () => { liveAgents.delete(createOptions.sessionId) } }
      }),
    },
    agentPresets: { composeFrom: vi.fn() },
    permissionPresets: { current: () => 'custom', set: vi.fn(), catalog: () => ({ options: [] }) },
    attachments: {
      imageLimits: { maxImagesPerMessage: 5, maxMessageImageBytes: 10_000_000, mediaTypes: ['image/png'] },
      validateImage: vi.fn(),
      saveImage,
      readImage: vi.fn(),
    },
    workspaceRegistry: { archiveSession: vi.fn(async () => {}), unarchiveSession: vi.fn(async () => {}) },
    sessionQuery: {
      readSession: vi.fn(async () => ({ session: { cwd: '/repo' }, events: [] })),
    },
    webServer: {
      register: (r: any) => { route = r; return () => {} },
    },
  }

  apply(ctx)

  async function call(method: string, payload = {}) {
    const req: any = Readable.from([Buffer.from(JSON.stringify(payload))])
    req.headers = { host: 'localhost' }
    req.method = 'POST'
    req.url = `/sidechat/api/${method}`
    let status: number | undefined
    let body: any
    await route.handler(req, {
      writeHead: (s: number) => { status = s },
      end: (s: string) => { body = JSON.parse(s) },
    }, { principal: { kind: 'owner' } })
    return { status, body }
  }

  return { registeredCommands, createdAgents, parentAgent, liveAgents, saveImage, call }
}

test('bare /btw opens panel without creating an empty child session', async () => {
  const { registeredCommands, createdAgents, parentAgent } = mountSlash()
  expect(registeredCommands.has('btw')).toBe(true)
  expect(registeredCommands.has('side')).toBe(true)

  const btw = registeredCommands.get('btw')!
  expect(btw.recordInput).toBe(false)
  expect(btw.input?.attachments).toBe(true)

  const res = await btw.handler({
    agent: parentAgent,
    rawInput: '   ',
    attachments: [],
    signal: new AbortController().signal,
  })
  expect(res).toEqual({ kind: 'success' })
  expect(createdAgents).toHaveLength(0)
})

test('/side and /btw with question and durable image create hidden child sessions without re-saving images', async () => {
  const { registeredCommands, createdAgents, parentAgent, saveImage, call } = mountSlash()
  const imageRef = { attachmentId: 'att-1', mediaType: 'image/png', bytes: 120, width: 10, height: 10 }

  const sideRes = await registeredCommands.get('side')!.handler({
    agent: parentAgent,
    rawInput: '解释一下这个报错',
    attachments: [{ type: 'image', attachment: imageRef }],
    signal: new AbortController().signal,
  })
  expect(sideRes).toEqual({ kind: 'success' })
  expect(createdAgents).toHaveLength(1)
  expect(createdAgents[0].meta.parentSession).toBe('parent-1')
  expect(saveImage).not.toHaveBeenCalled()
  expect(createdAgents[0].followups[0].content.some((b: any) => b.type === 'text' && b.text === '解释一下这个报错')).toBe(true)
  expect(createdAgents[0].followups[0].content.some((b: any) => b.type === 'image' && b.attachment.attachmentId === 'att-1')).toBe(true)

  const list = await call('sidechat.list', { parentSessionId: 'parent-1' })
  expect(list.status).toBe(200)
  expect(list.body.value.latestSlashChildId).toBe(createdAgents[0].sessionId)
  expect(list.body.value.items[0].title).toBe('解释一下这个报错')

  const btwRes = await registeredCommands.get('btw')!.handler({
    agent: parentAgent,
    rawInput: '第二个问题',
    attachments: [],
    signal: new AbortController().signal,
  })
  expect(btwRes).toEqual({ kind: 'success' })
  expect(createdAgents).toHaveLength(2)
})

test('invoking /btw from inside an existing child session attaches to original parent (no grandchild nesting)', async () => {
  const { registeredCommands, createdAgents, parentAgent, liveAgents } = mountSlash()

  await registeredCommands.get('btw')!.handler({
    agent: parentAgent,
    rawInput: '第一个问题',
    attachments: [],
    signal: new AbortController().signal,
  })
  const firstChildId = createdAgents[0].sessionId
  const childAgent = liveAgents.get(firstChildId)!

  const nestedRes = await registeredCommands.get('btw')!.handler({
    agent: childAgent,
    rawInput: '在子会话里再问一次',
    attachments: [],
    signal: new AbortController().signal,
  })
  expect(nestedRes).toEqual({ kind: 'success' })
  expect(createdAgents).toHaveLength(2)
  expect(createdAgents[1].meta.parentSession).toBe('parent-1')
})

test('slashTarget=active appends to the latest active child instead of creating a new one', async () => {
  const { registeredCommands, createdAgents, parentAgent } = mountSlash({ prefs: { slashTarget: 'active' } })

  await registeredCommands.get('btw')!.handler({
    agent: parentAgent,
    rawInput: '首问',
    attachments: [],
    signal: new AbortController().signal,
  })
  await registeredCommands.get('btw')!.handler({
    agent: parentAgent,
    rawInput: '追问',
    attachments: [],
    signal: new AbortController().signal,
  })
  expect(createdAgents).toHaveLength(1)
  expect(createdAgents[0].followups).toHaveLength(2)
})

test('skips /side registration when @deepseek-ai/dsh-client-ui-sidechat is enabled, keeping /btw', () => {
  const { registeredCommands } = mountSlash({
    loaderEntries: [{ options: { id: 'official-sidechat', name: '@deepseek-ai/dsh-client-ui-sidechat' } }],
  })
  expect(registeredCommands.has('side')).toBe(false)
  expect(registeredCommands.has('btw')).toBe(true)
})

import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { expect, test, vi } from 'vitest'
import { apply, foldTranscript } from '../src/index.ts'
import { SUBCHAT_PREFS_DEFAULTS } from '../src/settings-shared.ts'
import type { SideSessionEvent } from '../src/context-types.ts'

test('foldTranscript folds tool/call and tool/result into running/done/error blocks and deduplicates inline tool calls', () => {
  const events: SideSessionEvent[] = [
    {
      type: 'user/message',
      seq: 1,
      time: 100,
      data: { source: { kind: 'user' }, content: [{ type: 'text', text: '帮我查一下 buildApi 在哪' }] },
    },
    {
      type: 'assistant/message',
      seq: 2,
      time: 101,
      data: {
        message: {
          content: [
            { type: 'reasoning', text: '先搜索 buildApi 的定义' },
            { type: 'tool-call', id: 'call-1', name: 'grep', input: { pattern: 'buildApi', path: 'src/index.ts' } },
          ],
        },
      },
    },
    // Duplicate tool/call event with same callId should not create a second tool block
    {
      type: 'tool/call',
      seq: 3,
      time: 102,
      data: { callId: 'call-1', name: 'grep', input: { pattern: 'buildApi', path: 'src/index.ts' } },
    },
    {
      type: 'tool/result',
      seq: 4,
      time: 103,
      data: { callId: 'call-1', output: 'line 425' },
    },
    // Second tool call that fails
    {
      type: 'tool/call',
      seq: 5,
      time: 104,
      data: { callId: 'call-2', name: 'read', input: { file_path: 'src/missing.ts' } },
    },
    {
      type: 'tool/result',
      seq: 6,
      time: 105,
      data: { callId: 'call-2', isError: true, error: 'ENOENT' },
    },
    // Third tool call still in progress (no tool/result yet)
    {
      type: 'tool/call',
      seq: 7,
      time: 106,
      data: { callId: 'call-3', name: 'bash', input: { command: 'pnpm typecheck' } },
    },
  ]

  const messages = foldTranscript(events)
  expect(messages).toHaveLength(2)
  expect(messages[0]?.role).toBe('user')
  expect(messages[1]?.role).toBe('assistant')

  const toolBlocks = (messages[1]?.blocks ?? []).filter((b) => b.type === 'tool')
  expect(toolBlocks).toHaveLength(3)

  expect(toolBlocks[0]).toMatchObject({
    type: 'tool',
    callId: 'call-1',
    name: 'grep',
    summary: 'src/index.ts',
    status: 'done',
  })
  expect(toolBlocks[0]?.detail).toContain('buildApi')

  expect(toolBlocks[1]).toMatchObject({
    type: 'tool',
    callId: 'call-2',
    name: 'read',
    summary: 'src/missing.ts',
    status: 'error',
  })

  expect(toolBlocks[2]).toMatchObject({
    type: 'tool',
    callId: 'call-3',
    name: 'bash',
    summary: 'pnpm typecheck',
    status: 'running',
  })
})

test('sidechat.history skips folding when afterSeq matches latest event seq and refreshes when new events arrive', async () => {
  process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'dsh-side-chat-hist-'))
  let route: any
  const childEvents: SideSessionEvent[] = [
    { type: 'user/message', seq: 1, time: 100, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] } },
    { type: 'tool/call', seq: 2, time: 101, data: { callId: 'c1', name: 'grep', input: { pattern: 'foo' } } },
  ]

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
    sessionQuery: {
      readSession: vi.fn(async () => ({ events: childEvents })),
      listSessions: vi.fn(async () => ({ items: [] })),
    },
    sessionStore: {
      archive: vi.fn(),
      unarchive: vi.fn(),
      get: vi.fn(),
      list: vi.fn(() => []),
    },
    sessions: {
      get: vi.fn(),
      list: vi.fn(() => []),
    },
    agents: {
      get: vi.fn(),
      open: vi.fn(),
      create: vi.fn(),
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

  const callHistory = async (body: Record<string, unknown>) => {
    const req = Object.assign(Readable.from([JSON.stringify(body)]), {
      method: 'POST',
      url: '/sidechat/api/sidechat.history',
      headers: { host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000', 'content-type': 'application/json' },
      socket: { remoteAddress: '127.0.0.1' },
    })
    let status = 0
    let payload = ''
    const res = {
      writeHead: (code: number) => { status = code },
      end: (chunk?: string) => { if (chunk) payload += chunk },
    }
    await route.handler(req, res, { principal: { kind: 'owner' } })
    return { status, body: JSON.parse(payload) }
  }

  // 1. Initial fetch without afterSeq returns full transcript and lastSeq = 2
  const first = await callHistory({ childId: 'subchat-1' })
  expect(first.status).toBe(200)
  expect(first.body.ok).toBe(true)
  expect(first.body.value.unchanged).toBe(false)
  expect(first.body.value.lastSeq).toBe(2)
  expect(first.body.value.messages[1].blocks[0]).toMatchObject({ type: 'tool', callId: 'c1', status: 'running' })

  // 2. Poll with afterSeq = 2 returns unchanged: true
  const second = await callHistory({ childId: 'subchat-1', afterSeq: 2 })
  expect(second.status).toBe(200)
  expect(second.body.ok).toBe(true)
  expect(second.body.value).toEqual({ unchanged: true, lastSeq: 2 })

  // 3. New event arrives -> poll with afterSeq = 2 returns updated transcript with lastSeq = 3
  childEvents.push({ type: 'tool/result', seq: 3, time: 102, data: { callId: 'c1', output: 'ok' } })
  const third = await callHistory({ childId: 'subchat-1', afterSeq: 2 })
  expect(third.status).toBe(200)
  expect(third.body.ok).toBe(true)
  expect(third.body.value.unchanged).toBe(false)
  expect(third.body.value.lastSeq).toBe(3)
  expect(third.body.value.messages[1].blocks[0]).toMatchObject({ type: 'tool', callId: 'c1', status: 'done' })
})

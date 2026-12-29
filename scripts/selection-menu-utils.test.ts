import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clampContextMenuPosition,
  copyTextToClipboard,
  isPointInSelection,
  type RectLike,
  type SelectionHitLike,
} from '../src/client/selection-menu-utils.ts'

function makeRect(left: number, top: number, width: number, height: number): RectLike {
  return { left, top, right: left + width, bottom: top + height, width, height }
}

function makeSelection(
  rects: RectLike[],
  options: {
    collapsed?: boolean
    boundingRect?: RectLike
    containsNode?: (node: Node, allowPartial?: boolean) => boolean
  } = {},
): SelectionHitLike {
  const bounding = options.boundingRect ?? (rects[0] ?? makeRect(0, 0, 0, 0))
  return {
    isCollapsed: options.collapsed ?? false,
    rangeCount: rects.length > 0 || options.boundingRect !== undefined ? 1 : 0,
    getRangeAt: () => ({
      getClientRects: () => rects,
      getBoundingClientRect: () => bounding,
    }),
    ...(options.containsNode !== undefined ? { containsNode: options.containsNode } : {}),
  }
}

describe('isPointInSelection', () => {
  it('returns false for null, collapsed, or empty selections', () => {
    expect(isPointInSelection(null, 50, 50)).toBe(false)
    expect(isPointInSelection(makeSelection([makeRect(10, 10, 100, 20)], { collapsed: true }), 50, 15)).toBe(false)
    expect(isPointInSelection(makeSelection([]), 50, 15)).toBe(false)
  })

  it('matches points inside a single-line rect and within tolerance', () => {
    const sel = makeSelection([makeRect(100, 200, 120, 20)])
    expect(isPointInSelection(sel, 150, 210)).toBe(true)
    expect(isPointInSelection(sel, 94, 200)).toBe(true)
    expect(isPointInSelection(sel, 226, 226)).toBe(true)
    expect(isPointInSelection(sel, 93, 210)).toBe(false)
    expect(isPointInSelection(sel, 150, 227)).toBe(false)
  })

  it('matches multi-line selections accurately without hitting empty space outside line rects', () => {
    const line1 = makeRect(200, 100, 150, 20)
    const line2 = makeRect(50, 124, 120, 20)
    const sel = makeSelection([line1, line2], {
      boundingRect: makeRect(50, 100, 300, 44),
    })
    // Inside line 1 and line 2
    expect(isPointInSelection(sel, 260, 110)).toBe(true)
    expect(isPointInSelection(sel, 80, 134)).toBe(true)
    // In the empty top-left notch of the bounding box, outside both line rects
    expect(isPointInSelection(sel, 70, 105)).toBe(false)
  })

  it('ignores zero-sized rects and uses containsNode + boundingRect fallback', () => {
    const fakeNode = {} as Node
    const sel = makeSelection([makeRect(0, 0, 0, 0)], {
      boundingRect: makeRect(40, 60, 100, 24),
      containsNode: (node, allowPartial) => node === fakeNode && allowPartial === true,
    })
    expect(isPointInSelection(sel, 80, 70, fakeNode)).toBe(true)
    expect(isPointInSelection(sel, 200, 70, fakeNode)).toBe(false)
    expect(isPointInSelection(sel, 80, 70, null)).toBe(false)
  })
})

describe('clampContextMenuPosition', () => {
  it('places menu at bottom-right of pointer when plenty of space is available', () => {
    expect(clampContextMenuPosition(100, 120, 200, 110, 1280, 720)).toEqual({
      left: 102,
      top: 122,
    })
  })

  it('flips horizontally near the right edge', () => {
    expect(clampContextMenuPosition(1200, 120, 200, 110, 1280, 720)).toEqual({
      left: 998,
      top: 122,
    })
  })

  it('flips vertically near the bottom edge', () => {
    expect(clampContextMenuPosition(100, 680, 200, 110, 1280, 720)).toEqual({
      left: 102,
      top: 568,
    })
  })

  it('flips both directions near the bottom-right corner', () => {
    expect(clampContextMenuPosition(1250, 700, 200, 110, 1280, 720)).toEqual({
      left: 1048,
      top: 588,
    })
  })

  it('clamps to top-left margin when flipped position would go negative or viewport is tiny', () => {
    expect(clampContextMenuPosition(5, 5, 200, 110, 180, 90)).toEqual({
      left: 8,
      top: 8,
    })
  })
})

describe('copyTextToClipboard', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('uses navigator.clipboard.writeText when available', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    const ok = await copyTextToClipboard('line 1\n  line 2')
    expect(ok).toBe(true)
    expect(writeText).toHaveBeenCalledWith('line 1\n  line 2')
  })

  it('falls back to document.execCommand("copy") when clipboard API rejects', async () => {
    const writeText = vi.fn(async () => { throw new Error('denied') })
    const execCommand = vi.fn(() => true)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    vi.stubGlobal('document', { execCommand })

    const ok = await copyTextToClipboard('hello')
    expect(ok).toBe(true)
    expect(execCommand).toHaveBeenCalledWith('copy')
  })

  it('falls back to off-screen textarea when direct execCommand("copy") returns false', async () => {
    const execCommand = vi.fn()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true)
    const fakeTextarea = {
      value: '',
      style: {} as Record<string, string>,
      setAttribute: vi.fn(),
      focus: vi.fn(),
      select: vi.fn(),
      setSelectionRange: vi.fn(),
      remove: vi.fn(),
    }
    const appendChild = vi.fn()
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('window', { getSelection: () => null })
    vi.stubGlobal('document', {
      execCommand,
      createElement: vi.fn(() => fakeTextarea),
      body: { appendChild },
    })

    const ok = await copyTextToClipboard('fallback text')
    expect(ok).toBe(true)
    expect(fakeTextarea.value).toBe('fallback text')
    expect(appendChild).toHaveBeenCalledWith(fakeTextarea)
    expect(fakeTextarea.focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(fakeTextarea.select).toHaveBeenCalled()
    expect(fakeTextarea.remove).toHaveBeenCalled()
  })

  it('returns false when no clipboard mechanism is available', async () => {
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('document', {})

    const ok = await copyTextToClipboard('nope')
    expect(ok).toBe(false)
  })
})

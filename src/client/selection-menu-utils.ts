/**
 * Pure helpers for the main-chat text-selection context menu:
 * - selection hit-testing (per-line client rects + bounding-rect fallback)
 * - viewport edge flipping & clamping
 * - clipboard copy with graceful fallbacks (Clipboard API -> execCommand -> off-screen textarea)
 */

export interface RectLike {
  left: number
  right: number
  top: number
  bottom: number
  width: number
  height: number
}

export interface SelectionHitRangeLike {
  getClientRects(): Iterable<RectLike> | ArrayLike<RectLike>
  getBoundingClientRect(): RectLike
}

export interface SelectionHitLike {
  isCollapsed: boolean
  rangeCount: number
  getRangeAt(index: number): SelectionHitRangeLike
  containsNode?(node: Node, allowPartialContainment?: boolean): boolean
}

function isNonEmptyRect(rect: RectLike): boolean {
  return rect.width > 0 || rect.height > 0
}

function pointInsideRect(rect: RectLike, x: number, y: number, tolerance: number): boolean {
  if (!isNonEmptyRect(rect)) return false
  return (
    x >= rect.left - tolerance
    && x <= rect.right + tolerance
    && y >= rect.top - tolerance
    && y <= rect.bottom + tolerance
  )
}

/**
 * Return true when `(clientX, clientY)` hits any non-empty client rect of the
 * active selection range (within `tolerance` px), or falls back to
 * `selection.containsNode(target, true)` combined with the range's bounding box.
 */
export function isPointInSelection(
  selection: SelectionHitLike | null | undefined,
  clientX: number,
  clientY: number,
  target?: Node | null,
  tolerance = 6,
): boolean {
  if (selection === null || selection === undefined || selection.isCollapsed || selection.rangeCount <= 0) {
    return false
  }
  let range: SelectionHitRangeLike
  try {
    range = selection.getRangeAt(0)
  } catch {
    return false
  }

  const rects = Array.from(range.getClientRects())
  for (const rect of rects) {
    if (pointInsideRect(rect, clientX, clientY, tolerance)) {
      return true
    }
  }

  if (
    target !== null
    && target !== undefined
    && typeof selection.containsNode === 'function'
    && selection.containsNode(target, true)
  ) {
    return pointInsideRect(range.getBoundingClientRect(), clientX, clientY, tolerance)
  }

  return false
}

export interface ContextMenuPositionOptions {
  margin?: number
  offset?: number
}

/**
 * Compute viewport-clamped `(left, top)` for a desktop context menu anchored at
 * `(anchorX, anchorY)`. Prefers bottom-right of the pointer, flips left/up when
 * overflowing the right/bottom viewport edges, and clamps to `[margin, edge - margin]`.
 */
export function clampContextMenuPosition(
  anchorX: number,
  anchorY: number,
  menuWidth: number,
  menuHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  options: ContextMenuPositionOptions = {},
): { left: number; top: number } {
  const margin = options.margin ?? 8
  const offset = options.offset ?? 2

  let left = anchorX + offset
  if (left + menuWidth > viewportWidth - margin) {
    left = anchorX - menuWidth - offset
  }
  const maxLeft = Math.max(margin, viewportWidth - menuWidth - margin)
  left = Math.min(Math.max(left, margin), maxLeft)

  let top = anchorY + offset
  if (top + menuHeight > viewportHeight - margin) {
    top = anchorY - menuHeight - offset
  }
  const maxTop = Math.max(margin, viewportHeight - menuHeight - margin)
  top = Math.min(Math.max(top, margin), maxTop)

  return {
    left: Math.round(left),
    top: Math.round(top),
  }
}

/**
 * Copy `text` to the clipboard using `navigator.clipboard.writeText`, falling
 * back to `document.execCommand('copy')` (preserving the current selection) and
 * finally an off-screen readonly `<textarea>` that restores the selection.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to execCommand fallbacks.
    }
  }

  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') {
    return false
  }

  // Fallback 1: copy the active document selection directly without disturbing it.
  try {
    if (document.execCommand('copy')) {
      return true
    }
  } catch {
    // Fall through to off-screen textarea fallback.
  }

  // Fallback 2: off-screen readonly textarea, restoring the previous selection.
  if (typeof document.createElement !== 'function' || document.body === null || document.body === undefined) {
    return false
  }

  const selection = typeof window !== 'undefined' && typeof window.getSelection === 'function'
    ? window.getSelection()
    : null
  const savedRanges: Range[] = []
  if (selection !== null) {
    for (let i = 0; i < selection.rangeCount; i++) {
      try {
        savedRanges.push(selection.getRangeAt(i).cloneRange())
      } catch {
        // Ignore non-clonable ranges.
      }
    }
  }

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.setAttribute('aria-hidden', 'true')
  textarea.style.position = 'fixed'
  textarea.style.top = '-9999px'
  textarea.style.left = '-9999px'
  textarea.style.opacity = '0'
  textarea.style.pointerEvents = 'none'

  document.body.appendChild(textarea)
  let copied = false
  try {
    textarea.focus({ preventScroll: true })
    textarea.select()
    textarea.setSelectionRange(0, text.length)
    copied = document.execCommand('copy')
  } catch {
    copied = false
  } finally {
    textarea.remove()
    if (selection !== null && savedRanges.length > 0) {
      try {
        selection.removeAllRanges()
        for (const range of savedRanges) selection.addRange(range)
      } catch {
        // Ignore selection restoration errors.
      }
    }
  }
  return copied
}

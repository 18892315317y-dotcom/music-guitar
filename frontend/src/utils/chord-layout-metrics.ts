/**
 * 和弦谱面网格列宽：默认逻辑单位（CJK=2）；DOM 测量时返回与折算列数一致的像素列宽，避免 1ch 与测量双轨误差。
 */

const CJK_OR_FULLWIDTH =
  /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE6F\uFF01-\uFF60\uFFE0-\uFFE6]/

export function charDisplayWidth(char: string): number {
  return CJK_OR_FULLWIDTH.test(char) ? 2 : 1
}

export function textDisplayWidth(text: string): number {
  return Array.from(text).reduce((sum, ch) => sum + charDisplayWidth(ch), 0)
}

/** 和弦胶囊占用的估算列宽（含内边距余量） */
export function chordLabelColSpan(symbol: string, paddingCols = 2): number {
  const s = String(symbol || '').trim()
  return Math.max(1, textDisplayWidth(s) + paddingCols)
}

/** 供 buildLayout 注入：字符列宽 + 和弦胶囊列宽（逻辑列） */
export interface GridMeasurer {
  charColSpan: (char: string) => number
  chordColSpan: (symbol: string) => number
}

export const defaultGridMeasurer: GridMeasurer = {
  charColSpan: charDisplayWidth,
  chordColSpan: (sym) => chordLabelColSpan(sym),
}

/** 与 GridMeasurer 配套的网格列 CSS 宽度（实测像素或 1ch） */
export type GridMeasureBundle = {
  measurer: GridMeasurer
  gridColumnWidth: string
}

function measureHiddenSpan(className: string, text: string): number {
  const el = document.createElement('span')
  el.className = className
  el.textContent = text
  el.setAttribute('aria-hidden', 'true')
  el.style.visibility = 'hidden'
  el.style.position = 'absolute'
  el.style.left = '-9999px'
  el.style.top = '0'
  el.style.whiteSpace = 'pre'
  document.body.appendChild(el)
  const w = el.getBoundingClientRect().width
  document.body.removeChild(el)
  return w
}

/**
 * DOM 测量：列数折算与 repeat(N, colWidth) 使用同一「参考宽」像素，避免逻辑列与 1ch 列不一致。
 * 非浏览器环境退回 1ch + 逻辑宽 measurer。
 */
export function createGridMeasureBundle(
  lyricCellClassName: string,
  chordChipClassName: string,
): GridMeasureBundle {
  if (typeof document === 'undefined') {
    return { measurer: defaultGridMeasurer, gridColumnWidth: '1ch' }
  }

  const refW =
    measureHiddenSpan(lyricCellClassName, '0') ||
    measureHiddenSpan(lyricCellClassName, 'n') ||
    8
  const unit = refW > 0 ? refW : 8

  const charCache = new Map<string, number>()
  const chordCache = new Map<string, number>()

  const measurer: GridMeasurer = {
    charColSpan(ch) {
      if (charCache.has(ch)) return charCache.get(ch)!
      const w = measureHiddenSpan(lyricCellClassName, ch || ' ')
      const cols = Math.max(1, Math.round(w / unit))
      charCache.set(ch, cols)
      return cols
    },
    chordColSpan(sym) {
      const s = String(sym || '').trim() || '—'
      if (chordCache.has(s)) return chordCache.get(s)!
      const w = measureHiddenSpan(chordChipClassName, s)
      const cols = Math.max(1, Math.ceil(w / unit))
      chordCache.set(s, cols)
      return cols
    },
  }

  return {
    measurer,
    gridColumnWidth: `${unit}px`,
  }
}

/** @deprecated 请使用 createGridMeasureBundle 以获得像素列宽 */
export function createDomGridMeasurer(
  lyricCellClassName: string,
  chordChipClassName: string,
): GridMeasurer {
  return createGridMeasureBundle(lyricCellClassName, chordChipClassName).measurer
}

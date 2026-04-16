import { Guitar, Music, Search } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import './index.css'
import { useChordGenerate, type ChordLine } from './hooks/use-chord-generate'
import {
  createGridMeasureBundle,
  defaultGridMeasurer,
  type GridMeasurer,
} from './utils/chord-layout-metrics'

type DisplayMode = 'inline' | 'sheet'
type ThemeMode = 'night' | 'day'
const THEME_STORAGE_KEY = 'chord_theme_mode'

type LyricCell = {
  text: string
  colStart: number
  colSpan: number
}

type PlacedChord = {
  symbol: string
  colStart: number
  colSpan: number
}

type LayoutLine = {
  section?: string
  totalCols: number
  lyricCells: LyricCell[]
  /** 有歌词行：至少一行和弦轨（默认单轨横向避让） */
  lanes: PlacedChord[][]
  /** 纯和弦/前奏行：横向排列，避免进入网格多轨导致竖条错位 */
  introOnly?: boolean
  introSymbols?: string[]
}

function parseV1TextToLines(text: string): ChordLine[] {
  const chordRegex = /\[([A-Za-z0-9#/]+)\]/g
  return text.split('\n').map((rawLine) => {
    const chords: ChordLine['chords'] = []
    let lyric = ''
    let cursor = 0
    let lyricCharCount = 0
    let pendingSymbols: string[] = []
    let match: RegExpExecArray | null

    while ((match = chordRegex.exec(rawLine)) !== null) {
      const chunk = rawLine.slice(cursor, match.index)
      if (chunk) {
        lyric += chunk
        lyricCharCount += Array.from(chunk).length
      }
      pendingSymbols.push(match[1])
      cursor = match.index + match[0].length

      const nextPart = rawLine.slice(cursor)
      const nextIsChord = /^\[([A-Za-z0-9#/]+)\]/.test(nextPart)
      if (!nextIsChord && pendingSymbols.length > 0) {
        for (const symbol of pendingSymbols) {
          chords.push({ symbol, char_index: lyricCharCount })
        }
        pendingSymbols = []
      }
    }

    const tail = rawLine.slice(cursor)
    if (tail) {
      lyric += tail
      if (pendingSymbols.length > 0) {
        for (const symbol of pendingSymbols) {
          chords.push({ symbol, char_index: lyricCharCount })
        }
        pendingSymbols = []
      }
    }

    if (pendingSymbols.length > 0) {
      for (const symbol of pendingSymbols) {
        chords.push({ symbol, char_index: lyricCharCount })
      }
    }

    return { lyric, chords }
  })
}

function normalizeResponseLines(chordsText: string, lines?: ChordLine[]): ChordLine[] {
  if (Array.isArray(lines) && lines.length > 0) return lines
  return parseV1TextToLines(chordsText)
}

function buildLayout(lines: ChordLine[], measurer: GridMeasurer): LayoutLine[] {
  const MIN_GAP_COLS = 1

  /**
   * 单轨横向避让：以锚点列 + max(字格宽, 标签宽) 占位，渲染时在格内居中，贴合弹唱「压在字上」观感。
   */
  const packSingleChordLane = (
    events: Array<{
      symbol: string
      anchorCol: number
      charCols: number
      labelCols: number
    }>,
  ): PlacedChord[][] => {
    if (events.length === 0) return []

    const sorted = [...events].sort((a, b) => a.anchorCol - b.anchorCol)
    const primary: PlacedChord[] = []
    let occupiedUntil = 0

    for (const event of sorted) {
      const packExtent = Math.max(event.charCols, event.labelCols, 1)
      const placedStart = Math.max(event.anchorCol, occupiedUntil)
      primary.push({
        symbol: event.symbol,
        colStart: placedStart,
        colSpan: packExtent,
      })
      occupiedUntil = placedStart + packExtent + MIN_GAP_COLS
    }

    return [primary]
  }

  return lines.map((line) => {
    const lyricText = line.lyric ?? ''
    const chords = line.chords ?? []

    if (!lyricText.trim() && chords.length > 0) {
      return {
        section: line.section ?? undefined,
        totalCols: 1,
        lyricCells: [],
        lanes: [],
        introOnly: true,
        introSymbols: chords.map((c) => String(c.symbol || '').trim()).filter(Boolean),
      }
    }

    const chars = Array.from(lyricText)
    const lyricCells: LyricCell[] = []
    const charIndexToCol: number[] = [0]
    let colCursor = 0
    for (const char of chars) {
      const width = measurer.charColSpan(char)
      lyricCells.push({ text: char, colStart: colCursor, colSpan: width })
      colCursor += width
      charIndexToCol.push(colCursor)
    }
    const lyricCols = colCursor

    const sortedEvents = [...chords].sort((a, b) => a.char_index - b.char_index)
    const mappedEvents = sortedEvents.map((event) => {
      const symbol = String(event.symbol || '').trim()
      const labelCols = measurer.chordColSpan(symbol)
      const charIndex = Math.min(
        Math.max(0, Number(event.char_index ?? 0)),
        chars.length,
      )
      const anchorCol = charIndexToCol[charIndex] ?? lyricCols
      const charEndCol =
        charIndex < chars.length ? charIndexToCol[charIndex + 1]! : lyricCols
      const charCols = Math.max(1, charEndCol - anchorCol)
      return { symbol, anchorCol, charCols, labelCols }
    })

    const lanes = packSingleChordLane(mappedEvents)
    const laneMaxCol = lanes.reduce(
      (max, lane) =>
        Math.max(
          max,
          ...lane.map((item) => item.colStart + item.colSpan),
        ),
      0,
    )
    const totalCols = Math.max(lyricCols, laneMaxCol, 1)

    return {
      section: line.section ?? undefined,
      totalCols,
      lyricCells,
      lanes,
    }
  })
}

function renderLayoutLines(
  layoutLines: LayoutLine[],
  mode: DisplayMode,
  gridColumnWidth: string,
): ReactNode[] {
  return layoutLines.map((line, lineIndex) => {
    const gridTemplateColumns = `repeat(${line.totalCols}, minmax(0, ${gridColumnWidth}))`

    if (line.introOnly && line.introSymbols && line.introSymbols.length > 0) {
      return (
        <div key={`layout-line-${lineIndex}`} className={`chord-grid-line chord-grid-line-${mode}`}>
          {mode === 'sheet' && line.section && (
            <div className="chord-grid-section-label">{line.section}</div>
          )}
          <div className="chord-intro-flex">
            {line.introSymbols.map((sym, i) => (
              <span
                key={`intro-${lineIndex}-${i}`}
                className={`chord-grid-chip chord-intro-chip ${mode === 'sheet' ? 'chord-grid-chip-sheet' : 'chord-grid-chip-inline'}`}
              >
                {sym}
              </span>
            ))}
          </div>
        </div>
      )
    }

    return (
      <div key={`layout-line-${lineIndex}`} className={`chord-grid-line chord-grid-line-${mode}`}>
        {mode === 'sheet' && line.section && (
          <div className="chord-grid-section-label">{line.section}</div>
        )}
        <div className="chord-grid-lanes">
          {line.lanes.map((lane, laneIndex) => (
            <div
              key={`lane-${lineIndex}-${laneIndex}`}
              className="chord-grid-row chord-grid-chord-row"
              style={{ gridTemplateColumns }}
            >
              {lane.map((chord, chordIndex) => (
                <span
                  key={`chord-${lineIndex}-${laneIndex}-${chordIndex}`}
                  className="chord-grid-chip-slot"
                  style={{
                    gridColumnStart: chord.colStart + 1,
                    gridColumnEnd: `span ${chord.colSpan}`,
                  }}
                >
                  <span
                    className={`chord-grid-chip ${mode === 'sheet' ? 'chord-grid-chip-sheet' : 'chord-grid-chip-inline'}`}
                  >
                    {chord.symbol}
                  </span>
                </span>
              ))}
            </div>
          ))}
        </div>
        <div className="chord-grid-row chord-grid-lyric-row" style={{ gridTemplateColumns }}>
          {line.lyricCells.length > 0 ? (
            line.lyricCells.map((cell, cellIndex) => (
              <span
                key={`lyric-${lineIndex}-${cellIndex}`}
                className="chord-grid-lyric-char"
                style={{
                  gridColumnStart: cell.colStart + 1,
                  gridColumnEnd: `span ${cell.colSpan}`,
                }}
              >
                {cell.text}
              </span>
            ))
          ) : (
            <span className="chord-grid-lyric-char" style={{ gridColumnStart: 1 }}>
              &nbsp;
            </span>
          )}
        </div>
      </div>
    )
  })
}

function App() {
  const [songName, setSongName] = useState('')
  const [artist, setArtist] = useState('')
  const [displayMode, setDisplayMode] = useState<DisplayMode>('inline')
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    if (typeof window === 'undefined') return 'night'
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY)
    return saved === 'day' || saved === 'night' ? saved : 'night'
  })
  const { loading, chordData, error, generate } = useChordGenerate()

  useEffect(() => {
    if (typeof window === 'undefined') return
    window.localStorage.setItem(THEME_STORAGE_KEY, themeMode)
  }, [themeMode])

  /** 与谱面容器一致的字号 class，测量 span 与网格共用同一套排版语境 */
  const gridFontContext =
    displayMode === 'sheet' ? 'font-mono text-sm' : 'font-mono text-base'
  const lyricProbeClass = `${gridFontContext} chord-grid-lyric-char`.trim()
  const chordProbeClass =
    `${gridFontContext} chord-grid-chip ${displayMode === 'sheet' ? 'chord-grid-chip-sheet' : 'chord-grid-chip-inline'}`.trim()

  const gridBundle = useMemo(() => {
    if (typeof document === 'undefined') {
      return { measurer: defaultGridMeasurer, gridColumnWidth: '1ch' as const }
    }
    return createGridMeasureBundle(lyricProbeClass, chordProbeClass)
  }, [lyricProbeClass, chordProbeClass])

  const layoutLines = useMemo(() => {
    if (!chordData?.chords_text) return null
    const normalized = normalizeResponseLines(chordData.chords_text, chordData.lines)
    return buildLayout(normalized, gridBundle.measurer)
  }, [chordData?.chords_text, chordData?.lines, gridBundle.measurer])

  const chordLayout = useMemo(
    () =>
      layoutLines
        ? renderLayoutLines(layoutLines, displayMode, gridBundle.gridColumnWidth)
        : null,
    [displayMode, layoutLines, gridBundle.gridColumnWidth],
  )

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault()
    if (!songName.trim()) return
    await generate(songName, artist)
  }

  return (
    <div className="min-h-screen bg-app-guitar text-foreground" data-theme={themeMode}>
      <header className="sticky-header-neon sticky top-0 z-50">
        <div className="mx-auto flex max-w-lg items-center gap-3 px-4 py-4">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/5 ring-1 ring-white/10"
            aria-hidden
          >
            <Guitar className="h-6 w-6 text-primary-500" strokeWidth={1.75} />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-lg font-bold tracking-tight text-white sm:text-xl">
              和弦魔法生成器
            </h1>
            <p className="truncate text-xs text-on-surface-variant sm:text-sm">
              输入歌名与歌手，一键生成吉他和弦谱
            </p>
          </div>
          <div className="theme-toggle-group" role="group" aria-label="主题模式切换">
            <button
              type="button"
              className={`theme-toggle-btn ${themeMode === 'night' ? 'theme-toggle-btn-active' : ''}`}
              aria-pressed={themeMode === 'night'}
              onClick={() => setThemeMode('night')}
            >
              夜晚
            </button>
            <button
              type="button"
              className={`theme-toggle-btn ${themeMode === 'day' ? 'theme-toggle-btn-active' : ''}`}
              aria-pressed={themeMode === 'day'}
              onClick={() => setThemeMode('day')}
            >
              白天
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-lg px-4 pb-16 pt-6 sm:px-6">
        <main className="flex flex-col gap-6">
          <section
            className="surface-card-neon p-5 sm:p-6"
            aria-labelledby="form-heading"
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <h2
                  id="form-heading"
                  className="font-display text-xs font-bold uppercase tracking-widest text-on-surface-variant"
                >
                  生成和弦
                </h2>
                <p className="mt-2 text-sm text-slate-300">
                  必填歌名；歌手用于消歧同名歌曲
                </p>
              </div>
              <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/5 ring-1 ring-white/10 sm:flex">
                <Music className="h-5 w-5 text-primary-500" aria-hidden />
              </div>
            </div>

            <form onSubmit={handleGenerate} className="flex flex-col gap-5">
              <div>
                <label
                  htmlFor="song"
                  className="mb-2 block text-sm font-semibold text-slate-200"
                >
                  歌曲名称
                  <span className="ml-1 text-primary-500">*</span>
                </label>
                <div className="relative">
                  <Music
                    className="pointer-events-none absolute left-3 top-1/2 h-[1.125rem] w-[1.125rem] -translate-y-1/2 text-slate-500"
                    aria-hidden
                  />
                  <input
                    id="song"
                    type="text"
                    placeholder="例如：海阔天空"
                    required
                    value={songName}
                    onChange={(e) => setSongName(e.target.value)}
                    className="input-neon transition-all-smooth w-full rounded-lg py-3.5 pl-10 pr-4 text-sm sm:text-base"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="artist"
                  className="mb-2 block text-sm font-semibold text-slate-200"
                >
                  歌手
                  <span className="ml-1.5 font-normal text-on-surface-variant">
                    (可选)
                  </span>
                </label>
                <input
                  id="artist"
                  type="text"
                  placeholder="例如：Beyond"
                  value={artist}
                  onChange={(e) => setArtist(e.target.value)}
                  className="input-neon transition-all-smooth w-full rounded-lg px-4 py-3.5 text-sm sm:text-base"
                />
              </div>

              <button
                type="submit"
                disabled={loading || !songName.trim()}
                className="btn-neon-primary transition-all-smooth mt-1 flex w-full items-center justify-center gap-2 rounded-full py-3.5 text-sm font-bold sm:text-[15px]"
              >
                {loading ? (
                  <>
                    <svg
                      className="h-5 w-5 animate-spin text-black/80"
                      xmlns="http://www.w3.org/2000/svg"
                      fill="none"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <circle
                        className="opacity-25"
                        cx="12"
                        cy="12"
                        r="10"
                        stroke="currentColor"
                        strokeWidth="4"
                      />
                      <path
                        className="opacity-85"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                      />
                    </svg>
                    正在生成…
                  </>
                ) : (
                  <>
                    <Search className="h-5 w-5" strokeWidth={2.25} />
                    生成和弦谱
                  </>
                )}
              </button>
            </form>
          </section>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/35 bg-red-950/45 px-4 py-3.5 text-sm leading-relaxed text-red-100"
            >
              <span className="font-semibold text-red-50">出错了</span>
              <span className="mt-1 block text-red-100/90">{error}</span>
            </div>
          )}

          {chordData && chordLayout && (
            <section
              className="surface-card-neon animate-in fade-in zoom-in-95 slide-in-from-bottom-3 p-5 duration-500 sm:p-6"
              aria-labelledby="result-heading"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2
                  id="result-heading"
                  className="font-display flex min-w-0 flex-1 items-center gap-2 text-lg font-bold tracking-tight text-white"
                >
                  <span className="h-5 w-1 shrink-0 rounded-full bg-primary-500" aria-hidden />
                  <span className="truncate">《{chordData.song_name}》</span>
                </h2>
                <div
                  className="inline-flex shrink-0 rounded-full border border-white/10 bg-black/20 p-1"
                  role="group"
                  aria-label="谱面显示模式"
                >
                  <button
                    type="button"
                    onClick={() => setDisplayMode('inline')}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-all-smooth ${
                      displayMode === 'inline'
                        ? 'bg-primary-500 text-black'
                        : 'text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    普通模式
                  </button>
                  <button
                    type="button"
                    onClick={() => setDisplayMode('sheet')}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-all-smooth ${
                      displayMode === 'sheet'
                        ? 'bg-primary-500 text-black'
                        : 'text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    专业谱面模式
                  </button>
                </div>
              </div>
              {(chordData.key_signature || chordData.time_signature || chordData.tempo_bpm) && (
                <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                  {chordData.key_signature && (
                    <span className="rounded-full border border-white/10 bg-black/25 px-2.5 py-1 text-slate-200">
                      调式：{chordData.key_signature}
                    </span>
                  )}
                  {chordData.time_signature && (
                    <span className="rounded-full border border-white/10 bg-black/25 px-2.5 py-1 text-slate-200">
                      节拍：{chordData.time_signature}
                    </span>
                  )}
                  {typeof chordData.tempo_bpm === 'number' && chordData.tempo_bpm > 0 && (
                    <span className="rounded-full border border-white/10 bg-black/25 px-2.5 py-1 text-slate-200">
                      拍速：{chordData.tempo_bpm} BPM
                    </span>
                  )}
                </div>
              )}
              <div className={`font-mono ${displayMode === 'sheet' ? 'text-sm' : 'text-base'}`}>
                <div className="rounded-xl border border-white/5 bg-black/25 p-4 ring-1 ring-white/[0.04] sm:p-5">
                  {chordLayout}
                </div>
              </div>
            </section>
          )}
        </main>

        <footer className="mt-10 text-center text-xs text-on-surface-variant/90">
          本工具仅供学习与交流，生成内容请以唱片出版物为准核对。
        </footer>
      </div>
    </div>
  )
}

export default App

import {
  ExternalLink,
  Guitar,
  Heart,
  Music,
  Search,
  Settings as SettingsIcon,
  User,
  UserRound,
} from 'lucide-react'
import axios from 'axios'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import './index.css'
import {
  getApiRoot,
  useChordGenerate,
  type ChordLine,
  type ChordResponse,
} from './hooks/use-chord-generate'
import {
  createGridMeasureBundle,
  defaultGridMeasurer,
  type GridMeasurer,
} from './utils/chord-layout-metrics'

type DisplayMode = 'inline' | 'sheet'
type ThemeMode = 'night' | 'day'
type BottomTab = 'mine' | 'generator' | 'settings'
type MineTab = 'history' | 'favorites'
const THEME_STORAGE_KEY = 'chord_theme_mode'
const LEGACY_HISTORY_STORAGE_KEY = 'chord_history_items'
const LEGACY_FAVORITE_STORAGE_KEY = 'chord_favorite_items'
const LEGACY_LOG_STORAGE_KEY = 'chord_runtime_logs'
const MAX_HISTORY_SIZE = 80
const MAX_LOG_SIZE = 150
const STORAGE_SYNC_DELAY_MS = 450

type SavedChordItem = {
  id: string
  songName: string
  artist: string
  createdAt: string
  data: ChordResponse
}

type GenerationLogItem = {
  id: string
  songName: string
  artist: string
  createdAt: string
  durationMs: number
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

type StorageSnapshot = {
  history_items: SavedChordItem[]
  favorite_items: SavedChordItem[]
  runtime_logs: GenerationLogItem[]
}

const UI_TEXT = {
  appTitle: '\u548c\u5f26\u9b54\u6cd5',
  appSubtitle: '\u8f93\u5165\u6b4c\u540d\u4e0e\u6b4c\u624b\uff0c\u4e00\u952e\u751f\u6210\u5409\u4ed6\u548c\u5f26\u8c31',
  themeToggleLabel: '\u4e3b\u9898\u6a21\u5f0f\u5207\u6362',
  night: '\u591c\u665a',
  day: '\u767d\u5929',
  generateTitle: '\u751f\u6210\u548c\u5f26',
  generateHint: '\u586b\u5199\u6b4c\u540d\uff0c\u5c3d\u91cf\u5199\u5168\u6b4c\u624b\u540d\uff0c\u51cf\u5c11\u540c\u540d\u6b4c\u66f2\u6b67\u4e49\u3002',
  songName: '\u6b4c\u66f2\u540d\u79f0',
  songPlaceholder: '\u4f8b\u5982\uff1a\u6674\u5929',
  artist: '\u6b4c\u624b',
  optional: '\u53ef\u9009',
  artistPlaceholder: '\u4f8b\u5982\uff1aBeyond',
  generating: '\u6b63\u5728\u751f\u6210\u548c\u5f26\u2026',
  generateBtn: '\u751f\u6210\u548c\u5f26',
  errorTitle: '\u51fa\u9519\u4e86',
  resultModeLabel: '\u8c31\u9762\u663e\u793a\u6a21\u5f0f',
  modeInline: '\u666e\u901a\u6a21\u5f0f',
  modeSheet: '\u4e13\u4e1a\u8c31\u9762\u6a21\u5f0f',
  keySignature: '\u8c03\u5f0f',
  timeSignature: '\u8282\u62cd',
  tempo: '\u901f\u5ea6',
  favorite: '\u6536\u85cf',
  favorited: '\u5df2\u6536\u85cf',
  mine: '\u6211\u7684',
  mineTitle: '\u6211\u7684',
  mineSubtitle: '\u4e3a\u60a8\u7cbe\u5fc3\u6311\u9009\u7684\u97f3\u6548\u5386\u53f2\u548c\u751f\u6210\u7684\u6770\u4f5c\u3002',
  generator: '\u751f\u6210\u5668',
  settings: '\u8bbe\u7f6e',
  history: '\u5386\u53f2\u8bb0\u5f55',
  favorites: '\u6536\u85cf\u5939',
  emptyHistory: '\u6682\u65e0\u5386\u53f2\u8bb0\u5f55',
  emptyFavorites: '\u6682\u65e0\u6536\u85cf\uff0c\u53ef\u5728\u751f\u6210\u5668\u4e2d\u6dfb\u52a0',
  openInGenerator: '\u5728\u751f\u6210\u5668\u4e2d\u67e5\u770b',
  remove: '\u79fb\u9664',
  removeConfirm: '\u786e\u5b9a\u8981\u79fb\u9664\u8fd9\u6761\u8bb0\u5f55\u5417\uff1f',
  logsTitle: '\u65e5\u5fd7\u4fe1\u606f',
  noLogs: '\u6682\u65e0\u65e5\u5fd7',
  duration: '\u8017\u65f6',
  tokenUsage: '\u672c\u6b21 Token',
  tokenInput: '\u8f93\u5165',
  tokenOutput: '\u8f93\u51fa',
  tokenTotal: '\u5408\u8ba1',
  lyricsSource: '\u6b4c\u8bcd\u6765\u6e90',
  confidence: '\u7f6e\u4fe1\u5ea6',
  orderCorrected: '\u987a\u5e8f\u5df2\u4fee\u6b63',
  candidateAbnormal: '\u5019\u9009\u5f02\u5e38',
  expandDetails: '\u5c55\u5f00\u8be6\u60c5',
  collapseDetails: '\u6536\u8d77\u8be6\u60c5',
  footer:
    '\u672c\u5de5\u5177\u4ec5\u4f9b\u5b66\u4e60\u4e0e\u4ea4\u6d41\uff1b\u751f\u6210\u5185\u5bb9\u8bf7\u4ee5\u6743\u5a01\u8d44\u6599\u4e3a\u51c6\u5e76\u81ea\u884c\u6838\u5bf9\u3002',
} as const

function storageSnapshotUrl(): string {
  const root = getApiRoot()
  const path = '/api/storage/snapshot'
  return root ? `${root}${path}` : path
}

async function fetchStorageSnapshot(): Promise<StorageSnapshot | null> {
  try {
    const response = await axios.get<StorageSnapshot>(storageSnapshotUrl())
    return response.data
  } catch {
    return null
  }
}

async function pushStorageSnapshot(snapshot: StorageSnapshot): Promise<void> {
  await axios.put(storageSnapshotUrl(), snapshot)
}

function isSnapshotEmpty(snapshot: StorageSnapshot): boolean {
  return (
    (snapshot.history_items?.length ?? 0) === 0 &&
    (snapshot.favorite_items?.length ?? 0) === 0 &&
    (snapshot.runtime_logs?.length ?? 0) === 0
  )
}

function readLegacyArray<T>(key: string): T[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

function readLegacySnapshot(): StorageSnapshot {
  return {
    history_items: readLegacyArray<SavedChordItem>(LEGACY_HISTORY_STORAGE_KEY),
    favorite_items: readLegacyArray<SavedChordItem>(LEGACY_FAVORITE_STORAGE_KEY),
    runtime_logs: readLegacyArray<GenerationLogItem>(LEGACY_LOG_STORAGE_KEY),
  }
}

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
  /** ?????????????? */
  lanes: PlacedChord[][]
  /** ???/?????????????????? */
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
   * ???????anchor + max(????????) ????????????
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
  const [activeTab, setActiveTab] = useState<BottomTab>('generator')
  const [mineTab, setMineTab] = useState<MineTab>('history')
  const [historyItems, setHistoryItems] = useState<SavedChordItem[]>([])
  const [favoriteItems, setFavoriteItems] = useState<SavedChordItem[]>([])
  const [runtimeLogs, setRuntimeLogs] = useState<GenerationLogItem[]>([])
  const [storageHydrated, setStorageHydrated] = useState(false)
  const [viewingResult, setViewingResult] = useState<ChordResponse | null>(null)
  const [resultMetaExpanded, setResultMetaExpanded] = useState(false)
  const syncTimerRef = useRef<number | null>(null)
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

  useEffect(() => {
    let mounted = true
    ;(async () => {
      const snapshot = await fetchStorageSnapshot()
      if (!mounted) return
      if (snapshot && !isSnapshotEmpty(snapshot)) {
        setHistoryItems(snapshot.history_items ?? [])
        setFavoriteItems(snapshot.favorite_items ?? [])
        setRuntimeLogs(snapshot.runtime_logs ?? [])
      } else {
        const legacySnapshot = readLegacySnapshot()
        if (!isSnapshotEmpty(legacySnapshot)) {
          setHistoryItems(legacySnapshot.history_items)
          setFavoriteItems(legacySnapshot.favorite_items)
          setRuntimeLogs(legacySnapshot.runtime_logs)
          await pushStorageSnapshot(legacySnapshot).catch(() => undefined)
        }
      }
      setStorageHydrated(true)
    })()
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    if (!storageHydrated) return
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current)
    }
    syncTimerRef.current = window.setTimeout(() => {
      void pushStorageSnapshot({
        history_items: historyItems,
        favorite_items: favoriteItems,
        runtime_logs: runtimeLogs,
      }).catch(() => undefined)
    }, STORAGE_SYNC_DELAY_MS)
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current)
      }
    }
  }, [storageHydrated, historyItems, favoriteItems, runtimeLogs])

  const pushGenerationLog = (payload: Omit<GenerationLogItem, 'id'>) => {
    const item: GenerationLogItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      ...payload,
    }
    setRuntimeLogs((prev) => [item, ...prev].slice(0, MAX_LOG_SIZE))
  }

  const currentResult = viewingResult ?? chordData
  const isFavorited = useMemo(() => {
    const song = currentResult?.song_name
    if (!song) return false
    return favoriteItems.some((item) => item.songName === song)
  }, [currentResult?.song_name, favoriteItems])
  const resultWarnings = useMemo(() => currentResult?.warning_messages ?? [], [currentResult?.warning_messages])

  useEffect(() => {
    setResultMetaExpanded(false)
  }, [currentResult?.song_name])

  /** ??????? class????? span ????????? */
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
    if (!currentResult?.chords_text) return null
    const normalized = normalizeResponseLines(currentResult.chords_text, currentResult.lines)
    return buildLayout(normalized, gridBundle.measurer)
  }, [currentResult, gridBundle.measurer])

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
    setViewingResult(null)
    setActiveTab('generator')
    const startedAt = Date.now()
    const result = await generate(songName, artist)
    if (!result?.song_name) return
    const item: SavedChordItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      songName: result.song_name,
      artist: artist.trim(),
      createdAt: new Date().toISOString(),
      data: result,
    }
    setHistoryItems((prev) => [item, ...prev].slice(0, MAX_HISTORY_SIZE))
    setViewingResult(result)
    const inTokens = result.prompt_tokens ?? 0
    const outTokens = result.completion_tokens ?? 0
    const totalTokens = result.total_tokens ?? inTokens + outTokens
    pushGenerationLog({
      songName: item.songName,
      artist: item.artist,
      createdAt: new Date().toISOString(),
      durationMs: Math.max(1, Date.now() - startedAt),
      promptTokens: inTokens,
      completionTokens: outTokens,
      totalTokens,
    })
  }

  const handleToggleFavorite = () => {
    if (!currentResult?.song_name) return
    const existing = favoriteItems.find((item) => item.songName === currentResult.song_name)
    if (existing) {
      setFavoriteItems((prev) => prev.filter((item) => item.id !== existing.id))
      return
    }
    const item: SavedChordItem = {
      id: `fav-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      songName: currentResult.song_name,
      artist: artist.trim(),
      createdAt: new Date().toISOString(),
      data: currentResult,
    }
    setFavoriteItems((prev) => [item, ...prev])
  }

  const openSavedItem = (item: SavedChordItem) => {
    setViewingResult(item.data)
    setSongName(item.songName)
    setArtist(item.artist)
    setDisplayMode('inline')
    setActiveTab('generator')
  }

  const removeHistoryItem = (id: string) => {
    if (typeof window !== 'undefined' && !window.confirm(UI_TEXT.removeConfirm)) return
    setHistoryItems((prev) => prev.filter((item) => item.id !== id))
  }

  const removeFavoriteItem = (id: string) => {
    if (typeof window !== 'undefined' && !window.confirm(UI_TEXT.removeConfirm)) return
    setFavoriteItems((prev) => prev.filter((item) => item.id !== id))
  }

  return (
    <div className="min-h-screen bg-app-guitar text-foreground" data-theme={themeMode}>
      <header className="sticky-header-neon">
        <div className="mx-auto flex max-w-lg items-center gap-3 px-4 py-4">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/5 ring-1 ring-white/10"
            aria-hidden
          >
            <Guitar className="h-6 w-6 text-primary-500" strokeWidth={1.75} />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-lg font-bold tracking-tight text-white sm:text-xl">
              {UI_TEXT.appTitle}
            </h1>
            <p className="truncate text-xs text-on-surface-variant sm:text-sm">
              {UI_TEXT.appSubtitle}
            </p>
          </div>
          <div className="theme-toggle-group" role="group" aria-label={UI_TEXT.themeToggleLabel}>
            <button
              type="button"
              className={`theme-toggle-btn ${themeMode === 'night' ? 'theme-toggle-btn-active' : ''}`}
              aria-pressed={themeMode === 'night'}
              onClick={() => setThemeMode('night')}
            >
              {UI_TEXT.night}
            </button>
            <button
              type="button"
              className={`theme-toggle-btn ${themeMode === 'day' ? 'theme-toggle-btn-active' : ''}`}
              aria-pressed={themeMode === 'day'}
              onClick={() => setThemeMode('day')}
            >
              {UI_TEXT.day}
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-lg px-4 pb-24 pt-6 sm:px-6">
        {activeTab === 'mine' && (
          <main className="flex flex-col gap-3 pt-1">
            <section className="surface-card-neon p-5 sm:p-6">
              <div
                className="mine-tab-switch"
                role="tablist"
                aria-label={UI_TEXT.mine}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mineTab === 'history'}
                  onClick={() => setMineTab('history')}
                  className={`mine-tab-btn transition-all-smooth ${
                    mineTab === 'history' ? 'mine-tab-btn-active' : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  {UI_TEXT.history}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mineTab === 'favorites'}
                  onClick={() => setMineTab('favorites')}
                  className={`mine-tab-btn transition-all-smooth ${
                    mineTab === 'favorites'
                      ? 'mine-tab-btn-active'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  {UI_TEXT.favorites}
                </button>
              </div>
            </section>

            <section className="mine-list-shell mt-1">
              <div className="flex flex-col gap-5">
                {mineTab === 'history' &&
                  historyItems.map((item) => (
                    <article
                      key={item.id}
                      className="mine-entry-card text-sm"
                    >
                      <div className="mine-entry-head">
                        <h3 className="mine-entry-title">{`\u300a${item.songName}\u300b`}</h3>
                      </div>
                      <p className="mine-meta-line">
                        <User className="h-3.5 w-3.5" />
                        <span>{item.artist || '-'}</span>
                        <span className="mine-meta-dot" aria-hidden />
                        <span>{new Date(item.createdAt).toLocaleString('zh-CN', { hour12: false })}</span>
                      </p>
                      <div className="mine-actions-row">
                        <button
                          type="button"
                          className="mine-action-btn mine-action-btn-danger"
                          onClick={() => removeHistoryItem(item.id)}
                        >
                          {UI_TEXT.remove}
                        </button>
                        <button
                          type="button"
                          className="mine-action-btn mine-action-btn-primary mine-action-btn-wide"
                          onClick={() => openSavedItem(item)}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          {UI_TEXT.openInGenerator}
                        </button>
                      </div>
                    </article>
                  ))}

                {mineTab === 'favorites' &&
                  favoriteItems.map((item) => (
                    <article
                      key={item.id}
                      className="mine-entry-card text-sm"
                    >
                      <div className="mine-entry-head">
                        <h3 className="mine-entry-title">{`\u300a${item.songName}\u300b`}</h3>
                      </div>
                      <p className="mine-meta-line">
                        <User className="h-3.5 w-3.5" />
                        <span>{item.artist || '-'}</span>
                        <span className="mine-meta-dot" aria-hidden />
                        <span>{new Date(item.createdAt).toLocaleString('zh-CN', { hour12: false })}</span>
                      </p>
                      <div className="mine-actions-row">
                        <button
                          type="button"
                          className="mine-action-btn mine-action-btn-danger"
                          onClick={() => removeFavoriteItem(item.id)}
                        >
                          {UI_TEXT.remove}
                        </button>
                        <button
                          type="button"
                          className="mine-action-btn mine-action-btn-primary mine-action-btn-wide"
                          onClick={() => openSavedItem(item)}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          {UI_TEXT.openInGenerator}
                        </button>
                      </div>
                    </article>
                  ))}

                {mineTab === 'history' && historyItems.length === 0 && (
                  <p className="text-sm text-on-surface-variant">{UI_TEXT.emptyHistory}</p>
                )}
                {mineTab === 'favorites' && favoriteItems.length === 0 && (
                  <p className="text-sm text-on-surface-variant">{UI_TEXT.emptyFavorites}</p>
                )}
              </div>
            </section>
          </main>
        )}

        {activeTab === 'generator' && (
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
                  {UI_TEXT.generateTitle}
                </h2>
                <p className="mt-2 text-sm text-slate-300">
                  {UI_TEXT.generateHint}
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
                  {UI_TEXT.songName}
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
                    placeholder={UI_TEXT.songPlaceholder}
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
                  {UI_TEXT.artist}
                  <span className="ml-1.5 font-normal text-on-surface-variant">
                    ({UI_TEXT.optional})
                  </span>
                </label>
                <input
                  id="artist"
                  type="text"
                  placeholder={UI_TEXT.artistPlaceholder}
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
                    {UI_TEXT.generating}
                  </>
                ) : (
                  <>
                    <Search className="h-5 w-5" strokeWidth={2.25} />
                    {UI_TEXT.generateBtn}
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
              <span className="font-semibold text-red-50">{UI_TEXT.errorTitle}</span>
              <span className="mt-1 block text-red-100/90">{error}</span>
            </div>
          )}

          {currentResult && chordLayout && (
            <section
              className="surface-card-neon animate-in fade-in zoom-in-95 slide-in-from-bottom-3 p-5 duration-500 sm:p-6"
              aria-labelledby="result-heading"
            >
              <div className="mb-3">
                <h2
                  id="result-heading"
                  className="font-display mb-3 flex min-w-0 items-center justify-between gap-3 text-lg font-bold tracking-tight text-white"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="h-5 w-1 shrink-0 rounded-full bg-primary-500" aria-hidden />
                    <span className="truncate">{`\u300a${currentResult.song_name}\u300b`}</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleFavorite}
                    className={`favorite-toggle-btn inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all-smooth ${
                      isFavorited
                        ? 'favorite-toggle-btn-active border-pink-300/55 bg-pink-400/20 text-pink-100'
                        : 'border-white/15 bg-black/20 text-slate-200 hover:bg-white/5'
                    }`}
                  >
                    <Heart className="h-3.5 w-3.5" />
                    {isFavorited ? UI_TEXT.favorited : UI_TEXT.favorite}
                  </button>
                </h2>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    className="inline-flex rounded-full border border-white/10 bg-black/20 p-1"
                    role="group"
                    aria-label={UI_TEXT.resultModeLabel}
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
                      {UI_TEXT.modeInline}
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
                      {UI_TEXT.modeSheet}
                    </button>
                  </div>
                  <button
                    type="button"
                    className="rounded-full border border-white/15 bg-black/15 px-3 py-1.5 text-xs text-slate-200 transition-all-smooth hover:bg-white/5"
                    onClick={() => setResultMetaExpanded((prev) => !prev)}
                  >
                    {resultMetaExpanded ? UI_TEXT.collapseDetails : UI_TEXT.expandDetails}
                  </button>
                </div>
              </div>
              {resultMetaExpanded && (
                <>
                  {(currentResult.key_signature ||
                    currentResult.time_signature ||
                    currentResult.tempo_bpm ||
                    currentResult.lyrics_source ||
                    typeof currentResult.lyrics_confidence === 'number' ||
                    currentResult.order_corrected ||
                    currentResult.candidate_anomaly_flag) && (
                    <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                      {currentResult.key_signature && (
                        <span className="rounded-full border border-white/10 bg-black/25 px-2.5 py-1 text-slate-200">
                          {`${UI_TEXT.keySignature}\uff1a${currentResult.key_signature}`}
                        </span>
                      )}
                      {currentResult.time_signature && (
                        <span className="rounded-full border border-white/10 bg-black/25 px-2.5 py-1 text-slate-200">
                          {`${UI_TEXT.timeSignature}\uff1a${currentResult.time_signature}`}
                        </span>
                      )}
                      {typeof currentResult.tempo_bpm === 'number' && currentResult.tempo_bpm > 0 && (
                        <span className="rounded-full border border-white/10 bg-black/25 px-2.5 py-1 text-slate-200">
                          {`${UI_TEXT.tempo}\uff1a${currentResult.tempo_bpm} BPM`}
                        </span>
                      )}
                      {currentResult.lyrics_source && (
                        <span className="rounded-full border border-white/10 bg-black/25 px-2.5 py-1 text-slate-200">
                          {`${UI_TEXT.lyricsSource}\uff1a${currentResult.lyrics_source}`}
                        </span>
                      )}
                      {typeof currentResult.lyrics_confidence === 'number' && (
                        <span className="rounded-full border border-white/10 bg-black/25 px-2.5 py-1 text-slate-200">
                          {`${UI_TEXT.confidence}\uff1a${currentResult.lyrics_confidence.toFixed(2)}`}
                        </span>
                      )}
                      {currentResult.order_corrected && (
                        <span className="warning-pill rounded-full border border-amber-300/30 bg-amber-400/15 px-2.5 py-1 text-amber-100">
                          {UI_TEXT.orderCorrected}
                        </span>
                      )}
                      {currentResult.candidate_anomaly_flag && (
                        <span className="warning-pill rounded-full border border-amber-300/30 bg-amber-400/15 px-2.5 py-1 text-amber-100">
                          {UI_TEXT.candidateAbnormal}
                        </span>
                      )}
                    </div>
                  )}
                  {resultWarnings.length > 0 && (
                    <div className="warning-panel mb-3 rounded-xl border border-amber-300/25 bg-amber-400/10 px-4 py-3 text-sm leading-relaxed text-amber-50">
                      {resultWarnings.map((message, idx) => (
                        <p key={`${message}-${idx}`}>{message}</p>
                      ))}
                    </div>
                  )}
                </>
              )}
              <div className={`font-mono ${displayMode === 'sheet' ? 'text-sm' : 'text-base'}`}>
                <div className="rounded-xl border border-white/5 bg-black/25 p-4 ring-1 ring-white/[0.04] sm:p-5">
                  {chordLayout}
                </div>
              </div>
            </section>
          )}
          </main>
        )}

        {activeTab === 'settings' && (
          <main className="flex flex-col gap-4">
            <section className="surface-card-neon p-5 sm:p-6">
              <h2 className="font-display text-base font-semibold text-foreground">
                {UI_TEXT.logsTitle}
              </h2>
              <div className="runtime-log-scroll logs-list-shell mt-4 flex max-h-[56vh] flex-col gap-3 overflow-auto text-xs text-slate-200">
                {runtimeLogs.map((log) => (
                  <article key={log.id} className="logs-entry-card">
                    <div className="truncate text-base font-semibold text-foreground">
                      {`\u300a${log.songName}\u300b`}
                    </div>
                    <p className="mt-2 text-[11px] text-on-surface-variant">
                      {log.artist || '-'}  {new Date(log.createdAt).toLocaleString('zh-CN', { hour12: false })}
                    </p>
                    <div className="logs-chip-row mt-3 flex flex-wrap items-center gap-2">
                      <span className="logs-chip rounded-full border border-white/10 px-2 py-1">
                        {`${UI_TEXT.tokenInput}: ${log.promptTokens}`}
                      </span>
                      <span className="logs-chip rounded-full border border-white/10 px-2 py-1">
                        {`${UI_TEXT.tokenOutput}: ${log.completionTokens}`}
                      </span>
                      <span className="logs-chip rounded-full border border-white/10 px-2 py-1">
                        {`${UI_TEXT.tokenTotal}: ${log.totalTokens}`}
                      </span>
                      <span className="logs-chip rounded-full border border-white/10 px-2 py-1">
                        {`${UI_TEXT.duration}: ${(log.durationMs / 1000).toFixed(2)}s`}
                      </span>
                    </div>
                  </article>
                ))}
                {runtimeLogs.length === 0 && (
                  <p className="text-on-surface-variant">{UI_TEXT.noLogs}</p>
                )}
              </div>
            </section>
          </main>
        )}

        <footer className="mt-10 text-center text-xs text-on-surface-variant/90">
          {UI_TEXT.footer}
        </footer>
      </div>

      <nav className="bottom-nav-shell fixed bottom-0 left-0 right-0">
        <div className="bottom-nav-inner mx-auto flex max-w-lg items-center justify-around px-3 py-2">
          <button
            type="button"
            onClick={() => setActiveTab('mine')}
            className={`bottom-nav-btn transition-all-smooth ${
              activeTab === 'mine' ? 'bottom-nav-btn-active' : 'bottom-nav-btn-inactive'
            }`}
          >
            <span className="bottom-nav-icon-wrap">
              <UserRound className="h-4 w-4" />
            </span>
            <span className="bottom-nav-label">{UI_TEXT.mine}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('generator')}
            className={`bottom-nav-btn transition-all-smooth ${
              activeTab === 'generator' ? 'bottom-nav-btn-active' : 'bottom-nav-btn-inactive'
            }`}
          >
            <span className="bottom-nav-icon-wrap">
              <Music className="h-4 w-4" />
            </span>
            <span className="bottom-nav-label">{UI_TEXT.generator}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`bottom-nav-btn transition-all-smooth ${
              activeTab === 'settings' ? 'bottom-nav-btn-active' : 'bottom-nav-btn-inactive'
            }`}
          >
            <span className="bottom-nav-icon-wrap">
              <SettingsIcon className="h-4 w-4" />
            </span>
            <span className="bottom-nav-label">{UI_TEXT.settings}</span>
          </button>
        </div>
      </nav>
    </div>
  )
}

export default App

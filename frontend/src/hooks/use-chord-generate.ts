import axios from 'axios'
import { useCallback, useState } from 'react'

export interface ChordPosition {
  symbol: string
  char_index: number
  beat?: number | null
}

export interface ChordLine {
  section?: string | null
  lyric: string
  chords: ChordPosition[]
}

export interface ChordResponse {
  song_name: string
  chords_text: string
  format_version?: 'v1' | 'v2' | string
  lines?: ChordLine[]
  raw_text?: string
  lyrics_source?: string
  lyrics_confidence?: number
  lyric_mismatch_lines?: number[]
  key_signature?: string
  time_signature?: string
  tempo_bpm?: number
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
  low_confidence_warning?: boolean
  candidate_anomaly_flag?: boolean
  order_corrected?: boolean
  warning_messages?: string[]
  error?: string
}

/**
 * 解析 Vite 注入的环境变量，得到 API 根 URL（无尾斜杠）。
 * NOTE: 生产构建与 Capacitor 需显式配置，否则无法用相对路径访问远端服务。
 */
export function getApiRoot(): string {
  const raw = import.meta.env.VITE_API_BASE_URL?.trim()
  if (!raw) return ''
  return raw.replace(/\/+$/, '')
}

function chordsGenerateUrl(): string {
  const root = getApiRoot()
  const path = '/api/chords/generate'
  return root ? `${root}${path}` : path
}

/**
 * 和弦生成：封装请求、加载态与错误信息，供页面组件消费。
 */
export function useChordGenerate() {
  const [loading, setLoading] = useState(false)
  const [chordData, setChordData] = useState<ChordResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const generate = useCallback(async (songName: string, artist: string, lyricsText?: string) => {
    setLoading(true)
    setError(null)
    setChordData(null)

    try {
      const response = await axios.post<ChordResponse>(chordsGenerateUrl(), {
        song_name: songName,
        artist: artist || null,
        lyrics_text: lyricsText?.trim() ? lyricsText : null,
      })
      setChordData(response.data)
      return response.data
    } catch (e: unknown) {
      if (axios.isAxiosError(e)) {
        const data = e.response?.data as { detail?: unknown } | undefined
        const detail = data?.detail
        const detailStr =
          typeof detail === 'string'
            ? detail
            : Array.isArray(detail)
              ? detail.map((x) => String(x)).join('; ')
              : undefined
        setError(
          detailStr ?? `${e.message}（请求: ${String(e.config?.url)}）`,
        )
      } else if (e instanceof Error) {
        setError(e.message)
      } else {
        setError('请求失败：未知错误')
      }
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  return { loading, chordData, error, generate }
}

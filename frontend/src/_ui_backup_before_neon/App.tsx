import { Guitar, Music, Search, Sparkles } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import './index.css'
import { useChordGenerate } from './hooks/use-chord-generate'

/**
 * 将和弦标记 [C]、[Am7] 等拆成片段并赋予「标签化」视觉，便于扫读谱面。
 */
function renderChordSegments(text: string) {
  const parts = text.split(/(\[[A-Za-z0-9#/]+\])/g)
  return parts.map((part, index) => {
    const key = `${index}:${part}`
    if (part.startsWith('[') && part.endsWith(']')) {
      const chord = part.slice(1, -1)
      return (
        <span
          key={key}
          className="inline-block align-super text-primary-700 font-bold text-xs sm:text-sm mx-0.5 px-2 py-0.5 rounded-lg bg-primary-100 border border-primary-200/60 shadow-sm"
        >
          {chord}
        </span>
      )
    }
    return (
      <span key={key} className="text-slate-800 leading-relaxed">
        {part}
      </span>
    )
  })
}

function App() {
  const [songName, setSongName] = useState('')
  const [artist, setArtist] = useState('')
  const { loading, chordData, error, generate } = useChordGenerate()

  const chordSegments = useMemo(
    () => (chordData?.chords_text ? renderChordSegments(chordData.chords_text) : null),
    [chordData?.chords_text],
  )

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault()
    if (!songName.trim()) return
    await generate(songName, artist)
  }

  return (
    <div className="relative min-h-screen bg-app-mesh text-foreground">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary-300/40 to-transparent"
        aria-hidden="true"
      />

      <div className="relative z-10 mx-auto flex min-h-screen max-w-lg flex-col px-4 pb-16 pt-8 sm:pt-12 md:px-6">
        <header className="mb-10 flex flex-col items-center text-center">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-slate-200/80 bg-white/80 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 shadow-sm backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5 text-primary-500" aria-hidden />
            AI 和弦助手
          </div>
          <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-primary-600 shadow-md shadow-primary-900/5 ring-1 ring-slate-900/5">
            <Guitar className="h-7 w-7" strokeWidth={1.75} aria-hidden />
          </div>
          <h1 className="gradient-text-title text-3xl font-extrabold tracking-tight sm:text-4xl sm:leading-tight">
            和弦魔法生成器
          </h1>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-slate-600 sm:text-base">
            输入歌名与歌手，一键生成可弹唱的吉他和弦谱，专注中文曲目与歌词准确性。
          </p>
        </header>

        <main className="flex flex-1 flex-col gap-6">
          <section className="surface-card p-6 sm:p-8" aria-labelledby="form-heading">
            <div className="mb-6 flex items-center justify-between gap-3">
              <div>
                <h2 id="form-heading" className="text-lg font-bold text-slate-900">
                  开始创作
                </h2>
                <p className="mt-1 text-sm text-slate-500">必填歌名；歌手用于消歧同名歌曲</p>
              </div>
              <div className="hidden h-10 w-10 shrink-0 rounded-xl bg-primary-50 text-primary-600 sm:flex items-center justify-center">
                <Music className="h-5 w-5" aria-hidden />
              </div>
            </div>

            <form onSubmit={handleGenerate} className="flex flex-col gap-5">
              <div>
                <label
                  htmlFor="song"
                  className="mb-2 block text-sm font-semibold text-slate-800"
                >
                  歌曲名称
                  <span className="ml-1 text-primary-600">*</span>
                </label>
                <div className="relative">
                  <Music
                    className="pointer-events-none absolute left-3.5 top-1/2 h-[1.125rem] w-[1.125rem] -translate-y-1/2 text-slate-400"
                    aria-hidden
                  />
                  <input
                    id="song"
                    type="text"
                    placeholder="例如：成都"
                    required
                    value={songName}
                    onChange={(e) => setSongName(e.target.value)}
                    className="transition-all-smooth w-full rounded-xl border border-slate-200/90 bg-white py-3.5 pl-11 pr-4 text-slate-900 placeholder:text-slate-400 shadow-inner shadow-slate-900/[0.02] focus:border-primary-400 focus:outline-none focus:ring-2 focus:ring-primary-500/25"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="artist" className="mb-2 block text-sm font-semibold text-slate-800">
                  歌手
                  <span className="ml-1.5 font-normal text-slate-400">(可选)</span>
                </label>
                <input
                  id="artist"
                  type="text"
                  placeholder="例如：赵雷"
                  value={artist}
                  onChange={(e) => setArtist(e.target.value)}
                  className="transition-all-smooth w-full rounded-xl border border-slate-200/90 bg-white px-4 py-3.5 text-slate-900 placeholder:text-slate-400 shadow-inner shadow-slate-900/[0.02] focus:border-primary-400 focus:outline-none focus:ring-2 focus:ring-primary-500/25"
                />
              </div>

              <button
                type="submit"
                disabled={loading || !songName.trim()}
                className="btn-primary-gradient transition-all-smooth mt-1 flex w-full items-center justify-center gap-2 rounded-xl py-4 text-[15px] font-semibold text-white disabled:cursor-not-allowed"
              >
                {loading ? (
                  <>
                    <svg
                      className="h-5 w-5 animate-spin text-white/95"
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
                    <Search className="h-5 w-5 opacity-95" strokeWidth={2.25} />
                    生成和弦谱
                  </>
                )}
              </button>
            </form>
          </section>

          {error && (
            <div
              role="alert"
              className="rounded-2xl border border-red-200/80 bg-red-50/95 px-4 py-3.5 text-sm leading-relaxed text-red-700 shadow-sm"
            >
              <span className="font-semibold text-red-800">出错了</span>
              <span className="mt-1 block text-red-700/95">{error}</span>
            </div>
          )}

          {chordData && chordSegments && (
            <section
              className="surface-card animate-in fade-in zoom-in-95 slide-in-from-bottom-3 p-6 duration-500 sm:p-8"
              aria-labelledby="result-heading"
            >
              <div className="mb-6 flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 pb-5">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-primary-600">
                    生成结果
                  </p>
                  <h2 id="result-heading" className="mt-1 text-xl font-bold text-slate-900">
                    《{chordData.song_name}》
                  </h2>
                  <p className="mt-0.5 text-sm text-slate-500">吉他和弦谱 · 可直接对照弹唱</p>
                </div>
              </div>
              <div className="font-mono text-sm leading-8 text-slate-800 sm:text-base sm:leading-9">
                <div className="whitespace-pre-wrap rounded-xl border border-slate-100/80 bg-slate-50/80 p-4 sm:p-5">
                  {chordSegments}
                </div>
              </div>
            </section>
          )}
        </main>

        <footer className="mt-auto pt-10 text-center text-xs text-slate-400">
          本工具仅供学习与交流，生成内容请以唱片出版物为准核对。
        </footer>
      </div>
    </div>
  )
}

export default App

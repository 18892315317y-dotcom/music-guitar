import { Guitar, Music, Search } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import './index.css'
import { useChordGenerate } from './hooks/use-chord-generate'

/**
 * 将和弦标记 [C]、[Am7] 等拆成片段并赋予独立样式。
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
          className="inline-block relative text-primary-600 font-bold mx-1 -top-3 text-sm bg-primary-50 px-1 rounded shadow-sm"
        >
          {chord}
        </span>
      )
    }
    return (
      <span key={key} className="text-gray-800 leading-8">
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
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 flex flex-col items-center py-10 px-4 md:px-0">
      <header className="w-full max-w-lg mb-8 text-center space-y-4">
        <div className="inline-flex items-center justify-center p-3 bg-white rounded-2xl shadow-sm border border-slate-100 mb-2">
          <Guitar className="w-8 h-8 text-primary-500" />
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          和弦魔法生成器
        </h1>
        <p className="text-slate-500 text-sm sm:text-base">
          输入你想弹的歌名，AI 马上为你生成吉他和弦谱 🎸
        </p>
      </header>

      <main className="w-full max-w-lg flex flex-col gap-6">
        <div className="glass rounded-3xl p-6 shadow-xl shadow-slate-200/50">
          <form onSubmit={handleGenerate} className="flex flex-col gap-4">
            <div className="relative">
              <label
                htmlFor="song"
                className="block text-sm font-medium text-slate-700 mb-1 ml-1"
              >
                歌曲名称 *
              </label>
              <div className="relative flex items-center">
                <Music className="absolute left-4 w-5 h-5 text-slate-400" />
                <input
                  id="song"
                  type="text"
                  placeholder="例如：成都"
                  required
                  value={songName}
                  onChange={(e) => setSongName(e.target.value)}
                  className="w-full pl-12 pr-4 py-3 bg-white/80 border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-primary-500 transition-all-smooth"
                />
              </div>
            </div>

            <div className="relative">
              <label
                htmlFor="artist"
                className="block text-sm font-medium text-slate-700 mb-1 ml-1"
              >
                歌手 (可选)
              </label>
              <input
                id="artist"
                type="text"
                placeholder="例如：赵雷"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                className="w-full px-4 py-3 bg-white/80 border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-primary-500 transition-all-smooth"
              />
            </div>

            <button
              type="submit"
              disabled={loading || !songName.trim()}
              className="mt-2 w-full flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white font-semibold py-3.5 rounded-2xl transition-all-smooth shadow-md hover:shadow-lg disabled:shadow-none"
            >
              {loading ? (
                <>
                  <svg
                    className="animate-spin -ml-1 mr-2 h-5 w-5 text-white"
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
                    ></circle>
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                    ></path>
                  </svg>
                  生成中...
                </>
              ) : (
                <>
                  <Search className="w-5 h-5" />
                  生成和弦谱
                </>
              )}
            </button>
          </form>
        </div>

        {error && (
          <div className="bg-red-50 text-red-600 p-4 rounded-2xl border border-red-100 text-sm">
            {error}
          </div>
        )}

        {chordData && chordSegments && (
          <div className="bg-white rounded-3xl p-6 shadow-xl shadow-slate-200/50 border border-slate-100 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <h2 className="text-xl font-bold text-slate-900 mb-4 pb-4 border-b border-slate-100">
              《{chordData.song_name}》 吉他和弦谱
            </h2>
            <div className="font-mono text-base whitespace-pre-wrap mt-6">{chordSegments}</div>
          </div>
        )}
      </main>
    </div>
  )
}

export default App

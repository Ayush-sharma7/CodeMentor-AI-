import React, { useEffect, useState } from 'react'
import {
  Bookmark,
  Search,
  Star,
  Plus,
  Trash2,
  Copy,
  Check,
  Download,
  Play,
  Sparkles,
  X,
} from 'lucide-react'
import { api } from '../api.js'
import { ListSkeleton } from './Skeleton.jsx'

export default function SnippetsView({ onOpenInPlayground, onAskAI, onRefreshDashboard }) {
  const [snippets, setSnippets] = useState([])
  const [query, setQuery] = useState('')
  const [favOnly, setFavOnly] = useState(false)
  const [loading, setLoading] = useState(false)
  const [copiedId, setCopiedId] = useState(null)
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [topic, setTopic] = useState('Arrays')
  const [notes, setNotes] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')

  const load = async (q = query, fav = favOnly) => {
    setLoading(true)
    setError('')
    try {
      const res = await api.snippets.list(q, fav)
      setSnippets(res.snippets || [])
    } catch (err) {
      setSnippets([])
      setError(err?.message || 'Sign in to view and manage your saved snippets.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load('', false)
  }, [])

  const handleCreate = async (e) => {
    e.preventDefault()
    if (!title.trim() || !code.trim()) return
    setError('')
    try {
      await api.snippets.create({ title, topic, code, notes })
      setTitle('')
      setNotes('')
      setCode('')
      setCreating(false)
      await load()
      onRefreshDashboard?.()
    } catch (err) {
      setError(err?.message || 'Sign in to save snippets.')
    }
  }

  const toggleFav = async (id) => {
    setError('')
    try {
      await api.snippets.toggleFavorite(id)
      load()
    } catch (err) {
      setError(err?.message || 'Could not update snippet.')
    }
  }

  const remove = async (id) => {
    setError('')
    try {
      await api.snippets.remove(id)
      await load()
      onRefreshDashboard?.()
    } catch (err) {
      setError(err?.message || 'Could not delete snippet.')
    }
  }

  const copy = async (s) => {
    try {
      await navigator.clipboard.writeText(s.code)
      setCopiedId(s.id)
      setTimeout(() => setCopiedId(null), 1500)
    } catch {
      // ignore
    }
  }

  const download = (s) => {
    const blob = new Blob([s.code], { type: 'text/x-python;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${s.title.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'snippet'}.py`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4">
      <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            load(query, favOnly)
          }}
          className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]"
        >
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search saved Python snippets..."
              className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white outline-none focus:border-indigo-400"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              const next = !favOnly
              setFavOnly(next)
              load(query, next)
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
              favOnly
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
            }`}
          >
            <Star className="w-3.5 h-3.5" /> Favorites
          </button>
          <button
            type="submit"
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700 cursor-pointer"
          >
            Filter
          </button>
        </form>

        <button
          onClick={() => setCreating(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" /> New Snippet
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
          {error}
        </div>
      )}

      {creating && (
        <form onSubmit={handleCreate} className="glass-card rounded-2xl p-5 space-y-3 border-indigo-500/30">
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-bold text-white">Save New Python Snippet</h3>
            <button type="button" onClick={() => setCreating(false)} className="text-slate-400 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (e.g., Binary Search Template)"
              className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
            />
            <input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Topic (e.g., Searching)"
              className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
            />
          </div>
          <textarea
            required
            rows={5}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="def solve(...):"
            className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs font-mono text-emerald-200 outline-none focus:border-indigo-400"
          />
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes or complexity reminder"
            className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreating(false)} className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-4 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold text-white cursor-pointer">
              Save Snippet
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="glass-card rounded-2xl p-5">
          <ListSkeleton rows={3} />
        </div>
      ) : snippets.length === 0 ? (
        <div className="glass-card rounded-2xl p-12 text-center space-y-2">
          <Bookmark className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-sm font-medium text-white">No saved snippets yet</p>
          <p className="text-xs text-slate-400">
            Save solutions directly from the AI Workspace, Playground, or click <strong>New Snippet</strong> above.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {snippets.map((s) => (
            <div key={s.id} className="glass-card rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">{s.title}</h3>
                  <span className="text-[11px] text-indigo-300">{s.topic}</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => toggleFav(s.id)}
                    className={`p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer ${s.is_favorite ? 'text-amber-400' : 'text-slate-500'}`}
                    title="Favorite"
                  >
                    <Star className={`w-4 h-4 ${s.is_favorite ? 'fill-amber-400' : ''}`} />
                  </button>
                  <button onClick={() => copy(s)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 cursor-pointer" title="Copy">
                    {copiedId === s.id ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  </button>
                  <button onClick={() => download(s)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 cursor-pointer" title="Download .py">
                    <Download className="w-4 h-4" />
                  </button>
                  <button onClick={() => remove(s.id)} className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer" title="Delete">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {s.notes && <p className="text-xs text-slate-400">{s.notes}</p>}

              <pre className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-emerald-200 overflow-x-auto max-h-48">
                {s.code}
              </pre>

              <div className="flex gap-2">
                <button
                  onClick={() => onOpenInPlayground?.(s.code)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 text-emerald-400" /> Open in Playground
                </button>
                <button
                  onClick={() => onAskAI?.(s.code, 'explain')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-xs text-indigo-300 border border-indigo-500/30 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Explain
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

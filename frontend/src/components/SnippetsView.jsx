import React, { useCallback, useEffect, useRef, useState } from 'react'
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
  Loader2,
  Pencil,
} from 'lucide-react'
import { api } from '../api.js'
import { downloadTextFile } from '../utils.js'
import { ListSkeleton } from './Skeleton.jsx'
import { useToast } from './ToastContext.jsx'

export default function SnippetsView({ onOpenInPlayground, onAskAI, onRefreshDashboard }) {
  const toast = useToast()
  const [snippets, setSnippets] = useState([])
  const [query, setQuery] = useState('')
  const [favOnly, setFavOnly] = useState(false)
  const [loading, setLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [appliedQuery, setAppliedQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const [copiedId, setCopiedId] = useState(null)
  const [creating, setCreating] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [title, setTitle] = useState('')
  const [topic, setTopic] = useState('Arrays')
  const [notes, setNotes] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const mountedRef = useRef(true)
  const loadController = useRef(null)
  const appliedFilter = useRef({ query: '', favorite: false })
  const requestedFilter = useRef({ query: '', favorite: false })

  const load = useCallback(async (q = '', fav = false) => {
    requestedFilter.current = { query: q, favorite: fav }
    loadController.current?.abort()
    const controller = new AbortController()
    loadController.current = controller
    setLoading(true)
    setError('')
    try {
      const res = await api.snippets.list(q, fav, { signal: controller.signal })
      if (mountedRef.current && !controller.signal.aborted) {
        setSnippets(Array.isArray(res?.snippets) ? res.snippets : [])
        setAppliedQuery(q)
        setFavOnly(fav)
        appliedFilter.current = { query: q, favorite: fav }
        setHasLoaded(true)
      }
    } catch (err) {
      if (mountedRef.current && !controller.signal.aborted) {
        setFavOnly(appliedFilter.current.favorite)
        setError(err?.message || 'Sign in to view and manage your saved snippets.')
      }
    } finally {
      if (mountedRef.current && loadController.current === controller) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    load('', false)
    return () => {
      mountedRef.current = false
      loadController.current?.abort()
    }
  }, [load])

  const openCreateForm = () => {
    setEditingId(null)
    setTitle('')
    setTopic('Arrays')
    setNotes('')
    setCode('')
    setCreating(true)
  }

  const openEditForm = (s) => {
    setEditingId(s.id)
    setTitle(s.title || '')
    setTopic(s.topic || 'General')
    setNotes(s.notes || '')
    setCode(s.code || '')
    setCreating(true)
  }

  const handleCreate = async (e) => {
    e.preventDefault()
    if (!title.trim() || !code.trim() || saving) return
    setError('')
    setSaving(true)
    try {
      const payload = {
        title: title.trim(),
        topic: topic.trim() || 'General',
        code,
        notes: notes.trim(),
      }
      if (editingId) {
        await api.snippets.update(editingId, payload)
        toast.success('Snippet updated.')
      } else {
        await api.snippets.create(payload)
        toast.success('Snippet saved.')
      }
      setEditingId(null)
      setTitle('')
      setNotes('')
      setCode('')
      setCreating(false)
      await load(appliedQuery, favOnly)
      onRefreshDashboard?.()
    } catch (err) {
      const msg = err?.message || 'Sign in to save snippets.'
      setError(msg)
      toast.error(msg)
    } finally {
      if (mountedRef.current) setSaving(false)
    }
  }

  const toggleFav = async (id) => {
    if (busyId) return
    setBusyId(id)
    setError('')
    try {
      await api.snippets.toggleFavorite(id)
      await load(appliedQuery, favOnly)
    } catch (err) {
      const msg = err?.message || 'Could not update snippet.'
      setError(msg)
      toast.error(msg)
    } finally {
      if (mountedRef.current) setBusyId(null)
    }
  }

  const remove = async (id) => {
    if (busyId) return
    setBusyId(id)
    setError('')
    try {
      await api.snippets.remove(id)
      toast.success('Snippet deleted.')
      await load(appliedQuery, favOnly)
      onRefreshDashboard?.()
    } catch (err) {
      const msg = err?.message || 'Could not delete snippet.'
      setError(msg)
      toast.error(msg)
    } finally {
      if (mountedRef.current) setBusyId(null)
    }
  }

  const copy = async (s) => {
    try {
      await navigator.clipboard.writeText(s.code)
      setCopiedId(s.id)
      toast.success(`Copied "${s.title}".`)
      setTimeout(() => {
        if (mountedRef.current) setCopiedId(null)
      }, 1500)
    } catch {
      toast.error('Could not access clipboard.')
    }
  }

  const download = (s) => {
    const filename = `${(s.title || 'snippet').toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'snippet'}.py`
    downloadTextFile(s.code, filename, 'text/x-python;charset=utf-8')
    toast.success(`Downloaded ${filename}`)
  }

  return (
    <div className="space-y-4">
      <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            load(query, favOnly)
          }}
          className="flex flex-wrap items-center gap-2 flex-1 min-w-0"
        >
          <div className="relative flex-1 min-w-[180px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <label htmlFor="snippets-search" className="sr-only">
              Search saved Python snippets
            </label>
            <input
              id="snippets-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search saved Python snippets..."
              className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white outline-none focus:border-indigo-400"
            />
          </div>
          <button
            type="button"
            aria-pressed={favOnly}
            onClick={() => {
              const next = !favOnly
              setFavOnly(next)
              load(appliedQuery, next)
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
              favOnly
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
            }`}
          >
            <Star className="w-3.5 h-3.5" aria-hidden="true" /> Favorites only
          </button>
          <button
            type="submit"
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700 cursor-pointer"
          >
            Search snippets
          </button>
        </form>

        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" /> New Snippet
        </button>
      </div>

      {(appliedQuery || favOnly) && (
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <span>Showing {favOnly ? 'favorites' : 'all snippets'}{appliedQuery ? ` matching “${appliedQuery}”` : ''}.</span>
          <button type="button" className="text-indigo-300 underline" onClick={() => { setQuery(''); load('', false) }}>
            Clear filters
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading && (
        <p role="status" className="flex items-center gap-2 text-xs text-indigo-300">
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          {hasLoaded ? 'Updating snippets…' : 'Loading saved snippets…'}
        </p>
      )}
      {error && !loading && (
        <button type="button" onClick={() => load(requestedFilter.current.query, requestedFilter.current.favorite)} className="text-xs text-indigo-300 underline">
          Retry loading snippets
        </button>
      )}

      {creating && (
        <form onSubmit={handleCreate} className="glass-card rounded-2xl p-5 space-y-3 border-indigo-500/30">
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-bold text-white">
              {editingId ? 'Edit Python Snippet' : 'Save New Python Snippet'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setCreating(false)
                setEditingId(null)
              }}
              aria-label="Close snippet form"
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="snippet-title" className="sr-only">
                Snippet title
              </label>
              <input
                id="snippet-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Title (e.g., Binary Search Template)"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
              />
            </div>
            <div>
              <label htmlFor="snippet-topic" className="sr-only">
                Topic
              </label>
              <input
                id="snippet-topic"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Topic (e.g., Searching)"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
              />
            </div>
          </div>
          <div>
            <label htmlFor="snippet-code" className="sr-only">
              Python code
            </label>
            <textarea
              id="snippet-code"
              required
              rows={5}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="def solve(...):"
              className="w-full cm-code-block border border-slate-700 rounded-xl p-3 text-xs font-mono outline-none focus:border-indigo-400"
            />
          </div>
          <div>
            <label htmlFor="snippet-notes" className="sr-only">
              Notes
            </label>
            <input
              id="snippet-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes or complexity reminder"
              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setCreating(false)
                setEditingId(null)
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {saving ? 'Saving...' : editingId ? 'Update Snippet' : 'Save Snippet'}
            </button>
          </div>
        </form>
      )}

      {loading && !hasLoaded ? (
        <div className="glass-card rounded-2xl p-5">
          <ListSkeleton rows={3} />
        </div>
      ) : !hasLoaded && error ? null : snippets.length === 0 ? (
        <div className="glass-card rounded-2xl p-10 sm:p-12 text-center space-y-2">
          <Bookmark className="w-8 h-8 text-slate-500 mx-auto" aria-hidden="true" />
          <p className="text-sm font-medium text-white">{appliedQuery || favOnly ? 'No matching snippets' : 'No saved snippets yet'}</p>
          <p className="text-xs text-slate-400">
            {appliedQuery || favOnly ? 'Try a different search or turn off favorites.' : <>Save solutions directly from the AI Workspace, Playground, or click <strong>New Snippet</strong> above.</>}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {snippets.map((s) => (
            <div key={s.id} className="glass-card rounded-2xl p-4 space-y-3 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white truncate">{s.title}</h3>
                  <span className="text-[11px] text-indigo-300">{s.topic}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => toggleFav(s.id)}
                    className={`p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-50 ${
                      s.is_favorite ? 'text-amber-400' : 'text-slate-500'
                    }`}
                    aria-label={s.is_favorite ? `Remove ${s.title} from favorites` : `Mark ${s.title} as favorite`}
                    title="Favorite"
                  >
                    <Star className={`w-4 h-4 ${s.is_favorite ? 'fill-amber-400' : ''}`} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditForm(s)}
                    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-indigo-300 cursor-pointer"
                    aria-label={`Edit ${s.title}`}
                    title="Edit"
                  >
                    <Pencil className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => copy(s)}
                    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 cursor-pointer"
                    aria-label={`Copy ${s.title}`}
                    title="Copy"
                  >
                    {copiedId === s.id ? (
                      <Check className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Copy className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => download(s)}
                    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 cursor-pointer"
                    aria-label={`Download ${s.title} as Python file`}
                    title="Download .py"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => remove(s.id)}
                    className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer disabled:opacity-50"
                    aria-label={`Delete ${s.title}`}
                    title="Delete"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {s.notes && <p className="text-xs text-slate-400 break-words">{s.notes}</p>}

              <pre className="p-3 rounded-xl cm-code-block border text-xs font-mono overflow-x-auto max-h-48">
                <code>{s.code}</code>
              </pre>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onOpenInPlayground?.(s.code)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" /> Open in Playground
                </button>
                <button
                  type="button"
                  onClick={() => onAskAI?.(s.code, 'explain')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-xs text-indigo-300 border border-indigo-500/30 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> Explain
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Search, ArrowRight } from 'lucide-react'
import { useModalAccessibility } from '../hooks/useModalAccessibility.js'

export default function QuickJumpModal({ open, items = [], onClose, onSelect }) {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef(null)
  const dialogRef = useModalAccessibility(open, onClose, inputRef)

  useEffect(() => {
    if (open) {
      setQuery('')
      setActiveIndex(0)
    }
  }, [open])

  const filtered = useMemo(
    () =>
      items.filter(
        (item) =>
          item.label.toLowerCase().includes(query.toLowerCase()) ||
          (item.hint || '').toLowerCase().includes(query.toLowerCase())
      ),
    [items, query]
  )

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  if (!open) return null

  const onInputKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (filtered.length > 0) setActiveIndex((i) => (i + 1) % filtered.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (filtered.length > 0) setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length)
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault()
      onSelect?.(filtered[activeIndex])
      onClose?.()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 p-4 bg-black/60 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Quick jump command palette"
        className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-800">
          <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          <label htmlFor="quick-jump-input" className="sr-only">
            Jump to view or run action
          </label>
          <input
            ref={inputRef}
            id="quick-jump-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="Jump to view or run action..."
            className="flex-1 min-w-0 bg-transparent text-sm text-white outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick jump"
            className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 hover:text-white cursor-pointer"
          >
            ESC
          </button>
        </div>
        <div role="listbox" aria-label="Quick jump commands" className="p-2 max-h-72 overflow-y-auto space-y-0.5">
          {filtered.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No matching commands.</p>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon
              const isActive = idx === activeIndex
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onSelect?.(item)
                    onClose?.()
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-xs font-medium transition cursor-pointer ${
                    isActive
                      ? 'bg-indigo-500/20 text-indigo-100'
                      : 'text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {Icon && <Icon className="w-4 h-4 text-indigo-300 shrink-0" aria-hidden="true" />}
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="flex items-center gap-1.5 text-[10px] text-slate-400 shrink-0">
                    {item.hint && <span>{item.hint}</span>}
                    <ArrowRight className="w-3 h-3" aria-hidden="true" />
                  </span>
                </button>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}

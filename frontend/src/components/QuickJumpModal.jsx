import React, { useEffect, useState } from 'react'
import { Search, ArrowRight } from 'lucide-react'

export default function QuickJumpModal({ open, items, onClose, onSelect }) {
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (open) setQuery('')
  }, [open])

  if (!open) return null

  const filtered = items.filter(
    (item) =>
      item.label.toLowerCase().includes(query.toLowerCase()) ||
      (item.hint || '').toLowerCase().includes(query.toLowerCase())
  )

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-24 p-4 bg-black/60 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-800">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to view or run action..."
            className="flex-1 bg-transparent text-sm text-white outline-none"
          />
          <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
            ESC
          </kbd>
        </div>
        <div className="p-2 max-h-72 overflow-y-auto space-y-0.5">
          {filtered.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No matching commands.</p>
          ) : (
            filtered.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    onSelect(item)
                    onClose()
                  }}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-xs font-medium text-slate-200 hover:bg-slate-800 transition cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    {Icon && <Icon className="w-4 h-4 text-indigo-300" />}
                    <span>{item.label}</span>
                  </span>
                  <span className="flex items-center gap-1.5 text-[10px] text-slate-400">
                    {item.hint && <span>{item.hint}</span>}
                    <ArrowRight className="w-3 h-3" />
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

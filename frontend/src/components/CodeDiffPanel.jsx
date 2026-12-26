import React from 'react'

export default function CodeDiffPanel({ original = '', suggested = '', unifiedDiff = '', viewMode = 'unified' }) {
  if (viewMode === 'side-by-side') {
    const origLines = String(original || '').split('\n')
    const sugLines = String(suggested || '').split('\n')
    const maxLen = Math.max(origLines.length, sugLines.length)

    return (
      <div
        aria-label="Side-by-side code comparison"
        className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] font-mono"
      >
        <div className="rounded-xl cm-code-block border border-slate-800 overflow-x-auto">
          <div className="px-3 py-1.5 bg-rose-500/10 border-b border-slate-800 text-rose-300 font-sans font-semibold text-[10px] uppercase tracking-wider">
            Original Code
          </div>
          <div className="p-2">
            {Array.from({ length: maxLen }).map((_, idx) => {
              const a = origLines[idx] ?? ''
              const b = sugLines[idx] ?? ''
              const changed = a !== b
              return (
                <div key={idx} className={`flex gap-2 px-1 ${changed ? 'bg-rose-500/10 text-rose-200' : 'text-slate-300'}`}>
                  <span className="w-5 text-right shrink-0 select-none opacity-50">{idx + 1}</span>
                  <span className="whitespace-pre">{a || ' '}</span>
                </div>
              )
            })}
          </div>
        </div>
        <div className="rounded-xl cm-code-block border border-slate-800 overflow-x-auto">
          <div className="px-3 py-1.5 bg-emerald-500/10 border-b border-slate-800 text-emerald-300 font-sans font-semibold text-[10px] uppercase tracking-wider">
            Suggested Code (Unverified)
          </div>
          <div className="p-2">
            {Array.from({ length: maxLen }).map((_, idx) => {
              const a = origLines[idx] ?? ''
              const b = sugLines[idx] ?? ''
              const changed = a !== b
              return (
                <div key={idx} className={`flex gap-2 px-1 ${changed ? 'bg-emerald-500/10 text-emerald-200' : 'text-slate-300'}`}>
                  <span className="w-5 text-right shrink-0 select-none opacity-50">{idx + 1}</span>
                  <span className="whitespace-pre">{b || ' '}</span>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    )
  }

  return (
    <pre
      aria-label="Unified diff comparing original and suggested code"
      className="p-3 rounded-xl cm-code-block border text-[11px] font-mono leading-relaxed overflow-x-auto"
    >
      {String(unifiedDiff || '').split('\n').map((line, i) => {
        const cls = line.startsWith('+') && !line.startsWith('+++')
          ? 'text-emerald-300'
          : line.startsWith('-') && !line.startsWith('---')
          ? 'text-rose-300'
          : line.startsWith('@@')
          ? 'text-cyan-300'
          : 'text-slate-300'
        return (
          <div key={i} className={cls}>
            {line}
          </div>
        )
      })}
    </pre>
  )
}

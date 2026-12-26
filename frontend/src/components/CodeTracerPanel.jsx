import React, { useEffect, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Play,
  Pause,
  AlertTriangle,
  Loader2,
  ListOrdered,
  Terminal,
} from 'lucide-react'

export default function CodeTracerPanel({ trace, loading = false, error = '', sourceCode = '', isStale = false, onRunTrace }) {
  const [stepIdx, setStepIdx] = useState(0)
  const [playing, setPlaying] = useState(false)

  const steps = Array.isArray(trace?.steps) ? trace.steps : []
  const current = steps[stepIdx] || null

  useEffect(() => {
    setStepIdx(0)
    setPlaying(false)
  }, [trace])

  useEffect(() => {
    if (!playing || steps.length === 0) return undefined
    const timer = setInterval(() => {
      setStepIdx((prev) => {
        if (prev + 1 >= steps.length) {
          setPlaying(false)
          return prev
        }
        return prev + 1
      })
    }, 850)
    return () => clearInterval(timer)
  }, [playing, steps.length])

  const codeLines = String(sourceCode || '').split('\n')
  const progressPct = steps.length > 1 ? Math.round(((stepIdx + 1) / steps.length) * 100) : steps.length === 1 ? 100 : 0

  return (
    <section aria-label="Step-by-step execution tracer" className="rounded-xl bg-slate-900/80 border border-slate-700/80 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ListOrdered className="w-4 h-4 text-cyan-300 shrink-0" aria-hidden="true" />
          <h4 className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
            Visual Step-by-Step Dry Run
          </h4>
        </div>
        <button
          type="button"
          onClick={onRunTrace}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 disabled:opacity-50 text-cyan-200 border border-cyan-500/35 text-[11px] font-medium cursor-pointer"
        >
          {loading ? <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> : <Play className="w-3 h-3" aria-hidden="true" />}
          {trace ? 'Re-Trace' : 'Trace Execution'}
        </button>
      </div>

      {error && (
        <div role="alert" className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {!trace && !loading && !error && (
        <p className="text-xs text-slate-400 leading-relaxed">
          Click <strong>Trace Execution</strong> to step line-by-line through variable assignments, loop iterations, function calls, and printed output using our safe constrained AST tracer (no imports or unsafe execution).
        </p>
      )}

      {isStale && (
        <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
          Code changed since this trace — showing the previously traced snapshot. Click <strong>Re-Trace</strong> to update.
        </p>
      )}

      {trace && trace.error && (
        <div
          role="note"
          className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
          <div>
            <strong className="block">{trace.supported === false ? 'Unsupported construct in visual tracer' : `Trace status: ${trace.status}`}</strong>
            <span>{trace.error}</span>
          </div>
        </div>
      )}

      {steps.length > 0 && current && (
        <div className="space-y-3">
          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPlaying(false)
                  setStepIdx(0)
                }}
                disabled={stepIdx === 0}
                aria-label="Restart trace"
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false)
                  setStepIdx((i) => Math.max(0, i - 1))
                }}
                disabled={stepIdx === 0}
                aria-label="Previous step"
                className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 border border-slate-700 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" /> Prev
              </button>
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                aria-label={playing ? 'Pause playback' : 'Auto-play trace'}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-[11px] text-indigo-200 border border-indigo-400/40 cursor-pointer"
              >
                {playing ? <Pause className="w-3 h-3" aria-hidden="true" /> : <Play className="w-3 h-3" aria-hidden="true" />}
                {playing ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false)
                  setStepIdx((i) => Math.min(steps.length - 1, i + 1))
                }}
                disabled={stepIdx >= steps.length - 1}
                aria-label="Next step"
                className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 border border-slate-700 cursor-pointer"
              >
                Next <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            <span className="text-[11px] font-mono text-slate-300 tabular-nums">
              Step {current.step} / {steps.length} ({progressPct}%) • Line {current.line}
            </span>
          </div>

          {/* Progress slider */}
          <div className="space-y-1">
            <label htmlFor="trace-step-slider" className="sr-only">
              Jump to execution step
            </label>
            <input
              id="trace-step-slider"
              type="range"
              min={0}
              max={steps.length - 1}
              value={stepIdx}
              onChange={(e) => {
                setPlaying(false)
                setStepIdx(Number(e.target.value))
              }}
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>

          {/* Code line highlight + Variables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="rounded-lg cm-code-block border border-slate-800 p-2 font-mono text-[11px] overflow-x-auto max-h-44 overflow-y-auto">
              {codeLines.map((ln, idx) => {
                const lineNo = idx + 1
                const isActive = lineNo === current.line
                return (
                  <div
                    key={lineNo}
                    className={`flex gap-2 px-1.5 py-0.5 rounded ${
                      isActive ? 'bg-cyan-500/20 text-cyan-200 font-semibold border-l-2 border-cyan-400' : 'text-slate-400'
                    }`}
                  >
                    <span className="w-5 text-right shrink-0 select-none opacity-60">{lineNo}</span>
                    <span className="whitespace-pre">{ln || ' '}</span>
                  </div>
                )
              })}
            </div>

            <div className="space-y-2">
              <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-2.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
                  <span>Scope: {current.scope}</span>
                  <span className="text-indigo-300">{current.event}</span>
                </div>
                {current.note && <p className="text-[11px] text-slate-200">{current.note}</p>}

                <div className="pt-1 border-t border-slate-800 space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Variables</p>
                  {current.variables.length === 0 ? (
                    <p className="text-[11px] text-slate-500 italic">No variables in scope yet.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {current.variables.map((v) => {
                        const changed = current.changed?.some((c) => c.name === v.name)
                        return (
                          <span
                            key={v.name}
                            className={`px-2 py-0.5 rounded-md font-mono text-[11px] border ${
                              changed
                                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                                : 'bg-slate-900 border-slate-700 text-slate-200'
                            }`}
                          >
                            <strong>{v.name}</strong> = {v.value}
                          </span>
                        )
                      })}
                    </div>
                  )}
                </div>

                {current.changed?.length > 0 && (
                  <div className="text-[10px] text-emerald-300 font-mono">
                    Changed:{' '}
                    {current.changed
                      .map((c) => (c.kind === 'added' ? `+${c.name}=${c.new}` : c.kind === 'removed' ? `-${c.name}` : `${c.name}: ${c.old} → ${c.new}`))
                      .join(', ')}
                  </div>
                )}
              </div>

              {(current.stdout || trace.final_output) && (
                <div className="rounded-lg cm-code-block border border-slate-800 p-2 text-[11px] font-mono">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                    <Terminal className="w-3 h-3" aria-hidden="true" /> Output so far
                  </div>
                  <pre className="whitespace-pre-wrap text-emerald-300">{current.stdout || '(none yet)'}</pre>
                </div>
              )}
            </div>
          </div>

          {Array.isArray(trace.limitations) && trace.limitations.length > 0 && (
            <p className="text-[10px] text-slate-500">{trace.limitations[0]}</p>
          )}
        </div>
      )}
    </section>
  )
}

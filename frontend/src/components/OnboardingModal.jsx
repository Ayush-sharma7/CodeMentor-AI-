import React, { useEffect, useState } from 'react'
import { X, Sparkles, TerminalSquare, BookOpen, BarChart3, ArrowRight, ArrowLeft } from 'lucide-react'
import { useModalAccessibility } from '../hooks/useModalAccessibility.js'

const STEPS = [
  {
    icon: Sparkles,
    title: 'Explain, Debug & Review Python Code',
    body: 'Paste any Python snippet in the AI Workspace, pick a mode (Explain, Debug, Optimize, Review, Test Cases, or Generate), and click Run Mentor. Switching modes never runs an analysis automatically.',
    actionLabel: 'Try Sample Binary Search',
    actionKey: 'sample-ai',
  },
  {
    icon: TerminalSquare,
    title: 'Run Python in the Playground',
    body: 'Experiment freely with custom stdin or press Ctrl+Enter to execute code and check test cases. Always verify suggested fixes before relying on them.',
    actionLabel: 'Open Playground',
    actionKey: 'playground',
  },
  {
    icon: BookOpen,
    title: 'Practice Curated DSA Problems',
    body: 'Work through 11 Python DSA topics with step-by-step hints, examples, constraints, and automated grading. Sign in to save submissions and track mastery.',
    actionLabel: 'Start Two Sum',
    actionKey: 'sample-dsa',
  },
  {
    icon: BarChart3,
    title: 'Track Real Progress & Quizzes',
    body: 'Take topic quizzes, practice mock interviews, bookmark snippets, and review real progress metrics on your Dashboard and Analytics views.',
    actionLabel: 'Go to Dashboard',
    actionKey: 'dashboard',
  },
]

export default function OnboardingModal({ open, onClose, onQuickAction }) {
  const [stepIndex, setStepIndex] = useState(0)
  const dialogRef = useModalAccessibility(open, onClose)

  useEffect(() => {
    if (open) setStepIndex(0)
  }, [open])

  if (!open) return null

  const step = STEPS[stepIndex]
  const Icon = step.icon
  const isLast = stepIndex === STEPS.length - 1

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden"
      >
        <div className="p-5 border-b border-slate-800 flex items-center justify-between gap-2 bg-gradient-to-r from-indigo-500/10 to-cyan-500/5">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
              Quick Tour • Step {stepIndex + 1} of {STEPS.length}
            </p>
            <h3 id="onboarding-modal-title" className="text-base font-bold text-white mt-0.5">
              Welcome to CodeMentor AI
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close onboarding tour"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center shrink-0">
              <Icon className="w-5 h-5 text-indigo-300" aria-hidden="true" />
            </div>
            <div className="space-y-1.5 min-w-0">
              <h4 className="text-sm font-bold text-white">{step.title}</h4>
              <p className="text-xs text-slate-300 leading-relaxed">{step.body}</p>
            </div>
          </div>

          <div className="flex items-center justify-center gap-1.5" aria-hidden="true">
            {STEPS.map((s, idx) => (
              <span
                key={s.title}
                className={`h-1.5 rounded-full transition-all ${
                  idx === stepIndex ? 'w-6 bg-indigo-400' : 'w-1.5 bg-slate-700'
                }`}
              />
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800">
            <div className="flex items-center gap-2">
              {stepIndex > 0 ? (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => i - 1)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> Back
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Skip tour
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onQuickAction?.(step.actionKey)
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-indigo-300 cursor-pointer"
              >
                {step.actionLabel}
              </button>
              {isLast ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold text-white cursor-pointer"
                >
                  Done
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => i + 1)}
                  className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold text-white cursor-pointer"
                >
                  Next <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

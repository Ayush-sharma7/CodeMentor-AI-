import React, { useEffect, useState } from 'react'
import { X, Sparkles, TerminalSquare, BookOpen, BarChart3, ArrowRight, ArrowLeft, Check } from 'lucide-react'
import { useModalAccessibility } from '../hooks/useModalAccessibility.js'

const GOAL_OPTIONS = [
  'Learn Python',
  'Master DSA',
  'Prepare for coding interviews',
  'Improve debugging skills',
  'Improve problem-solving skills',
]

const DIRECTION_OPTIONS = [
  { id: 'guided-fundamentals', label: 'Guided Python Fundamentals', actionKey: 'sample-ai', desc: 'Start with explain & step-by-step tracing.' },
  { id: 'dsa-practice', label: 'Structured DSA Practice', actionKey: 'sample-dsa', desc: 'Jump straight into curated problem solving.' },
  { id: 'interview-track', label: 'Coding Interview Prep', actionKey: 'playground', desc: 'Combine timed coding with mock interviews.' },
]

const TOUR_STEPS = [
  {
    icon: Sparkles,
    title: 'Explain, Debug & Trace Python Code',
    body: 'Paste any Python snippet in the AI Workspace, pick a mode (Explain, Debug, Optimize, Review, Test Cases, or Generate), and click Run Mentor or Trace Execution for a step-by-step dry run.',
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
    title: 'Practice 55+ Curated DSA Problems',
    body: 'Work through 11 Python DSA topics with progressive hints, bookmarks, examples, constraints, and automated grading. Sign in to save submissions and spaced-repetition reviews.',
    actionLabel: 'Start Two Sum',
    actionKey: 'sample-dsa',
  },
  {
    icon: BarChart3,
    title: 'Track Real Progress & Spaced Repetition',
    body: 'Take topic quizzes, practice mock interviews, bookmark snippets, and review scheduled weak topics on your Dashboard and Analytics views.',
    actionLabel: 'Go to Dashboard',
    actionKey: 'dashboard',
  },
]

export default function OnboardingModal({ open, user = null, onClose, onSavePreferences, onQuickAction }) {
  const [stepIndex, setStepIndex] = useState(0)
  const [skillLevel, setSkillLevel] = useState(user?.skill_level || 'Beginner')
  const [selectedGoals, setSelectedGoals] = useState(
    Array.isArray(user?.learning_goals) && user.learning_goals.length > 0
      ? user.learning_goals
      : ['Learn Python', 'Master DSA']
  )
  const [direction, setDirection] = useState(user?.preferred_direction || 'guided-fundamentals')
  const [saving, setSaving] = useState(false)
  const dialogRef = useModalAccessibility(open, onClose)

  useEffect(() => {
    if (open) {
      setStepIndex(0)
      setSkillLevel(user?.skill_level || 'Beginner')
      setSelectedGoals(
        Array.isArray(user?.learning_goals) && user.learning_goals.length > 0
          ? user.learning_goals
          : ['Learn Python', 'Master DSA']
      )
      setDirection(user?.preferred_direction || 'guided-fundamentals')
    }
  }, [open, user])

  if (!open) return null

  const totalSteps = TOUR_STEPS.length + 1
  const isPersonalizeStep = stepIndex === 0
  const tourIdx = stepIndex - 1
  const step = !isPersonalizeStep ? TOUR_STEPS[tourIdx] : null
  const Icon = step?.icon || Sparkles
  const isLast = stepIndex === totalSteps - 1
  const pickedDir = DIRECTION_OPTIONS.find((d) => d.id === direction) || DIRECTION_OPTIONS[0]

  const toggleGoal = (goal) => {
    setSelectedGoals((prev) =>
      prev.includes(goal) ? prev.filter((g) => g !== goal) : [...prev, goal]
    )
  }

  const finishAndSave = async (actionKey = '') => {
    if (onSavePreferences) {
      setSaving(true)
      try {
        await onSavePreferences({
          skill_level: skillLevel,
          learning_goals: selectedGoals,
          preferred_direction: direction,
          onboarding_completed: true,
        })
      } finally {
        setSaving(false)
      }
    }
    onClose()
    if (actionKey) onQuickAction?.(actionKey)
  }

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
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl"
      >
        <div className="p-5 border-b border-slate-800 flex items-center justify-between gap-2 bg-gradient-to-r from-indigo-500/10 to-cyan-500/5">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
              Quick Tour • Step {stepIndex + 1} of {totalSteps}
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

        <div className="p-5 sm:p-6 space-y-5">
          {isPersonalizeStep ? (
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-slate-200 mb-2">1. Your current Python &amp; DSA level</p>
                <div role="group" aria-label="Choose skill level" className="grid grid-cols-3 gap-2">
                  {['Beginner', 'Intermediate', 'Advanced'].map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      aria-pressed={skillLevel === lvl}
                      onClick={() => setSkillLevel(lvl)}
                      className={`py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        skillLevel === lvl
                          ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/60'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-200 mb-2">2. What are your learning goals?</p>
                <div className="flex flex-wrap gap-1.5">
                  {GOAL_OPTIONS.map((goal) => {
                    const active = selectedGoals.includes(goal)
                    return (
                      <button
                        key={goal}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleGoal(goal)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition cursor-pointer ${
                          active
                            ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/50'
                            : 'bg-slate-950 text-slate-400 border-slate-800 hover:bg-slate-800'
                        }`}
                      >
                        {active && <Check className="w-3 h-3" aria-hidden="true" />}
                        {goal}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-200 mb-2">3. Preferred starting direction</p>
                <div className="space-y-1.5">
                  {DIRECTION_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={direction === opt.id}
                      onClick={() => setDirection(opt.id)}
                      className={`w-full text-left p-2.5 rounded-xl border text-xs transition cursor-pointer ${
                        direction === opt.id
                          ? 'bg-indigo-500/15 border-indigo-400/50 text-indigo-100'
                          : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="font-semibold">{opt.label}</div>
                      <div className="text-[11px] text-slate-400">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <p className="text-[11px] text-cyan-300 bg-cyan-500/10 border border-cyan-500/25 rounded-lg px-3 py-2">
                Recommended start: <strong>{pickedDir.label}</strong> ({skillLevel}). You can update these anytime in Profile &amp; Preferences.
              </p>
            </div>
          ) : (
            <div className="flex items-start gap-4">
              <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5 text-indigo-300" aria-hidden="true" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <h4 className="text-sm font-bold text-white">{step.title}</h4>
                <p className="text-xs text-slate-300 leading-relaxed">{step.body}</p>
              </div>
            </div>
          )}

          <div className="flex items-center justify-center gap-1.5" aria-hidden="true">
            {Array.from({ length: totalSteps }).map((_, idx) => (
              <span
                key={idx}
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
                  onClick={() => finishAndSave('')}
                  className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Skip tour
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isPersonalizeStep && (
                <button
                  type="button"
                  onClick={() => finishAndSave(step.actionKey)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-indigo-300 cursor-pointer"
                >
                  {step.actionLabel}
                </button>
              )}
              {isLast ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => finishAndSave(pickedDir.actionKey)}
                  className="px-4 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Done'}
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

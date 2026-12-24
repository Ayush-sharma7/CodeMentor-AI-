import React from 'react'
import {
  Flame,
  CheckCircle2,
  Target,
  Sparkles,
  ArrowRight,
  Clock,
  BrainCircuit,
  Code2,
} from 'lucide-react'

const statusStyles = {
  Passed: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  Failed: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  Error: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  Timeout: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
}

export default function DashboardView({ data, onNavigate, onOpenProblem }) {
  if (!data) {
    return (
      <div className="glass-card rounded-2xl p-8 text-center text-slate-400">
        Loading your learning dashboard...
      </div>
    )
  }

  const { user, stats, progress, recent_submissions, recommendation, ai_history } = data

  const kpis = [
    {
      label: 'Problems Solved',
      value: stats.total_problems_solved,
      sub: `of ${stats.total_problems_attempted} attempts`,
      icon: CheckCircle2,
      color: 'from-emerald-500/20 to-teal-500/10 text-emerald-300 border-emerald-500/25',
    },
    {
      label: 'Coding Accuracy',
      value: `${stats.coding_accuracy}%`,
      sub: `Quiz avg: ${stats.quiz_accuracy}%`,
      icon: Target,
      color: 'from-indigo-500/20 to-blue-500/10 text-indigo-300 border-indigo-500/25',
    },
    {
      label: 'Learning Streak',
      value: `${stats.current_streak} days`,
      sub: `Best: ${stats.best_streak} days`,
      icon: Flame,
      color: 'from-amber-500/20 to-orange-500/10 text-amber-300 border-amber-500/25',
    },
    {
      label: 'AI Mentor Sessions',
      value: stats.ai_sessions,
      sub: `Level: ${user.skill_level}`,
      icon: BrainCircuit,
      color: 'from-cyan-500/20 to-sky-500/10 text-cyan-300 border-cyan-500/25',
    },
  ]

  return (
    <div className="space-y-6">
      {/* Welcome & Adaptive Recommendation Hero */}
      <div className="glass-card rounded-2xl p-6 relative overflow-hidden">
        <div className="absolute -right-12 -top-12 h-48 w-48 rounded-full bg-indigo-500/15 blur-3xl pointer-events-none" />
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-medium text-indigo-300 bg-indigo-500/10 border border-indigo-500/25 rounded-full px-3 py-1 mb-3">
              <Sparkles className="w-3.5 h-3.5" />
              Adaptive Learning Recommendation
            </div>
            <h2 className="text-2xl font-bold text-white tracking-tight">
              Welcome back, {user.full_name}
            </h2>
            <p className="text-slate-300 text-sm mt-1.5 max-w-2xl">
              {recommendation?.recommended_reason}
            </p>
            <div className="flex flex-wrap items-center gap-2 mt-3 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 border border-slate-700">
                Next Topic: <strong className="text-indigo-300">{recommendation?.recommended_topic}</strong>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 border border-slate-700">
                Adaptive Quiz: <strong className="text-cyan-300">{recommendation?.adaptive_quiz_difficulty}</strong>
              </span>
              {user.goal && (
                <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-200 border border-emerald-500/25">
                  Goal: <strong>{user.goal}</strong>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-3 shrink-0">
            {recommendation?.recommended_problem && (
              <button
                onClick={() => onOpenProblem(recommendation.recommended_problem.id)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-medium transition shadow-lg shadow-indigo-500/25 cursor-pointer"
              >
                <Code2 className="w-4 h-4" />
                Practice {recommendation.recommended_problem.title}
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={() => onNavigate('assistant')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-medium border border-slate-700 transition cursor-pointer"
            >
              Open AI Assistant
            </button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon
          return (
            <div key={k.label} className="glass-card rounded-2xl p-5 flex items-start justify-between">
              <div>
                <p className="text-xs font-medium text-slate-400 uppercase tracking-wider">{k.label}</p>
                <p className="text-2xl font-bold text-white mt-2">{k.value}</p>
                <p className="text-xs text-slate-400 mt-1">{k.sub}</p>
              </div>
              <div className={`p-2.5 rounded-xl bg-gradient-to-br border ${k.color}`}>
                <Icon className="w-5 h-5" />
              </div>
            </div>
          )
        })}
      </div>

      {/* Bottom Grid: Recent Attempts + Topic Mastery */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Recently Attempted Problems */}
        <div className="xl:col-span-2 glass-card rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-white">Recently Attempted Problems</h3>
            <button
              onClick={() => onNavigate('dsa')}
              className="text-xs text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1 cursor-pointer"
            >
              Explore DSA <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-800/80">
            {recent_submissions.length === 0 ? (
              <p className="text-sm text-slate-400 py-6 text-center">No submissions yet — try a problem in the Playground!</p>
            ) : (
              recent_submissions.map((sub) => (
                <div
                  key={sub.id}
                  onClick={() => sub.problem_id && onOpenProblem(sub.problem_id)}
                  className="py-3 flex items-center justify-between gap-3 hover:bg-slate-800/40 px-2 rounded-lg transition cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100 truncate">
                      {sub.problem_title || 'Custom Code Run'}
                    </p>
                    <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
                      <span>{sub.topic || 'General'}</span>
                      <span>•</span>
                      <span>{sub.passed_tests}/{sub.total_tests} tests</span>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {sub.runtime_ms}ms
                      </span>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 text-xs font-medium rounded-full border shrink-0 ${
                      statusStyles[sub.status] || statusStyles.Error
                    }`}
                  >
                    {sub.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Topic Progress Snapshot */}
        <div className="glass-card rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-white">Topic Mastery Snapshot</h3>
            <button
              onClick={() => onNavigate('analytics')}
              className="text-xs text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1 cursor-pointer"
            >
              Full Analytics <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-2.5 flex-1 max-h-64 overflow-y-auto pr-1">
            {progress.map((p) => (
              <div key={p.topic}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-200 font-medium">{p.topic}</span>
                  <span className="text-slate-400">{Math.round(p.mastery_score)}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      p.mastery_score >= 70
                        ? 'bg-emerald-400'
                        : p.mastery_score >= 45
                        ? 'bg-indigo-400'
                        : 'bg-amber-400'
                    }`}
                    style={{ width: `${Math.max(4, p.mastery_score)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {ai_history?.length > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-800">
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                Latest AI Sessions
              </p>
              <div className="space-y-1.5">
                {ai_history.slice(0, 3).map((item) => (
                  <div key={item.id} className="text-xs text-slate-300 flex items-center justify-between">
                    <span className="capitalize px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-medium">
                      {item.mode}
                    </span>
                    <span className="truncate ml-2 text-slate-400 flex-1">{item.preview || 'Prompt'}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

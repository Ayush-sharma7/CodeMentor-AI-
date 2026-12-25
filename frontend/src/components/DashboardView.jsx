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
  Download,
  HelpCircle,
} from 'lucide-react'
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts'
import { api } from '../api.js'
import { DashboardSkeleton } from './Skeleton.jsx'

const statusStyles = {
  Passed: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  Failed: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  Error: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  Timeout: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
}

export default function DashboardView({ data, onNavigate, onOpenProblem, onOpenAuth }) {
  if (!data) {
    return <DashboardSkeleton />
  }

  const {
    is_authenticated = true,
    user,
    stats,
    progress,
    recently_studied_topics = [],
    activity_chart = [],
    recent_submissions,
    recommendation,
    ai_history,
  } = data

  const kpis = [
    {
      label: 'Problems Solved',
      value: stats.total_problems_solved,
      sub: `of ${stats.total_problems_attempted} attempts (${stats.coding_accuracy}%)`,
      icon: CheckCircle2,
      color: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25',
    },
    {
      label: 'Quizzes Completed',
      value: stats.quizzes_completed ?? 0,
      sub: `Avg score: ${stats.quiz_accuracy}%`,
      icon: HelpCircle,
      color: 'text-indigo-300 bg-indigo-500/10 border-indigo-500/25',
    },
    {
      label: 'Learning Streak',
      value: `${stats.current_streak} days`,
      sub: `Best: ${stats.best_streak} days`,
      icon: Flame,
      color: 'text-amber-300 bg-amber-500/10 border-amber-500/25',
    },
    {
      label: 'Overall Mastery',
      value: `${stats.overall_progress ?? 0}%`,
      sub: `${stats.ai_sessions} AI • ${stats.snippets_count ?? 0} snippets`,
      icon: BrainCircuit,
      color: 'text-cyan-300 bg-cyan-500/10 border-cyan-500/25',
    },
  ]

  return (
    <div className="space-y-6">
      {!is_authenticated && (
        <div className="glass-card rounded-2xl p-4 border border-amber-500/30 bg-amber-500/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-amber-100">
            <strong className="text-amber-300">Guest Preview Mode:</strong> You can explore DSA problems, run custom Python code, and try the AI Workspace. Sign in to save submissions, quizzes, interviews, snippets, and track your real mastery.
          </div>
          <div className="flex gap-2 shrink-0">
            <button
              onClick={() => onOpenAuth?.('signin')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium border border-slate-700 cursor-pointer"
            >
              Sign In
            </button>
            <button
              onClick={() => onOpenAuth?.('signup')}
              className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold cursor-pointer"
            >
              Create Account
            </button>
          </div>
        </div>
      )}

      {/* Welcome & Export Header */}
      <div className="glass-card rounded-2xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-medium text-indigo-300 bg-indigo-500/10 border border-indigo-500/25 rounded-full px-3 py-1 mb-2.5">
              <Sparkles className="w-3.5 h-3.5" />
              Adaptive Python Recommendation
            </div>
            <h2 className="text-2xl font-bold text-white tracking-tight">
              Welcome back, {user.full_name}
            </h2>
            <p className="text-slate-300 text-sm mt-1 max-w-2xl">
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

          <div className="flex flex-wrap gap-2 shrink-0">
            {recommendation?.recommended_problem && (
              <button
                onClick={() => onOpenProblem(recommendation.recommended_problem.id)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold cursor-pointer"
              >
                <Code2 className="w-4 h-4" />
                Practice {recommendation.recommended_problem.title}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={() => api.downloadReport('markdown')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium border border-slate-700 cursor-pointer"
              title="Download progress report (.md)"
            >
              <Download className="w-3.5 h-3.5" /> Report (.md)
            </button>
            <button
              onClick={() => api.downloadReport('json')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium border border-slate-700 cursor-pointer"
              title="Download progress report (.json)"
            >
              <Download className="w-3.5 h-3.5" /> JSON
            </button>
          </div>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon
          return (
            <div key={k.label} className="glass-card rounded-2xl p-5 flex items-start justify-between">
              <div>
                <p className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">{k.label}</p>
                <p className="text-2xl font-bold text-white mt-2">{k.value}</p>
                <p className="text-xs text-slate-400 mt-1">{k.sub}</p>
              </div>
              <div className={`p-2.5 rounded-xl border ${k.color}`}>
                <Icon className="w-5 h-5" />
              </div>
            </div>
          )
        })}
      </div>

      {/* Activity Chart + Recently Studied */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 glass-card rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-white">7-Day Learning Activity (Real Stored Events)</h3>
            <span className="text-[11px] text-slate-400">Submissions • Quizzes • AI</span>
          </div>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={activity_chart} margin={{ top: 5, right: 10, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                <XAxis dataKey="day" tick={{ fill: '#a1a1aa', fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fill: '#a1a1aa', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#18181b', border: '1px solid #3f3f46', borderRadius: 10, fontSize: 12 }}
                />
                <Bar dataKey="submissions" name="Submissions" stackId="a" fill="#10b981" radius={[0, 0, 0, 0]} />
                <Bar dataKey="quizzes" name="Quizzes" stackId="a" fill="#6366f1" />
                <Bar dataKey="ai_sessions" name="AI Sessions" stackId="a" fill="#22d3ee" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Recently Studied Topics</h3>
            <button
              onClick={() => onNavigate('roadmap')}
              className="text-xs text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1 cursor-pointer"
            >
              Roadmap <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {recently_studied_topics.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">
              Solve a problem or take a quiz to populate your recently studied topics!
            </p>
          ) : (
            <div className="space-y-3">
              {recently_studied_topics.map((t) => (
                <div key={t.topic} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-100">{t.topic}</span>
                    <span className="text-slate-400">{Math.round(t.mastery_score)}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        t.mastery_score >= 70 ? 'bg-emerald-400' : t.mastery_score >= 45 ? 'bg-indigo-400' : 'bg-amber-400'
                      }`}
                      style={{ width: `${Math.max(4, t.mastery_score)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Grid: Recent Attempts + All Topics Mastery */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 glass-card rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-white">Recent Coding Sessions</h3>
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

        <div className="glass-card rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-white">All Topics Mastery</h3>
            <button
              onClick={() => onNavigate('analytics')}
              className="text-xs text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1 cursor-pointer"
            >
              Analytics <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-2.5 flex-1 max-h-60 overflow-y-auto pr-1">
            {progress.map((p) => (
              <div key={p.topic}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-200 font-medium">{p.topic}</span>
                  <span className="text-slate-400">{Math.round(p.mastery_score)}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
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
            <div className="mt-4 pt-3 border-t border-slate-800">
              <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2">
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

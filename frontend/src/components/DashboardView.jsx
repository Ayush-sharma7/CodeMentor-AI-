import React, { memo, useMemo, useState } from 'react'
import {
  Flame,
  CheckCircle2,
  Sparkles,
  ArrowRight,
  Clock,
  BrainCircuit,
  Code2,
  Download,
  HelpCircle,
  AlertTriangle,
  RotateCcw,
  TerminalSquare,
  Loader2,
} from 'lucide-react'
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts'
import { api } from '../api.js'
import { getChartTheme } from '../utils.js'
import { DashboardSkeleton } from './Skeleton.jsx'
import { useToast } from './ToastContext.jsx'

const statusStyles = {
  Passed: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  Failed: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  Error: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  Timeout: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
}

function DashboardView({
  data,
  loading = false,
  error = '',
  theme = 'dark',
  onRetry,
  onRefreshSilent,
  onNavigate,
  onOpenProblem,
  onOpenAuth,
}) {
  const toast = useToast()
  const [exportingFormat, setExportingFormat] = useState('')
  const [markingTopic, setMarkingTopic] = useState('')

  const chartColors = useMemo(() => getChartTheme(theme), [theme])

  const activityData = useMemo(
    () => (Array.isArray(data?.activity_chart) ? data.activity_chart : []),
    [data?.activity_chart]
  )
  const hasActivity = useMemo(
    () =>
      activityData.some(
        (item) => (item?.submissions || 0) > 0 || (item?.quizzes || 0) > 0 || (item?.ai_sessions || 0) > 0
      ),
    [activityData]
  )

  if (!data && loading) {
    return <DashboardSkeleton />
  }

  if (!data) {
    return (
      <div
        role="alert"
        className="glass-card rounded-2xl p-8 sm:p-10 text-center max-w-lg mx-auto my-8 space-y-4"
      >
        <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center mx-auto">
          <AlertTriangle className="w-6 h-6 text-rose-300" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <h3 className="text-base font-bold text-white">Unable to load dashboard</h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            {error || 'The dashboard service did not respond. Please verify your connection and try again.'}
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => onRetry?.()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold text-white cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Retry
          </button>
          <button
            type="button"
            onClick={() => onNavigate?.('playground')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700 cursor-pointer"
          >
            <TerminalSquare className="w-3.5 h-3.5" aria-hidden="true" />
            Open Playground
          </button>
        </div>
      </div>
    )
  }

  const {
    is_authenticated = false,
    user = {},
    stats = {},
    progress = [],
    recently_studied_topics = [],
    recent_submissions = [],
    recommendation = {},
    ai_history = [],
    due_revisions = [],
  } = data

  const safeDueRevisions = Array.isArray(due_revisions) ? due_revisions : []

  const handleMarkUnderstood = async (topic) => {
    if (markingTopic) return
    setMarkingTopic(topic)
    try {
      await api.reviewRevision({ topic, quality: 5, concept: topic })
      toast.success(`Scheduled next spaced-repetition review for ${topic}.`)
      if (onRefreshSilent) onRefreshSilent()
      else onRetry?.()
    } catch (err) {
      toast.error(err?.message || 'Could not update revision schedule.')
    } finally {
      setMarkingTopic('')
    }
  }

  const safeProgress = Array.isArray(progress) ? progress : []
  const safeRecentTopics = Array.isArray(recently_studied_topics) ? recently_studied_topics : []
  const safeSubmissions = Array.isArray(recent_submissions) ? recent_submissions : []
  const safeAiHistory = Array.isArray(ai_history) ? ai_history : []

  const handleExport = async (format) => {
    if (exportingFormat) return
    setExportingFormat(format)
    try {
      await api.downloadReport(format)
      toast.success(`Exported progress report (${format === 'json' ? '.json' : '.md'}).`)
    } catch (err) {
      toast.error(err?.message || 'Sign in to export your progress report.')
    } finally {
      setExportingFormat('')
    }
  }

  const kpis = [
    {
      label: 'Problems Solved',
      value: stats.total_problems_solved ?? 0,
      sub: `of ${stats.total_problems_attempted ?? 0} attempts (${stats.coding_accuracy ?? 0}%)`,
      hint: 'Count of DSA problems passed across all topics',
      icon: CheckCircle2,
      color: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25',
    },
    {
      label: 'Quizzes Completed',
      value: stats.quizzes_completed ?? 0,
      sub: `Avg score: ${stats.quiz_accuracy ?? 0}%`,
      hint: 'Total graded quizzes and average accuracy across all attempts',
      icon: HelpCircle,
      color: 'text-indigo-300 bg-indigo-500/10 border-indigo-500/25',
    },
    {
      label: 'Learning Streak',
      value: `${stats.current_streak ?? 0} days`,
      sub: `Best: ${stats.best_streak ?? 0} days`,
      hint: 'Consecutive active days with saved submissions or quizzes',
      icon: Flame,
      color: 'text-amber-300 bg-amber-500/10 border-amber-500/25',
    },
    {
      label: 'Overall Mastery',
      value: `${stats.overall_progress ?? 0}%`,
      sub: `${stats.ai_sessions ?? 0} AI • ${stats.snippets_count ?? 0} snippets`,
      hint: 'Average mastery percentage across all 11 DSA topics',
      icon: BrainCircuit,
      color: 'text-cyan-300 bg-cyan-500/10 border-cyan-500/25',
    },
  ]

  return (
    <div className="space-y-5 sm:space-y-6">
      {error && (
        <div
          role="alert"
          className="glass-card rounded-2xl p-3.5 border border-amber-500/35 bg-amber-500/5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200"
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
            <span>Showing last loaded dashboard data. Refresh failed: {error}</span>
          </span>
          <button
            type="button"
            onClick={() => onRetry?.()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}

      {!is_authenticated && (
        <div className="glass-card rounded-2xl p-4 border border-amber-500/30 bg-amber-500/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-amber-100 leading-relaxed">
            <strong className="text-amber-300">Guest Preview Mode:</strong> You can explore DSA problems, run custom Python code, and try the AI Workspace. Sign in to save submissions, quizzes, interviews, snippets, and track your real mastery.
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenAuth?.('signin')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium border border-slate-700 cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth?.('signup')}
              className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold cursor-pointer"
            >
              Create Account
            </button>
          </div>
        </div>
      )}

      {/* Welcome & Export Header */}
      <section aria-label="Learner overview" className="glass-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-indigo-300 bg-indigo-500/10 border border-indigo-500/25 rounded-full px-3 py-1 mb-2.5">
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Adaptive Python Recommendation
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight break-words">
              Welcome back, {user.full_name || 'Coder'}
            </h2>
            <p className="text-slate-300 text-sm mt-1 max-w-2xl leading-relaxed">
              {recommendation?.recommended_reason || 'Start solving Python DSA problems or taking quizzes to unlock tailored recommendations.'}
            </p>
            <div className="flex flex-wrap items-center gap-2 mt-3 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 border border-slate-700">
                Next Topic: <strong className="text-indigo-300">{recommendation?.recommended_topic || 'Arrays'}</strong>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 border border-slate-700">
                Adaptive Quiz: <strong className="text-cyan-300">{recommendation?.adaptive_quiz_difficulty || 'Beginner'}</strong>
              </span>
              {user.goal && (
                <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-200 border border-emerald-500/25">
                  Goal: <strong>{user.goal}</strong>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            {recommendation?.recommended_problem ? (
              <button
                type="button"
                onClick={() => onOpenProblem?.(recommendation.recommended_problem.id)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold cursor-pointer"
              >
                <Code2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Practice {recommendation.recommended_problem.title}</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate?.('assistant')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold cursor-pointer"
              >
                <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                Open AI Workspace
              </button>
            )}
            <button
              type="button"
              disabled={!!exportingFormat}
              onClick={() => handleExport('markdown')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-100 text-xs font-medium border border-slate-700 cursor-pointer"
              title="Download progress report (.md)"
              aria-label="Download progress report as Markdown"
            >
              {exportingFormat === 'markdown' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              Report (.md)
            </button>
            <button
              type="button"
              disabled={!!exportingFormat}
              onClick={() => handleExport('json')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-100 text-xs font-medium border border-slate-700 cursor-pointer"
              title="Download progress report (.json)"
              aria-label="Download progress report as JSON"
            >
              {exportingFormat === 'json' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              JSON
            </button>
          </div>
        </div>
      </section>

      {/* First-Time Quick-Start Strip (shown when user has zero solved problems & zero quizzes) */}
      {(stats.total_problems_solved ?? 0) === 0 && (stats.quizzes_completed ?? 0) === 0 && (
        <section aria-label="Quick start guide" className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[
            {
              step: 'Step 1',
              title: 'Ask the AI Mentor',
              desc: 'Paste Python code to explain, debug, optimize, or generate test cases.',
              icon: Sparkles,
              actionLabel: 'Open AI Workspace',
              onClick: () => onNavigate?.('assistant'),
            },
            {
              step: 'Step 2',
              title: 'Solve Your First Problem',
              desc: 'Walk through Two Sum with progressive hints, constraints, and Big-O.',
              icon: Code2,
              actionLabel: 'Start Two Sum',
              onClick: () => onOpenProblem?.('two-sum'),
            },
            {
              step: 'Step 3',
              title: 'Take a Diagnostic Quiz',
              desc: 'Answer a quick Python quiz to measure baseline topic mastery.',
              icon: HelpCircle,
              actionLabel: 'Launch Quiz',
              onClick: () => onNavigate?.('quiz'),
            },
          ].map((item) => {
            const Icon = item.icon
            return (
              <div key={item.step} className="glass-card rounded-2xl p-4 flex flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-indigo-300 uppercase tracking-wider">
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    {item.step}
                  </div>
                  <h3 className="text-sm font-bold text-white">{item.title}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{item.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={item.onClick}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-300 hover:text-indigo-200 cursor-pointer w-fit"
                >
                  {item.actionLabel} <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )
          })}
        </section>
      )}

      {/* KPIs */}
      <section aria-label="Key performance metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon
          return (
            <div key={k.label} title={k.hint} className="glass-card rounded-2xl p-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">{k.label}</p>
                <p className="text-2xl font-bold text-white mt-2 tabular-nums">{k.value}</p>
                <p className="text-xs text-slate-400 mt-1">{k.sub}</p>
              </div>
              <div className={`p-2.5 rounded-xl border shrink-0 ${k.color}`}>
                <Icon className="w-5 h-5" aria-hidden="true" />
              </div>
            </div>
          )
        })}
      </section>

      {/* Spaced Repetition Revision Reminders */}
      {is_authenticated && safeDueRevisions.length > 0 && (
        <section aria-label="Due for revision" className="glass-card rounded-2xl p-4 sm:p-5 border border-amber-500/30 bg-amber-500/5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white">Due for Revision (Spaced Repetition)</h3>
              <p className="text-[11px] text-slate-400">
                Topics scheduled for review based on your recent mistakes and SM-2 intervals.
              </p>
            </div>
            <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-semibold">
              {safeDueRevisions.length} due
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {safeDueRevisions.map((rev) => (
              <div key={rev.topic} className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 flex flex-col justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-white truncate">{rev.topic}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {rev.mistake_count || 0} mistake(s) • Interval {rev.interval_days || 1}d
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => onNavigate?.('dsa')}
                    className="px-2.5 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 text-[11px] font-medium cursor-pointer"
                  >
                    Practice
                  </button>
                  <button
                    type="button"
                    disabled={markingTopic === rev.topic}
                    onClick={() => handleMarkUnderstood(rev.topic)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 text-emerald-300 border border-emerald-500/30 text-[11px] font-medium cursor-pointer"
                  >
                    {markingTopic === rev.topic ? 'Saving...' : 'Mark Understood'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Activity Chart + Recently Studied */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <section className="xl:col-span-2 glass-card rounded-2xl p-5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-white">7-Day Learning Activity</h3>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-emerald-500" aria-hidden="true" /> Submissions
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-indigo-500" aria-hidden="true" /> Quizzes
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-cyan-400" aria-hidden="true" /> AI Sessions
              </span>
            </div>
          </div>
          {!hasActivity ? (
            <div className="h-52 rounded-xl bg-slate-900/50 border border-slate-800 flex flex-col items-center justify-center text-center px-4 gap-2">
              <p className="text-xs font-medium text-slate-300">No learning activity recorded in the last 7 days</p>
              <p className="text-[11px] text-slate-400 max-w-sm">
                Run code tests, finish a quiz, or use the AI Workspace while signed in to see real activity bars here.
              </p>
              <button
                type="button"
                onClick={() => onNavigate?.('dsa')}
                className="mt-1 px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 text-xs font-medium cursor-pointer"
              >
                Explore DSA Problems
              </button>
            </div>
          ) : (
            <div className="h-52 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={activityData} margin={{ top: 5, right: 10, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} />
                  <XAxis dataKey="day" tick={{ fill: chartColors.axis, fontSize: 11 }} stroke={chartColors.grid} />
                  <YAxis allowDecimals={false} tick={{ fill: chartColors.axis, fontSize: 11 }} stroke={chartColors.grid} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: chartColors.tooltipBg,
                      border: `1px solid ${chartColors.tooltipBorder}`,
                      borderRadius: 10,
                      fontSize: 12,
                      color: chartColors.tooltipText,
                    }}
                    itemStyle={{ color: chartColors.tooltipText }}
                    labelStyle={{ color: chartColors.tooltipText, fontWeight: 600 }}
                  />
                  <Bar dataKey="submissions" name="Submissions" stackId="a" fill="#10b981" />
                  <Bar dataKey="quizzes" name="Quizzes" stackId="a" fill="#6366f1" />
                  <Bar dataKey="ai_sessions" name="AI Sessions" stackId="a" fill="#22d3ee" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="glass-card rounded-2xl p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">Recently Studied Topics</h3>
            <button
              type="button"
              onClick={() => onNavigate?.('roadmap')}
              className="text-xs text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              Roadmap <ArrowRight className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
          {safeRecentTopics.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <p className="text-xs text-slate-400">
                Solve a problem or take a quiz to populate your recently studied topics.
              </p>
              <button
                type="button"
                onClick={() => onNavigate?.('quiz')}
                className="text-xs text-indigo-300 hover:text-indigo-200 font-medium cursor-pointer"
              >
                Take a quick quiz →
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {safeRecentTopics.map((t) => {
                const score = Math.max(0, Math.min(100, Math.round(t.mastery_score || 0)))
                return (
                  <div key={t.topic} className="space-y-1">
                    <div className="flex justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-100 truncate">{t.topic}</span>
                      <span className="text-slate-400 tabular-nums shrink-0">{score}%</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`${t.topic} mastery`}
                      aria-valuenow={score}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-1.5 rounded-full bg-slate-800 overflow-hidden"
                    >
                      <div
                        className={`h-full rounded-full ${
                          score >= 70 ? 'bg-emerald-400' : score >= 45 ? 'bg-indigo-400' : 'bg-amber-400'
                        }`}
                        style={{ width: `${Math.max(4, score)}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* Bottom Grid: Recent Attempts + All Topics Mastery */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 glass-card rounded-2xl p-5 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="text-sm font-semibold text-white">Recent Coding Sessions</h3>
            <button
              type="button"
              onClick={() => onNavigate?.('dsa')}
              className="text-xs text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              Explore DSA <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="divide-y divide-slate-800/80">
            {safeSubmissions.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <p className="text-sm text-slate-300 font-medium">No submissions yet</p>
                <p className="text-xs text-slate-400">
                  Open the Playground to run Python code and grade DSA test cases.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate?.('playground')}
                  className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-xs font-medium cursor-pointer"
                >
                  <TerminalSquare className="w-3.5 h-3.5" aria-hidden="true" />
                  Launch Playground
                </button>
              </div>
            ) : (
              safeSubmissions.map((sub) => {
                const interactive = !!sub.problem_id
                const content = (
                  <>
                    <div className="min-w-0 text-left">
                      <p className="text-sm font-medium text-slate-100 truncate">
                        {sub.problem_title || 'Custom Code Run'}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400 mt-0.5">
                        <span>{sub.topic || 'General'}</span>
                        <span aria-hidden="true">•</span>
                        <span>
                          {sub.passed_tests ?? 0}/{sub.total_tests ?? 0} tests
                        </span>
                        <span aria-hidden="true">•</span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="w-3 h-3" aria-hidden="true" /> {sub.runtime_ms ?? 0}ms
                        </span>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 text-xs font-medium rounded-full border shrink-0 ${
                        statusStyles[sub.status] || statusStyles.Error
                      }`}
                    >
                      {sub.status || 'Unknown'}
                    </span>
                  </>
                )
                return interactive ? (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => onOpenProblem?.(sub.problem_id)}
                    className="w-full py-3 flex items-center justify-between gap-3 hover:bg-slate-800/40 px-2 rounded-lg transition cursor-pointer"
                  >
                    {content}
                  </button>
                ) : (
                  <div key={sub.id} className="py-3 flex items-center justify-between gap-3 px-2">
                    {content}
                  </div>
                )
              })
            )}
          </div>
        </section>

        <section className="glass-card rounded-2xl p-5 flex flex-col min-w-0">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="text-sm font-semibold text-white">All Topics Mastery</h3>
            <button
              type="button"
              onClick={() => onNavigate?.('analytics')}
              className="text-xs text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              Analytics <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          {safeProgress.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              No topic mastery data yet. Complete a problem or quiz to begin tracking.
            </p>
          ) : (
            <div className="space-y-2.5 flex-1 max-h-60 overflow-y-auto pr-1">
              {safeProgress.map((p) => {
                const score = Math.max(0, Math.min(100, Math.round(p.mastery_score || 0)))
                return (
                  <div key={p.topic}>
                    <div className="flex justify-between gap-2 text-xs mb-1">
                      <span className="text-slate-200 font-medium truncate">{p.topic}</span>
                      <span className="text-slate-400 tabular-nums shrink-0">{score}%</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`${p.topic} mastery`}
                      aria-valuenow={score}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-1.5 rounded-full bg-slate-800 overflow-hidden"
                    >
                      <div
                        className={`h-full rounded-full ${
                          score >= 70 ? 'bg-emerald-400' : score >= 45 ? 'bg-indigo-400' : 'bg-amber-400'
                        }`}
                        style={{ width: `${Math.max(4, score)}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {safeAiHistory.length > 0 && (
            <div className="mt-4 pt-3 border-t border-slate-800">
              <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2">
                Latest AI Sessions
              </p>
              <div className="space-y-1.5">
                {safeAiHistory.slice(0, 3).map((item) => (
                  <div key={item.id} className="text-xs text-slate-300 flex items-center justify-between gap-2">
                    <span className="capitalize px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-medium shrink-0">
                      {item.mode}
                    </span>
                    <span className="truncate text-slate-400 flex-1">{item.preview || 'Prompt'}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

export default memo(DashboardView)

import React, { memo, useMemo } from 'react'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  Radar,
  AreaChart,
  Area,
} from 'recharts'
import { TrendingUp, AlertCircle, Award, Sparkles, RotateCcw } from 'lucide-react'
import { getChartTheme } from '../utils.js'
import { DashboardSkeleton } from './Skeleton.jsx'

function AnalyticsView({ data, loading = false, error = '', theme = 'dark', onRetry, onOpenProblem }) {
  const chartColors = useMemo(() => getChartTheme(theme), [theme])

  const progress = useMemo(
    () => (Array.isArray(data?.progress) ? data.progress : []),
    [data?.progress]
  )
  const quizResults = useMemo(
    () => (Array.isArray(data?.quiz_results) ? data.quiz_results : []),
    [data?.quiz_results]
  )

  const barData = useMemo(
    () =>
      progress.map((p) => ({
        topic: p.topic.length > 12 ? p.topic.slice(0, 11) + '…' : p.topic,
        fullTopic: p.topic,
        Mastery: Math.round(p.mastery_score || 0),
        Quiz: Math.round(p.quiz_accuracy || 0),
      })),
    [progress]
  )

  const radarData = useMemo(
    () =>
      progress.map((p) => ({
        topic: String(p.topic || '').split(' ')[0],
        fullTopic: p.topic,
        score: Math.round(p.mastery_score || 0),
      })),
    [progress]
  )

  const trendData = useMemo(
    () =>
      [...quizResults].reverse().map((q, idx) => ({
        attempt: `#${idx + 1}`,
        Accuracy: Math.round(q.accuracy || 0),
        label: `${q.topic || 'Quiz'} (${q.difficulty || 'Mixed'})`,
      })),
    [quizResults]
  )

  if (!data && loading) {
    return <DashboardSkeleton />
  }

  if (!data) {
    return (
      <div role="alert" className="glass-card rounded-2xl p-8 text-center max-w-lg mx-auto my-8 space-y-3">
        <AlertCircle className="w-8 h-8 text-rose-300 mx-auto" aria-hidden="true" />
        <h3 className="text-base font-bold text-white">Analytics unavailable</h3>
        <p className="text-xs text-slate-400">{error || 'Could not load analytics data from the backend.'}</p>
        <button
          type="button"
          onClick={() => onRetry?.()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold text-white cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          Retry
        </button>
      </div>
    )
  }

  const { is_authenticated = false, recommendation = {}, difficulty_stats = [] } = data
  const strengths = Array.isArray(recommendation?.strengths) ? recommendation.strengths : []
  const weaknesses = Array.isArray(recommendation?.weaknesses) ? recommendation.weaknesses : []
  const diffStats = Array.isArray(difficulty_stats) ? difficulty_stats : []

  const tooltipStyle = {
    backgroundColor: chartColors.tooltipBg,
    border: `1px solid ${chartColors.tooltipBorder}`,
    borderRadius: 10,
    fontSize: 12,
    color: chartColors.tooltipText,
  }

  return (
    <div className="space-y-5">
      {!is_authenticated && (
        <div className="glass-card rounded-2xl p-4 border border-amber-500/30 bg-amber-500/5 text-xs text-amber-100">
          <strong className="text-amber-300">Guest Preview:</strong> Sign in to populate your real DSA mastery, quiz accuracy trend, and personalized strengths/weaknesses.
        </div>
      )}

      {/* Strengths & Weaknesses */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="glass-card rounded-2xl p-5">
          <div className="flex items-center gap-2 text-emerald-300 text-xs font-semibold uppercase tracking-wider mb-3">
            <Award className="w-4 h-4" aria-hidden="true" /> Top Strengths
          </div>
          {strengths.length === 0 ? (
            <p className="text-xs text-slate-400">Complete problems or quizzes to discover your strengths.</p>
          ) : (
            <div className="space-y-2.5">
              {strengths.map((s) => (
                <div key={s.topic} className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-slate-100 truncate">{s.topic}</span>
                  <span className="text-emerald-300 font-semibold tabular-nums shrink-0">
                    {Math.round(s.mastery || 0)}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-card rounded-2xl p-5">
          <div className="flex items-center gap-2 text-amber-300 text-xs font-semibold uppercase tracking-wider mb-3">
            <AlertCircle className="w-4 h-4" aria-hidden="true" /> Focus Areas (Weaknesses)
          </div>
          {weaknesses.length === 0 ? (
            <p className="text-xs text-slate-400">No weak areas flagged yet.</p>
          ) : (
            <div className="space-y-2.5">
              {weaknesses.map((w) => (
                <div key={w.topic} className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-slate-100 truncate">{w.topic}</span>
                  <span className="text-amber-300 font-semibold tabular-nums shrink-0">
                    {Math.round(w.mastery || 0)}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-card rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-indigo-300 text-xs font-semibold uppercase tracking-wider mb-2">
              <Sparkles className="w-4 h-4" aria-hidden="true" /> ML Recommendation Engine
            </div>
            <p className="text-sm font-semibold text-white">{recommendation?.recommended_topic || 'Arrays'}</p>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              {recommendation?.recommended_reason || 'Start with Arrays to build your foundation.'}
            </p>
          </div>
          {recommendation?.recommended_problem && (
            <button
              type="button"
              onClick={() => onOpenProblem?.(recommendation.recommended_problem.id)}
              className="w-full py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold text-white cursor-pointer"
            >
              Start {recommendation.recommended_problem.title}
            </button>
          )}
        </div>
      </div>

      {/* Difficulty-wise DSA Performance + Metric Transparency */}
      {is_authenticated && diffStats.length > 0 && (
        <div className="glass-card rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">Difficulty-Wise DSA Performance</h3>
            <span className="text-[11px] text-slate-400">
              Mastery combines solve accuracy &amp; quiz accuracy — not activity count alone.
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {diffStats.map((ds) => {
              const pct = ds.attempts > 0 ? Math.round((ds.solved / ds.attempts) * 100) : 0
              const color = ds.difficulty === 'Easy' ? 'text-emerald-300' : ds.difficulty === 'Medium' ? 'text-amber-300' : 'text-rose-300'
              return (
                <div key={ds.difficulty} className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
                  <div className={`text-xs font-semibold ${color}`}>{ds.difficulty}</div>
                  <div className="text-lg font-bold text-white tabular-nums">{ds.solved} solved</div>
                  <div className="text-[11px] text-slate-400 tabular-nums">{ds.attempts} attempt(s) • {pct}% pass ratio</div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="glass-card rounded-2xl p-5 min-w-0">
          <h3 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-indigo-300" aria-hidden="true" />
            Topic-Wise Mastery &amp; Quiz Accuracy
          </h3>
          {barData.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-xs text-slate-400 bg-slate-900/50 rounded-xl border border-slate-800">
              No topic data available yet.
            </div>
          ) : (
            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} margin={{ top: 5, right: 10, left: -18, bottom: 24 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} />
                  <XAxis
                    dataKey="topic"
                    tick={{ fill: chartColors.axis, fontSize: 10 }}
                    stroke={chartColors.grid}
                    angle={-25}
                    textAnchor="end"
                  />
                  <YAxis domain={[0, 100]} tick={{ fill: chartColors.axis, fontSize: 11 }} stroke={chartColors.grid} />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    itemStyle={{ color: chartColors.tooltipText }}
                    labelStyle={{ color: chartColors.tooltipText, fontWeight: 600 }}
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.fullTopic || ''}
                  />
                  <Bar dataKey="Mastery" fill="#6366f1" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Quiz" fill="#22d3ee" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="glass-card rounded-2xl p-5 min-w-0">
          <h3 className="text-sm font-semibold text-white mb-4">Skill Balance Radar</h3>
          {radarData.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-xs text-slate-400 bg-slate-900/50 rounded-xl border border-slate-800">
              No skill balance data yet.
            </div>
          ) : (
            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData}>
                  <PolarGrid stroke={chartColors.polarGrid} />
                  <PolarAngleAxis dataKey="topic" tick={{ fill: chartColors.polarText, fontSize: 11 }} />
                  <Radar name="Mastery" dataKey="score" stroke="#6366f1" fill="#6366f1" fillOpacity={0.32} />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    itemStyle={{ color: chartColors.tooltipText }}
                    labelStyle={{ color: chartColors.tooltipText, fontWeight: 600 }}
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.fullTopic || ''}
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Quiz Accuracy Trend */}
      <div className="glass-card rounded-2xl p-5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h3 className="text-sm font-semibold text-white">Quiz Accuracy Trend</h3>
          <span className="text-xs text-slate-400">{trendData.length} quiz attempt(s)</span>
        </div>
        {trendData.length === 0 ? (
          <div className="h-44 flex items-center justify-center text-center px-4 text-xs text-slate-400 bg-slate-900/50 rounded-xl border border-slate-800">
            Take your first quiz in the AI Quiz tab to unlock your accuracy trend chart.
          </div>
        ) : (
          <div className="h-56 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData} margin={{ top: 5, right: 16, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="accGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.45} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} />
                <XAxis dataKey="attempt" tick={{ fill: chartColors.axis, fontSize: 11 }} stroke={chartColors.grid} />
                <YAxis domain={[0, 100]} tick={{ fill: chartColors.axis, fontSize: 11 }} stroke={chartColors.grid} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  itemStyle={{ color: chartColors.tooltipText }}
                  labelStyle={{ color: chartColors.tooltipText, fontWeight: 600 }}
                  labelFormatter={(_, payload) => payload?.[0]?.payload?.label || ''}
                  formatter={(value) => [`${value}%`, 'Accuracy']}
                />
                <Area type="monotone" dataKey="Accuracy" stroke="#10b981" strokeWidth={2.5} fill="url(#accGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  )
}

export default memo(AnalyticsView)

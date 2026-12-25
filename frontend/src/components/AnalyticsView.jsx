import React from 'react'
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
import { TrendingUp, AlertCircle, Award, Sparkles } from 'lucide-react'

export default function AnalyticsView({ data, onOpenProblem }) {
  if (!data) {
    return (
      <div className="glass-card rounded-2xl p-8 text-center text-slate-400">
        Loading performance analytics...
      </div>
    )
  }

  const { is_authenticated = true, progress, quiz_results, recommendation } = data

  const barData = progress.map((p) => ({
    topic: p.topic.length > 12 ? p.topic.slice(0, 11) + '…' : p.topic,
    fullTopic: p.topic,
    Mastery: Math.round(p.mastery_score),
    Quiz: Math.round(p.quiz_accuracy),
  }))

  const radarData = progress.map((p) => ({
    topic: p.topic.split(' ')[0],
    fullTopic: p.topic,
    score: Math.round(p.mastery_score),
  }))

  const trendData = [...(quiz_results || [])]
    .reverse()
    .map((q, idx) => ({
      attempt: `#${idx + 1}`,
      Accuracy: Math.round(q.accuracy),
      label: `${q.topic} (${q.difficulty})`,
    }))

  return (
    <div className="space-y-5">
      {!is_authenticated && (
        <div className="glass-card rounded-2xl p-4 border border-amber-500/30 bg-amber-500/5 text-xs text-amber-100">
          <strong className="text-amber-300">Guest Preview:</strong> Sign in to populate your real DSA mastery, quiz accuracy trend, and personalized strengths/weaknesses.
        </div>
      )}
      {/* AI Strengths & Weaknesses */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="glass-card rounded-2xl p-5">
          <div className="flex items-center gap-2 text-emerald-300 text-xs font-semibold uppercase tracking-wider mb-3">
            <Award className="w-4 h-4" /> Top Strengths
          </div>
          <div className="space-y-2.5">
            {(recommendation?.strengths || []).map((s) => (
              <div key={s.topic} className="flex items-center justify-between text-sm">
                <span className="text-slate-100">{s.topic}</span>
                <span className="text-emerald-300 font-semibold">{Math.round(s.mastery)}%</span>
              </div>
            ))}
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5">
          <div className="flex items-center gap-2 text-amber-300 text-xs font-semibold uppercase tracking-wider mb-3">
            <AlertCircle className="w-4 h-4" /> Focus Areas (Weaknesses)
          </div>
          <div className="space-y-2.5">
            {(recommendation?.weaknesses || []).map((w) => (
              <div key={w.topic} className="flex items-center justify-between text-sm">
                <span className="text-slate-100">{w.topic}</span>
                <span className="text-amber-300 font-semibold">{Math.round(w.mastery)}%</span>
              </div>
            ))}
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-indigo-300 text-xs font-semibold uppercase tracking-wider mb-2">
              <Sparkles className="w-4 h-4" /> ML Recommendation Engine
            </div>
            <p className="text-sm font-semibold text-white">{recommendation?.recommended_topic}</p>
            <p className="text-xs text-slate-300 mt-1">{recommendation?.recommended_reason}</p>
          </div>
          {recommendation?.recommended_problem && (
            <button
              onClick={() => onOpenProblem?.(recommendation.recommended_problem.id)}
              className="mt-3 w-full py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold text-white cursor-pointer"
            >
              Start {recommendation.recommended_problem.title}
            </button>
          )}
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="glass-card rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-indigo-300" />
            Topic-Wise Mastery & Quiz Accuracy
          </h3>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barData} margin={{ top: 5, right: 10, left: -18, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="topic" tick={{ fill: '#94a3b8', fontSize: 10 }} angle={-25} textAnchor="end" />
                <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 10, fontSize: 12 }}
                  labelFormatter={(_, payload) => payload?.[0]?.payload?.fullTopic || ''}
                />
                <Bar dataKey="Mastery" fill="#6366f1" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Quiz" fill="#22d3ee" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-white mb-4">Skill Balance Radar</h3>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={radarData}>
                <PolarGrid stroke="#334155" />
                <PolarAngleAxis dataKey="topic" tick={{ fill: '#cbd5e1', fontSize: 11 }} />
                <Radar name="Mastery" dataKey="score" stroke="#818cf8" fill="#6366f1" fillOpacity={0.35} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 10, fontSize: 12 }}
                  labelFormatter={(_, payload) => payload?.[0]?.payload?.fullTopic || ''}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Quiz Accuracy Trend */}
      <div className="glass-card rounded-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-white">Quiz Accuracy Trend</h3>
          <span className="text-xs text-slate-400">{trendData.length} quiz attempt(s)</span>
        </div>
        {trendData.length === 0 ? (
          <div className="h-44 flex items-center justify-center text-xs text-slate-400 bg-slate-900/50 rounded-xl border border-slate-800">
            Take your first quiz in the AI Quiz tab to unlock your accuracy trend chart!
          </div>
        ) : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData} margin={{ top: 5, right: 16, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="accGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.45} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="attempt" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 10, fontSize: 12 }}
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

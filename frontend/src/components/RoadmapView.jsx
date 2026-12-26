import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Map,
  CheckCircle2,
  Circle,
  Sparkles,
  Clock,
  BookOpen,
  HelpCircle,
  AlertTriangle,
  RotateCcw,
} from 'lucide-react'
import { api } from '../api.js'
import { ListSkeleton } from './Skeleton.jsx'

export default function RoadmapView({ userSkillLevel, onPracticeTopic, onQuizTopic }) {
  const [level, setLevel] = useState(userSkillLevel || 'Beginner')
  const [roadmap, setRoadmap] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const reqRef = useRef(0)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const loadRoadmap = useCallback(async (targetLevel) => {
    const reqId = ++reqRef.current
    setLoading(true)
    setError('')
    try {
      const res = await api.roadmap(targetLevel)
      if (!mountedRef.current || reqId !== reqRef.current) return
      setRoadmap(res)
    } catch (err) {
      if (!mountedRef.current || reqId !== reqRef.current) return
      setError(err?.message || 'Could not load learning roadmap.')
    } finally {
      if (mountedRef.current && reqId === reqRef.current) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    loadRoadmap(level)
  }, [level, loadRoadmap])

  return (
    <div className="space-y-5">
      {/* Header & Level Selector */}
      <div className="glass-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Map className="w-5 h-5 text-indigo-300 shrink-0" aria-hidden="true" />
              Personalized Python DSA Roadmap
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Prerequisite-ordered learning path built from your actual mastery scores.
            </p>
          </div>
          <div role="group" aria-label="Target roadmap level" className="inline-flex rounded-xl p-0.5 bg-slate-900 border border-slate-700 w-fit">
            {['Beginner', 'Intermediate', 'Advanced'].map((lvl) => (
              <button
                key={lvl}
                type="button"
                aria-pressed={level === lvl}
                onClick={() => setLevel(lvl)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  level === lvl ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        {roadmap && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs">
              <span className="text-slate-200">
                Completed: <strong className="text-emerald-300">{roadmap.completed_topics}/{roadmap.total_topics}</strong> topics
              </span>
              <span className="text-slate-200">
                Overall: <strong className="text-indigo-300">{roadmap.overall_progress}%</strong>
              </span>
              <span className="text-slate-400 inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" /> ~{roadmap.total_estimated_hours} hrs full path
              </span>
              {roadmap.next_recommended_topic && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                  <Sparkles className="w-3 h-3" aria-hidden="true" /> Next: {roadmap.next_recommended_topic}
                </span>
              )}
            </div>
            <div
              role="progressbar"
              aria-label="Overall roadmap progress"
              aria-valuenow={Math.round(roadmap.overall_progress || 0)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2 rounded-full bg-slate-800 overflow-hidden"
            >
              <div
                className="h-full rounded-full bg-emerald-400 transition-all duration-500"
                style={{ width: `${Math.max(3, roadmap.overall_progress || 0)}%` }}
              />
            </div>

            {roadmap.weak_areas?.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-amber-300 font-medium inline-flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" aria-hidden="true" /> Weak areas:
                </span>
                {roadmap.weak_areas.map((wa) => (
                  <span key={wa} className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/25">
                    {wa}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadRoadmap(level)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" /> Retry
          </button>
        </div>
      )}

      {loading && !roadmap ? (
        <div className="glass-card rounded-2xl p-5">
          <ListSkeleton rows={5} />
        </div>
      ) : roadmap?.steps ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {roadmap.steps.map((step) => {
            const score = Math.max(0, Math.min(100, Math.round(step.mastery_score || 0)))
            return (
              <div
                key={step.topic}
                className={`glass-card rounded-2xl p-4 flex flex-col justify-between gap-3 ${
                  step.recommended_next ? 'ring-1 ring-indigo-400/60' : ''
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {step.status === 'completed' ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" aria-label="Completed" />
                      ) : (
                        <Circle
                          className={`w-5 h-5 shrink-0 ${step.recommended_next ? 'text-indigo-400' : 'text-slate-600'}`}
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="text-[10px] uppercase tracking-wider text-slate-400">
                          Step {step.order} • {step.level}
                        </p>
                        <h3 className="text-sm font-bold text-white truncate">{step.topic}</h3>
                      </div>
                    </div>
                    {step.recommended_next && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-400/40 shrink-0">
                        Next
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">{step.summary}</p>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-400">Mastery</span>
                      <span className="text-slate-200 font-medium tabular-nums">{score}%</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`${step.topic} mastery`}
                      aria-valuenow={score}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-1.5 rounded-full bg-slate-800 overflow-hidden"
                    >
                      <div
                        className={`h-full rounded-full ${
                          score >= 70 ? 'bg-emerald-400' : score >= 40 ? 'bg-indigo-400' : 'bg-amber-400'
                        }`}
                        style={{ width: `${Math.max(4, score)}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-[10px] text-slate-400">
                    <span>~{step.est_hours}h</span>
                    {step.prerequisites?.length > 0 && (
                      <>
                        <span aria-hidden="true">•</span>
                        <span>Prereqs: {step.prerequisites.join(', ')}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex gap-2 pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => onPracticeTopic?.(step.topic)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" aria-hidden="true" /> Practice
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuizTopic?.(step.topic)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-xs font-medium text-indigo-300 border border-indigo-500/30 cursor-pointer"
                  >
                    <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" /> Quiz
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

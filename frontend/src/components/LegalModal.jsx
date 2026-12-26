import React, { useEffect, useState } from 'react'
import { X, Shield, FileText } from 'lucide-react'
import { useModalAccessibility } from '../hooks/useModalAccessibility.js'

export default function LegalModal({ open, initialTab = 'privacy', onClose }) {
  const [tab, setTab] = useState(initialTab)
  const dialogRef = useModalAccessibility(open, onClose)

  useEffect(() => {
    if (open) setTab(initialTab)
  }, [open, initialTab])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden"
      >
        <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            {tab === 'privacy' ? (
              <Shield className="w-4 h-4 text-indigo-300" aria-hidden="true" />
            ) : (
              <FileText className="w-4 h-4 text-indigo-300" aria-hidden="true" />
            )}
            <h3 id="legal-modal-title" className="text-sm font-bold text-white">
              Privacy &amp; Terms Summary
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy and terms dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div role="tablist" aria-label="Legal sections" className="flex gap-2 px-4 pt-3 shrink-0">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'privacy'}
            onClick={() => setTab('privacy')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
              tab === 'privacy'
                ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50'
                : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            Privacy Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'terms'}
            onClick={() => setTab('terms')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
              tab === 'terms'
                ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50'
                : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            Terms of Use
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs text-slate-300 leading-relaxed">
          {tab === 'privacy' ? (
            <>
              <section className="space-y-1">
                <h4 className="font-semibold text-white">Data stored for registered accounts</h4>
                <p>
                  When you create an account, CodeMentor AI stores your profile details (name, email, skill level, learning goals, preferred direction, bio), salted <code>scrypt</code> password hash, DSA submissions, problem bookmarks, spaced-repetition revision schedules, learning progress, quiz results, AI conversation summaries, AI helpful/not-helpful feedback, mock interview sessions, saved code snippets, and submitted platform feedback.
                </p>
              </section>
              <section className="space-y-1">
                <h4 className="font-semibold text-white">Data export, sessions &amp; account deletion</h4>
                <p>
                  You can download a JSON copy of your account data via <strong>Profile &amp; Preferences → Export My Data</strong>, revoke every active session across devices via <strong>Log Out All Devices</strong>, or permanently delete your account (deleting user records, submissions, progress, bookmarks, revision schedules, quizzes, AI history, interviews, and snippets while anonymizing feedback).
                </p>
              </section>
              <section className="space-y-1">
                <h4 className="font-semibold text-white">Browser storage &amp; draft isolation</h4>
                <p>
                  Your session token and theme preference are stored in browser <code>localStorage</code>. Code drafts in the AI Workspace and Playground are stored locally under separate namespaces per authenticated user ID (and a separate namespace for anonymous visitors). Signing out keeps your drafts isolated for when you return; deleting your account clears only your local drafts.
                </p>
              </section>
              <section className="space-y-1">
                <h4 className="font-semibold text-white">External AI provider transmission</h4>
                <p>
                  When Gemini AI is configured on the server, code, prompts, error output, follow-up chat messages, quiz topics, and interview answers you submit are sent to Google Gemini to generate responses. In Demo Mode (no Gemini API key configured), requests are handled locally by deterministic rule-based logic and are not sent to an external LLM. Do not submit passwords, secrets, or sensitive personal information in prompts or code.
                </p>
              </section>
              <section className="space-y-1">
                <h4 className="font-semibold text-white">Account deletion &amp; demo mode</h4>
                <p>
                  Permanent account deletion from <strong>Profile &amp; Preferences</strong> deletes your user record, submissions, learning progress, quiz results, AI history, interview sessions, and saved snippets, and invalidates active sessions. The shared demo account (when enabled in non-production environments) blocks profile edits, password changes, and deletion.
                </p>
              </section>
              <p className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200">
                <strong>Policy note:</strong> Specific data retention periods, backup deletion timelines, feedback record anonymization, and legal jurisdiction/contact details must be confirmed by the project owner prior to public launch.
              </p>
            </>
          ) : (
            <>
              <section className="space-y-1">
                <h4 className="font-semibold text-white">Educational purpose &amp; accuracy</h4>
                <p>
                  CodeMentor AI is a Python learning and practice tool. Explanations, heuristic fixes, complexity estimates, generated code, quizzes, and mock interview evaluations are educational aids — not authoritative assessments or guaranteed bug-free solutions. Always verify suggested code in the Playground with your own tests.
                </p>
              </section>
              <section className="space-y-1">
                <h4 className="font-semibold text-white">Acceptable use</h4>
                <p>
                  Do not submit malicious code, attempt to escape the execution sandbox, abuse rate limits, share secrets, or attempt prompt-injection attacks. Production deployments enforce isolated code execution and per-user quotas.
                </p>
              </section>
              <section className="space-y-1">
                <h4 className="font-semibold text-white">Availability &amp; service limits</h4>
                <p>
                  AI responses and playground executions depend on configured backend providers, rate limits, and daily quotas. Features may operate in Demo Mode when no live AI provider is configured.
                </p>
              </section>
              <p className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200">
                <strong>Draft notice:</strong> Governing law, formal Terms of Service text, and contact email require confirmation by the project owner.
              </p>
            </>
          )}
        </div>

        <div className="p-4 border-t border-slate-800 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold text-white cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}

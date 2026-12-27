import React, { useEffect, useState } from 'react'
import { X, Shield, FileText } from 'lucide-react'
import { useModalAccessibility } from '../hooks/useModalAccessibility.js'
import { legalInfo } from '../legalInfo.js'

export default function LegalModal({ open, initialTab = 'privacy', onClose, onContact }) {
  const [tab, setTab] = useState(initialTab)
  const dialogRef = useModalAccessibility(open, onClose)

  useEffect(() => {
    if (open) setTab(initialTab)
  }, [open, initialTab])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="legal-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            {tab === 'privacy' ? <Shield className="w-4 h-4 text-indigo-300" aria-hidden="true" /> : <FileText className="w-4 h-4 text-indigo-300" aria-hidden="true" />}
            <h3 id="legal-modal-title" className="text-sm font-bold text-white">Privacy &amp; Terms</h3>
          </div>
          <button type="button" onClick={onClose} aria-label="Close privacy and terms dialog" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div role="tablist" aria-label="Legal sections" className="flex gap-2 px-4 pt-3 shrink-0">
          {[['privacy', 'Privacy Overview'], ['terms', 'Terms of Use']].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${tab === id ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50' : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'}`}>
              {label}
            </button>
          ))}
        </div>
        <div role="tabpanel" aria-label={tab === 'privacy' ? 'Privacy Overview' : 'Terms of Use'} className="p-5 overflow-y-auto space-y-4 text-xs text-slate-300 leading-relaxed">
          {legalInfo.effectiveDate && <p>Effective date: {legalInfo.effectiveDate}</p>}
          <p>Service operator: {legalInfo.operator || 'Not yet published'}</p>
          {tab === 'privacy' ? <>
            <section className="space-y-1">
              <h4 className="font-semibold text-white">Data we use</h4>
              <p>Registered accounts store profile information, a password hash, submissions, bookmarks, revision schedules, learning progress, quizzes, AI history and feedback, interviews, snippets and platform feedback. These records support your account and learning features.</p>
            </section>
            <section className="space-y-1">
              <h4 className="font-semibold text-white">Your account controls</h4>
              <p>In Profile &amp; Preferences, use Export My Data to download your account data, Log Out All Devices to revoke sessions, or Delete Account to remove your account and associated learning records. Export anything you want to keep first.</p>
            </section>
            <section className="space-y-1">
              <h4 className="font-semibold text-white">Browser storage</h4>
              <p>Your session token, theme and local code drafts use browser storage. Drafts are kept separately for each account and for anonymous visitors. Signing out preserves local drafts, while account deletion clears that account’s local drafts.</p>
            </section>
            <section className="space-y-1">
              <h4 className="font-semibold text-white">External AI provider transmission</h4>
              <p>When Gemini is configured, code, prompts, error output, follow-up messages, quiz topics and interview answers may be sent to Google Gemini to generate responses. Without a configured provider, the app uses local fallback logic. Avoid submitting passwords or sensitive personal information.</p>
            </section>
            <section className="space-y-1">
              <h4 className="font-semibold text-white">Retention</h4>
              <p>{legalInfo.retention || 'Account records are available while your account exists. The operator has not published a specific backup or feedback retention schedule.'}</p>
            </section>
          </> : <>
            <section className="space-y-1">
              <h4 className="font-semibold text-white">Educational purpose &amp; accuracy</h4>
              <p>CodeMentor AI supports Python learning and practice. Explanations, fixes, complexity estimates, generated code, quizzes and interview scores may contain errors. Verify suggested code with your own tests and review scores in context.</p>
            </section>
            <section className="space-y-1">
              <h4 className="font-semibold text-white">Acceptable use</h4>
              <p>Keep your credentials private and submit only material you have permission to use. Do not abuse service limits, submit malicious content or interfere with other users’ access.</p>
            </section>
            <section className="space-y-1">
              <h4 className="font-semibold text-white">Availability &amp; service limits</h4>
              <p>AI responses and code execution depend on service availability and configured limits. Some features use fallback responses when a live AI provider is unavailable.</p>
            </section>
            <section className="space-y-1">
              <h4 className="font-semibold text-white">Governing law</h4>
              <p>{legalInfo.governingLaw || 'The operator has not specified a governing jurisdiction.'}</p>
            </section>
          </>}
          <section className="space-y-1">
            <h4 className="font-semibold text-white">Questions or privacy requests</h4>
            {legalInfo.contactEmail ? <a className="text-indigo-300 underline" href={`mailto:${legalInfo.contactEmail}`}>{legalInfo.contactEmail}</a> :
              <p>No dedicated contact email has been published. {onContact && <button type="button" className="text-indigo-300 underline" onClick={onContact}>Open feedback form</button>}</p>}
          </section>
        </div>
        <div className="p-4 border-t border-slate-800 flex justify-end shrink-0">
          <button type="button" onClick={onClose} className="px-4 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold text-white cursor-pointer">Close</button>
        </div>
      </div>
    </div>
  )
}

import React, { useEffect, useRef, useState } from 'react'
import { X, Sparkles, Loader2, Mail, Lock, User, Eye, EyeOff } from 'lucide-react'
import { api, authStorage } from '../api.js'
import { validatePasswordClient } from '../utils.js'
import { useModalAccessibility } from '../hooks/useModalAccessibility.js'
import { useToast } from './ToastContext.jsx'

export default function AuthModal({
  open,
  initialMode = 'signin',
  demoLoginEnabled = false,
  onOpenLegal,
  onClose,
  onSuccess,
}) {
  const toast = useToast()
  const [mode, setMode] = useState(initialMode)
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [skillLevel, setSkillLevel] = useState('Beginner')
  const [showPwd, setShowPwd] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const firstInputRef = useRef(null)
  const dialogRef = useModalAccessibility(open, onClose, firstInputRef)

  useEffect(() => {
    if (open) {
      setMode(initialMode)
      setError('')
    }
  }, [open, initialMode])

  if (!open) return null

  const submit = async (e) => {
    e.preventDefault()
    if (loading) return
    setError('')
    if (mode === 'signup') {
      const pwdErr = validatePasswordClient(password)
      if (pwdErr) {
        setError(pwdErr)
        return
      }
    }
    setLoading(true)
    try {
      const res =
        mode === 'signup'
          ? await api.auth.signup({ full_name: fullName.trim(), email: email.trim(), password, skill_level: skillLevel })
          : await api.auth.signin({ email: email.trim(), password })
      authStorage.setToken(res.token)
      onSuccess?.(res.user)
      onClose()
    } catch (err) {
      const msg = err?.message || 'Authentication failed.'
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  const demoSignIn = async () => {
    if (loading) return
    setError('')
    setLoading(true)
    try {
      const res = await api.auth.signin({ email: 'student@codementor.ai', password: 'demo1234' })
      authStorage.setToken(res.token)
      onSuccess?.(res.user)
      onClose()
    } catch (err) {
      const msg = err?.message || 'Demo login failed.'
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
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
        aria-labelledby="auth-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl"
      >
        <div className="p-5 border-b border-slate-800 flex items-center justify-between gap-2 bg-gradient-to-r from-indigo-500/10 to-cyan-500/5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center shrink-0">
              <Sparkles className="w-4.5 h-4.5 text-white" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 id="auth-modal-title" className="text-base font-bold text-white truncate">
                {mode === 'signin' ? 'Sign in to CodeMentor AI' : 'Create your account'}
              </h3>
              <p className="text-[11px] text-slate-400">
                Save progress, streaks, quiz history &amp; AI sessions
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Mode Tabs */}
          <div role="tablist" aria-label="Authentication mode" className="grid grid-cols-2 p-1 rounded-xl bg-slate-950 border border-slate-800">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              onClick={() => {
                setMode('signin')
                setError('')
              }}
              className={`py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                mode === 'signin' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => {
                setMode('signup')
                setError('')
              }}
              className={`py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                mode === 'signup' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div role="alert" className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
              {error}
            </div>
          )}

          <form onSubmit={submit} className="space-y-3">
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-fullname" className="text-[11px] font-medium text-slate-300 mb-1 block">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    id="auth-fullname"
                    type="text"
                    required
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your name"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-sm text-white outline-none focus:border-indigo-400"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="text-[11px] font-medium text-slate-300 mb-1 block">
                Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  ref={firstInputRef}
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-sm text-white outline-none focus:border-indigo-400"
                />
              </div>
            </div>

            <div>
              <label htmlFor="auth-password" className="text-[11px] font-medium text-slate-300 mb-1 block">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="auth-password"
                  type={showPwd ? 'text' : 'password'}
                  required
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  minLength={mode === 'signup' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-9 py-2 text-sm text-white outline-none focus:border-indigo-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 cursor-pointer"
                >
                  {showPwd ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
              {mode === 'signup' && (
                <p className="text-[10px] text-slate-400 mt-1">
                  Use 8+ characters with uppercase, lowercase, and a number or symbol.
                </p>
              )}
            </div>

            {mode === 'signup' && (
              <div>
                <span className="text-[11px] font-medium text-slate-300 mb-1 block">Skill Level</span>
                <div role="group" aria-label="Skill level" className="grid grid-cols-3 gap-2">
                  {['Beginner', 'Intermediate', 'Advanced'].map((lvl) => (
                    <button
                      type="button"
                      key={lvl}
                      aria-pressed={skillLevel === lvl}
                      onClick={() => setSkillLevel(lvl)}
                      className={`py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                        skillLevel === lvl
                          ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="w-full py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white text-sm font-semibold shadow-lg shadow-indigo-500/25 flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              {mode === 'signin' ? 'Sign In' : 'Create Account'}
            </button>
          </form>

          {demoLoginEnabled && import.meta.env.VITE_ENABLE_DEMO_LOGIN !== 'false' && (
            <>
              <div className="relative flex items-center py-1">
                <div className="flex-1 border-t border-slate-800" />
                <span className="px-3 text-[10px] uppercase tracking-wider text-slate-500">or quick demo</span>
                <div className="flex-1 border-t border-slate-800" />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={demoSignIn}
                className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 border border-slate-700 text-slate-100 text-xs font-semibold transition cursor-pointer"
              >
                Continue as Demo Student (Newbie Coder:))
              </button>
            </>
          )}

          {onOpenLegal && (
            <p className="text-[11px] text-slate-400 text-center pt-1">
              Review how code &amp; data are handled in{' '}
              <button
                type="button"
                onClick={onOpenLegal}
                className="text-indigo-300 hover:text-indigo-200 underline cursor-pointer"
              >
                Privacy &amp; Terms
              </button>
              .
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

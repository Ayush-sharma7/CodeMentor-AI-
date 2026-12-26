import React, { useEffect, useState } from 'react'
import { X, Save, LogOut, Flame, Award, Loader2, CheckCircle2, KeyRound, Trash2, Download, ShieldOff } from 'lucide-react'
import { api } from '../api.js'
import { getInitials, validatePasswordClient } from '../utils.js'
import { useModalAccessibility } from '../hooks/useModalAccessibility.js'
import { useToast } from './ToastContext.jsx'

export default function ProfileModal({ open, user, onClose, onUpdated, onSignOut, onAccountDeleted }) {
  const toast = useToast()
  const [fullName, setFullName] = useState('')
  const [skillLevel, setSkillLevel] = useState('Beginner')
  const [goal, setGoal] = useState('')
  const [bio, setBio] = useState('')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [showPwdForm, setShowPwdForm] = useState(false)
  const [curPwd, setCurPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [changingPwd, setChangingPwd] = useState(false)
  const [pwdMsg, setPwdMsg] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [revokingAll, setRevokingAll] = useState(false)

  const dialogRef = useModalAccessibility(open && !!user, onClose)

  useEffect(() => {
    if (open && user) {
      setFullName(user.full_name || '')
      setSkillLevel(user.skill_level || 'Beginner')
      setGoal(user.goal || '')
      setBio(user.bio || '')
      setMsg('')
      setError('')
      setShowPwdForm(false)
      setCurPwd('')
      setNewPwd('')
      setPwdMsg('')
      setConfirmDelete(false)
    }
  }, [open, user])

  if (!open || !user) return null

  const handlePasswordChange = async () => {
    if (changingPwd) return
    setPwdMsg('')
    setError('')
    const pwdErr = validatePasswordClient(newPwd)
    if (pwdErr) {
      setError(pwdErr)
      return
    }
    setChangingPwd(true)
    try {
      await api.auth.changePassword({ current_password: curPwd, new_password: newPwd })
      setPwdMsg('Password updated! Please sign in again with your new password.')
      toast.success('Password updated. Please sign in again.')
      setCurPwd('')
      setNewPwd('')
      setShowPwdForm(false)
      setTimeout(() => {
        onClose()
        onSignOut?.()
      }, 1200)
    } catch (err) {
      const m = err?.message || 'Could not change password.'
      setError(m)
      toast.error(m)
    } finally {
      setChangingPwd(false)
    }
  }

  const handleDeleteAccount = async () => {
    if (deleting) return
    setError('')
    setDeleting(true)
    try {
      await api.auth.deleteAccount()
      onClose()
      onAccountDeleted?.()
    } catch (err) {
      const m = err?.message || 'Could not delete account.'
      setError(m)
      toast.error(m)
    } finally {
      setDeleting(false)
    }
  }

  const save = async (e) => {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    setMsg('')
    setError('')
    try {
      const res = await api.auth.updateProfile({
        full_name: fullName.trim(),
        skill_level: skillLevel,
        goal: goal.trim(),
        bio: bio.trim(),
      })
      onUpdated?.(res.user)
      setMsg('Profile updated!')
    } catch (err) {
      const m = err?.message || 'Could not update profile.'
      setError(m)
      toast.error(m)
    } finally {
      setSaving(false)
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
        aria-labelledby="profile-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl"
      >
        <div className="p-5 border-b border-slate-800 flex items-center justify-between gap-2 bg-gradient-to-r from-indigo-500/10 to-cyan-500/5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center text-base font-bold text-white shadow-lg shrink-0">
              {getInitials(fullName || user.full_name)}
            </div>
            <div className="min-w-0">
              <h3 id="profile-modal-title" className="text-base font-bold text-white truncate">
                Profile &amp; Preferences
              </h3>
              <p className="text-xs text-slate-400 truncate">{user.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={save} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-2.5">
              <Flame className="w-5 h-5 text-amber-400 shrink-0" aria-hidden="true" />
              <div>
                <p className="text-xs font-bold text-white tabular-nums">{user.current_streak || 0} days</p>
                <p className="text-[10px] text-slate-400">Current streak</p>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-2.5">
              <Award className="w-5 h-5 text-emerald-400 shrink-0" aria-hidden="true" />
              <div>
                <p className="text-xs font-bold text-white tabular-nums">{user.best_streak || 0} days</p>
                <p className="text-[10px] text-slate-400">Best streak</p>
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="profile-fullname" className="text-[11px] font-medium text-slate-300 mb-1 block">
              Full Name
            </label>
            <input
              id="profile-fullname"
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-indigo-400"
            />
          </div>

          <div>
            <span className="text-[11px] font-medium text-slate-300 mb-1 block">Current Skill Level</span>
            <div role="group" aria-label="Skill level" className="grid grid-cols-3 gap-2">
              {['Beginner', 'Intermediate', 'Advanced'].map((lvl) => (
                <button
                  type="button"
                  key={lvl}
                  aria-pressed={skillLevel === lvl}
                  onClick={() => setSkillLevel(lvl)}
                  className={`py-2 rounded-xl text-xs font-medium border transition cursor-pointer ${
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

          <div>
            <label htmlFor="profile-goal" className="text-[11px] font-medium text-slate-300 mb-1 block">
              Learning Goal
            </label>
            <input
              id="profile-goal"
              type="text"
              maxLength={160}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="e.g., Crack coding interviews in 90 days"
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-indigo-400"
            />
          </div>

          <div>
            <label htmlFor="profile-bio" className="text-[11px] font-medium text-slate-300 mb-1 block">
              Bio
            </label>
            <textarea
              id="profile-bio"
              rows={2}
              maxLength={500}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tell CodeMentor AI about what you're learning..."
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-indigo-400 resize-none"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs text-rose-300">
              {error}
            </p>
          )}
          {msg && (
            <p role="status" className="text-xs text-emerald-300 inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> {msg}
            </p>
          )}
          {pwdMsg && (
            <p role="status" className="text-xs text-emerald-300 inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> {pwdMsg}
            </p>
          )}

          {/* Security actions */}
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={showPwdForm}
                onClick={() => setShowPwdForm((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs text-indigo-300 hover:text-indigo-200 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                {showPwdForm ? 'Cancel Password Change' : 'Change Password'}
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={async () => {
                  setExporting(true)
                  try {
                    await api.auth.exportData()
                    toast.success('Exported your account data JSON.')
                  } catch (err) {
                    toast.error(err?.message || 'Could not export account data.')
                  } finally {
                    setExporting(false)
                  }
                }}
                className="inline-flex items-center gap-1 text-xs text-cyan-300 hover:text-cyan-200 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                {exporting ? 'Exporting...' : 'Export My Data'}
              </button>
              {user.id !== 'demo-student' && user.id !== '00000000-0000-0000-0000-000000000001' && (
              <button
                type="button"
                disabled={revokingAll}
                onClick={async () => {
                  setRevokingAll(true)
                  try {
                    await api.auth.signoutAll()
                    toast.success('All active sessions revoked. Please sign in again.')
                    onClose()
                    onSignOut?.()
                  } catch (err) {
                    toast.error(err?.message || 'Could not revoke sessions.')
                  } finally {
                    setRevokingAll(false)
                  }
                }}
                className="inline-flex items-center gap-1 text-xs text-amber-300 hover:text-amber-200 disabled:opacity-50 cursor-pointer"
              >
                <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                {revokingAll ? 'Revoking...' : 'Log Out All Devices'}
              </button>
              )}
              {user.id !== 'demo-student' &&
                (confirmDelete ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={handleDeleteAccount}
                      className="text-[11px] px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white font-semibold cursor-pointer"
                    >
                      {deleting ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1 text-[11px] text-rose-400/90 hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" /> Delete Account
                  </button>
                ))}
            </div>

            {showPwdForm && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <div>
                  <label htmlFor="profile-cur-pwd" className="sr-only">
                    Current password
                  </label>
                  <input
                    id="profile-cur-pwd"
                    type="password"
                    autoComplete="current-password"
                    placeholder="Current password"
                    value={curPwd}
                    onChange={(e) => setCurPwd(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-indigo-400"
                  />
                </div>
                <div className="flex gap-1.5">
                  <label htmlFor="profile-new-pwd" className="sr-only">
                    New password
                  </label>
                  <input
                    id="profile-new-pwd"
                    type="password"
                    autoComplete="new-password"
                    placeholder="New password (8+)"
                    value={newPwd}
                    onChange={(e) => setNewPwd(e.target.value)}
                    className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-indigo-400"
                  />
                  <button
                    type="button"
                    onClick={handlePasswordChange}
                    disabled={changingPwd || !curPwd || newPwd.length < 8}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-medium cursor-pointer shrink-0"
                  >
                    {changingPwd ? '...' : 'Update'}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                onClose()
                onSignOut?.()
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-300 hover:bg-rose-500/15 border border-rose-500/20 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" /> Sign Out
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving}
                aria-busy={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                Save Changes
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}

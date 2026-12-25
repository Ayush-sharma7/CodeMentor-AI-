import React, { useEffect, useState } from 'react'
import { X, Save, LogOut, Flame, Award, Loader2, CheckCircle2, KeyRound, Trash2 } from 'lucide-react'
import { api } from '../api.js'

function getInitials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'CM'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export default function ProfileModal({ open, user, onClose, onUpdated, onSignOut, onAccountDeleted }) {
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
  const [pwdMsg, setPwdMsg] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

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

  const handlePasswordChange = async () => {
    setPwdMsg('')
    setError('')
    try {
      await api.auth.changePassword({ current_password: curPwd, new_password: newPwd })
      setPwdMsg('Password updated! Please sign in again with your new password.')
      setCurPwd('')
      setNewPwd('')
      setShowPwdForm(false)
      setTimeout(() => {
        onClose()
        onSignOut?.()
      }, 1200)
    } catch (err) {
      setError(err.message || 'Could not change password.')
    }
  }

  const handleDeleteAccount = async () => {
    setError('')
    try {
      await api.auth.deleteAccount()
      onClose()
      onAccountDeleted?.()
    } catch (err) {
      setError(err.message || 'Could not delete account.')
    }
  }

  if (!open || !user) return null

  const save = async (e) => {
    e.preventDefault()
    setSaving(true)
    setMsg('')
    setError('')
    try {
      const res = await api.auth.updateProfile({
        full_name: fullName,
        skill_level: skillLevel,
        goal,
        bio,
      })
      onUpdated?.(res.user)
      setMsg('Profile updated!')
    } catch (err) {
      setError(err.message || 'Could not update profile.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden">
        <div className="p-5 border-b border-slate-800 flex items-center justify-between bg-gradient-to-r from-indigo-500/10 to-cyan-500/5">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center text-base font-bold text-white shadow-lg">
              {getInitials(fullName || user.full_name)}
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Profile & Preferences</h3>
              <p className="text-xs text-slate-400">{user.email}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={save} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-2.5">
              <Flame className="w-5 h-5 text-amber-400" />
              <div>
                <p className="text-xs font-bold text-white">{user.current_streak || 0} days</p>
                <p className="text-[10px] text-slate-400">Current streak</p>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-2.5">
              <Award className="w-5 h-5 text-emerald-400" />
              <div>
                <p className="text-xs font-bold text-white">{user.best_streak || 0} days</p>
                <p className="text-[10px] text-slate-400">Best streak</p>
              </div>
            </div>
          </div>

          <div>
            <label className="text-[11px] font-medium text-slate-300 mb-1 block">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-indigo-400"
            />
          </div>

          <div>
            <label className="text-[11px] font-medium text-slate-300 mb-1 block">Current Skill Level</label>
            <div className="grid grid-cols-3 gap-2">
              {['Beginner', 'Intermediate', 'Advanced'].map((lvl) => (
                <button
                  type="button"
                  key={lvl}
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
            <label className="text-[11px] font-medium text-slate-300 mb-1 block">Learning Goal</label>
            <input
              type="text"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="e.g., Crack coding interviews in 90 days"
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-indigo-400"
            />
          </div>

          <div>
            <label className="text-[11px] font-medium text-slate-300 mb-1 block">Bio</label>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tell CodeMentor AI about what you're learning..."
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-indigo-400 resize-none"
            />
          </div>

          {error && <p className="text-xs text-rose-300">{error}</p>}
          {msg && (
            <p className="text-xs text-emerald-300 inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> {msg}
            </p>
          )}
          {pwdMsg && (
            <p className="text-xs text-emerald-300 inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> {pwdMsg}
            </p>
          )}

          {/* Security actions */}
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowPwdForm((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs text-indigo-300 hover:text-indigo-200 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {showPwdForm ? 'Cancel Password Change' : 'Change Password'}
              </button>
              {user.id !== 'demo-student' && (
                confirmDelete ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDeleteAccount}
                      className="text-[11px] px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer"
                    >
                      Confirm Delete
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
                    className="inline-flex items-center gap-1 text-[11px] text-rose-400/80 hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" /> Delete Account
                  </button>
                )
              )}
            </div>

            {showPwdForm && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <input
                  type="password"
                  placeholder="Current password"
                  value={curPwd}
                  onChange={(e) => setCurPwd(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-indigo-400"
                />
                <div className="flex gap-1.5">
                  <input
                    type="password"
                    placeholder="New password (6+)"
                    value={newPwd}
                    onChange={(e) => setNewPwd(e.target.value)}
                    className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-indigo-400"
                  />
                  <button
                    type="button"
                    onClick={handlePasswordChange}
                    disabled={!curPwd || newPwd.length < 6}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
                  >
                    Update
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                onClose()
                onSignOut()
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-300 hover:bg-rose-500/15 border border-rose-500/20 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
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
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white cursor-pointer"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Save Changes
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}

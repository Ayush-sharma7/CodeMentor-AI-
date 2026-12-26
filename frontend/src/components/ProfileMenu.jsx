import React, { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  User,
  LayoutDashboard,
  BarChart3,
  Settings,
  LogIn,
  LogOut,
  UserPlus,
  Flame,
  Sparkles,
  Activity,
} from 'lucide-react'
import { getInitials } from '../utils.js'

export default function ProfileMenu({
  user,
  isAuthenticated,
  onNavigate,
  onOpenAuth,
  onOpenProfile,
  onOpenAdminDiagnostics,
  onSignOut,
}) {
  const [open, setOpen] = useState(false)
  const menuRef = useRef(null)
  const triggerRef = useRef(null)

  useEffect(() => {
    const onDocClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setOpen(false)
      }
    }
    const onKey = (e) => {
      if (e.key === 'Escape' && open) {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const displayName = isAuthenticated ? user?.full_name || 'Student' : 'Guest Mode'
  const initials = isAuthenticated ? getInitials(displayName) : 'GM'

  return (
    <div className="relative" ref={menuRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-full bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 transition cursor-pointer"
        aria-label={`Account menu (${displayName})`}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <div
          className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-xs font-bold shadow-inner shrink-0 ${
            isAuthenticated
              ? 'bg-gradient-to-br from-indigo-500 to-cyan-400 text-white'
              : 'bg-slate-800 text-slate-300 border border-slate-600'
          }`}
        >
          {isAuthenticated ? initials : <User className="w-4 h-4" aria-hidden="true" />}
        </div>
        <div className="hidden sm:flex flex-col items-start leading-tight text-left">
          <span className="text-xs font-semibold text-white max-w-[110px] truncate">{displayName}</span>
          <span className="text-[10px] text-slate-400">
            {isAuthenticated ? user?.skill_level || 'Beginner' : 'Sign in to save'}
          </span>
        </div>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 transition-transform shrink-0 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-slate-900/95 border border-slate-700/80 shadow-2xl shadow-black/60 backdrop-blur-xl overflow-hidden z-50"
        >
          {/* User Header */}
          <div className="p-4 border-b border-slate-800 bg-gradient-to-br from-indigo-500/10 to-cyan-500/5">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center text-sm font-bold shrink-0 ${
                  isAuthenticated
                    ? 'bg-gradient-to-br from-indigo-500 to-cyan-400 text-white'
                    : 'bg-slate-800 text-slate-300 border border-slate-700'
                }`}
              >
                {isAuthenticated ? initials : <User className="w-5 h-5" aria-hidden="true" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white truncate">{displayName}</p>
                <p className="text-[11px] text-slate-400 truncate">
                  {isAuthenticated ? user?.email : 'Exploring demo workspace'}
                </p>
              </div>
            </div>

            {isAuthenticated && (
              <div className="mt-3 flex items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-200 border border-indigo-500/30">
                  <Sparkles className="w-3 h-3" aria-hidden="true" /> {user?.skill_level || 'Beginner'}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  <Flame className="w-3 h-3" aria-hidden="true" /> {user?.current_streak || 0}d streak
                </span>
              </div>
            )}
          </div>

          {/* Menu Items */}
          <div className="p-2 space-y-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                onNavigate('dashboard')
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 hover:bg-slate-800 transition cursor-pointer"
            >
              <LayoutDashboard className="w-4 h-4 text-slate-400" aria-hidden="true" />
              Dashboard
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                onNavigate('analytics')
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 hover:bg-slate-800 transition cursor-pointer"
            >
              <BarChart3 className="w-4 h-4 text-slate-400" aria-hidden="true" />
              Performance Analytics
            </button>

            {isAuthenticated ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false)
                    onOpenProfile()
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 hover:bg-slate-800 transition cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  Profile &amp; Preferences
                </button>
                {user?.is_admin && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpen(false)
                      onOpenAdminDiagnostics?.()
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-cyan-200 hover:bg-cyan-500/10 transition cursor-pointer"
                  >
                    <Activity className="w-4 h-4 text-cyan-300" aria-hidden="true" />
                    System Diagnostics
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false)
                    onOpenAuth('signin')
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 hover:bg-slate-800 transition cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  Switch Account
                </button>

                <div className="my-1 border-t border-slate-800" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false)
                    onSignOut()
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-300 hover:bg-rose-500/15 transition cursor-pointer"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <div className="my-1 border-t border-slate-800" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false)
                    onOpenAuth('signin')
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-500 hover:bg-indigo-400 transition cursor-pointer"
                >
                  <LogIn className="w-4 h-4" aria-hidden="true" />
                  Sign In
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false)
                    onOpenAuth('signup')
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-indigo-200 hover:bg-indigo-500/15 transition cursor-pointer mt-1"
                >
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                  Create Free Account
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

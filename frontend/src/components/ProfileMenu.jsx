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
} from 'lucide-react'

function getInitials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'CM'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export default function ProfileMenu({
  user,
  isAuthenticated,
  onNavigate,
  onOpenAuth,
  onOpenProfile,
  onSignOut,
}) {
  const [open, setOpen] = useState(false)
  const menuRef = useRef(null)

  useEffect(() => {
    const onDocClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setOpen(false)
      }
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  const displayName = isAuthenticated ? user?.full_name || 'Student' : 'Guest Mode'
  const initials = isAuthenticated ? getInitials(displayName) : 'GM'

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2.5 pl-1.5 pr-2.5 py-1 rounded-full bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 transition cursor-pointer"
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <div
          className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shadow-inner ${
            isAuthenticated
              ? 'bg-gradient-to-br from-indigo-500 to-cyan-400 text-white'
              : 'bg-slate-800 text-slate-300 border border-slate-600'
          }`}
        >
          {isAuthenticated ? initials : <User className="w-4 h-4" />}
        </div>
        <div className="hidden sm:flex flex-col items-start leading-tight text-left">
          <span className="text-xs font-semibold text-white max-w-[120px] truncate">{displayName}</span>
          <span className="text-[10px] text-slate-400">
            {isAuthenticated ? user?.skill_level || 'Beginner' : 'Sign in to save'}
          </span>
        </div>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-72 rounded-2xl bg-slate-900/95 border border-slate-700/80 shadow-2xl shadow-black/60 backdrop-blur-xl overflow-hidden z-50"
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
                {isAuthenticated ? initials : <User className="w-5 h-5" />}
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
                  <Sparkles className="w-3 h-3" /> {user?.skill_level || 'Beginner'}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  <Flame className="w-3 h-3" /> {user?.current_streak || 0}d streak
                </span>
              </div>
            )}
          </div>

          {/* Menu Items */}
          <div className="p-2 space-y-0.5">
            <button
              role="menuitem"
              onClick={() => {
                setOpen(false)
                onNavigate('dashboard')
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 hover:bg-slate-800 transition cursor-pointer"
            >
              <LayoutDashboard className="w-4 h-4 text-slate-400" />
              Dashboard
            </button>
            <button
              role="menuitem"
              onClick={() => {
                setOpen(false)
                onNavigate('analytics')
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 hover:bg-slate-800 transition cursor-pointer"
            >
              <BarChart3 className="w-4 h-4 text-slate-400" />
              Performance Analytics
            </button>

            {isAuthenticated ? (
              <>
                <button
                  role="menuitem"
                  onClick={() => {
                    setOpen(false)
                    onOpenProfile()
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 hover:bg-slate-800 transition cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-slate-400" />
                  Profile & Preferences
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setOpen(false)
                    onOpenAuth('signin')
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 hover:bg-slate-800 transition cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 text-slate-400" />
                  Switch Account
                </button>

                <div className="my-1 border-t border-slate-800" />
                <button
                  role="menuitem"
                  onClick={() => {
                    setOpen(false)
                    onSignOut()
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-300 hover:bg-rose-500/15 transition cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <div className="my-1 border-t border-slate-800" />
                <button
                  role="menuitem"
                  onClick={() => {
                    setOpen(false)
                    onOpenAuth('signin')
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-500 hover:bg-indigo-400 transition cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  Sign In
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setOpen(false)
                    onOpenAuth('signup')
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-indigo-200 hover:bg-indigo-500/15 transition cursor-pointer mt-1"
                >
                  <UserPlus className="w-4 h-4" />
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

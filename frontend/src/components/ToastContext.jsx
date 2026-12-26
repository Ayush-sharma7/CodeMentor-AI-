import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, AlertTriangle, Info, X, XCircle } from 'lucide-react'

const ToastContext = createContext(null)

const VARIANT_STYLES = {
  success: {
    container: 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100 cm-toast-success',
    icon: CheckCircle2,
    iconColor: 'text-emerald-400',
    role: 'status',
    ariaLive: 'polite',
  },
  error: {
    container: 'bg-rose-950/95 border-rose-500/50 text-rose-100 cm-toast-error',
    icon: XCircle,
    iconColor: 'text-rose-400',
    role: 'alert',
    ariaLive: 'assertive',
  },
  warning: {
    container: 'bg-amber-950/95 border-amber-500/50 text-amber-100 cm-toast-warning',
    icon: AlertTriangle,
    iconColor: 'text-amber-400',
    role: 'status',
    ariaLive: 'polite',
  },
  info: {
    container: 'bg-indigo-950/95 border-indigo-500/50 text-indigo-100 cm-toast-info',
    icon: Info,
    iconColor: 'text-indigo-400',
    role: 'status',
    ariaLive: 'polite',
  },
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const timersRef = useRef(new Map())
  const idRef = useRef(0)

  const dismiss = useCallback((id) => {
    const timer = timersRef.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timersRef.current.delete(id)
    }
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const notify = useCallback(
    (message, options = {}) => {
      if (!message) return null
      const type = VARIANT_STYLES[options.type] ? options.type : 'info'
      const duration = typeof options.duration === 'number' ? options.duration : type === 'error' ? 5000 : 3200
      const id = ++idRef.current
      setToasts((prev) => [...prev.slice(-3), { id, message: String(message), type }])
      if (duration > 0) {
        const timer = setTimeout(() => dismiss(id), duration)
        timersRef.current.set(id, timer)
      }
      return id
    },
    [dismiss]
  )

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
    }
  }, [])

  const value = useMemo(
    () => ({
      notify,
      dismiss,
      success: (msg, opts) => notify(msg, { ...opts, type: 'success' }),
      error: (msg, opts) => notify(msg, { ...opts, type: 'error' }),
      warning: (msg, opts) => notify(msg, { ...opts, type: 'warning' }),
      info: (msg, opts) => notify(msg, { ...opts, type: 'info' }),
    }),
    [notify, dismiss]
  )

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-label="Notifications"
        className="fixed bottom-4 right-4 left-4 sm:left-auto z-[70] flex flex-col gap-2 pointer-events-none sm:max-w-sm"
      >
        {toasts.map((t) => {
          const style = VARIANT_STYLES[t.type] || VARIANT_STYLES.info
          const Icon = style.icon
          return (
            <div
              key={t.id}
              role={style.role}
              aria-live={style.ariaLive}
              className={`pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs font-medium shadow-xl backdrop-blur-md ${style.container}`}
            >
              <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${style.iconColor}`} />
              <span className="flex-1 leading-relaxed break-words">{t.message}</span>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Dismiss notification"
                className="p-0.5 rounded hover:bg-white/10 opacity-80 hover:opacity-100 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

const FALLBACK_TOAST = {
  notify: () => null,
  dismiss: () => {},
  success: () => null,
  error: () => null,
  warning: () => null,
  info: () => null,
}

export function useToast() {
  return useContext(ToastContext) || FALLBACK_TOAST
}

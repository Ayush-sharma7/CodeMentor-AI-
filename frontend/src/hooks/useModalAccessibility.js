import { useEffect, useRef } from 'react'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

/**
 * Manages modal keyboard accessibility:
 * - Escape key closes modal
 * - Focuses first focusable element on open (or initialFocusRef)
 * - Traps Tab focus inside the dialog
 * - Restores focus to the triggering element on close
 */
export function useModalAccessibility(open, onClose, initialFocusRef = null) {
  const containerRef = useRef(null)
  const previousFocusRef = useRef(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return

    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null

    const focusInitial = () => {
      if (initialFocusRef?.current && typeof initialFocusRef.current.focus === 'function') {
        initialFocusRef.current.focus()
        return
      }
      const root = containerRef.current
      if (!root) return
      const focusable = root.querySelectorAll(FOCUSABLE_SELECTOR)
      if (focusable.length > 0 && typeof focusable[0].focus === 'function') {
        focusable[0].focus()
      } else if (typeof root.focus === 'function') {
        root.focus()
      }
    }

    const frame = requestAnimationFrame(focusInitial)

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onCloseRef.current?.()
        return
      }

      if (e.key === 'Tab') {
        const root = containerRef.current
        if (!root) return
        const focusable = Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => {
          if (el.hidden || el.getAttribute('aria-hidden') === 'true' || el.closest('[hidden]')) return false
          const style = window.getComputedStyle(el)
          return style.display !== 'none' && style.visibility !== 'hidden'
        })
        if (focusable.length === 0) {
          e.preventDefault()
          return
        }
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (e.shiftKey) {
          if (document.activeElement === first || !root.contains(document.activeElement)) {
            e.preventDefault()
            last.focus()
          }
        } else if (document.activeElement === last || !root.contains(document.activeElement)) {
          e.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', onKeyDown)
      const prev = previousFocusRef.current
      if (prev && prev.isConnected && typeof prev.focus === 'function') {
        prev.focus()
      }
    }
  }, [open, initialFocusRef])

  return containerRef
}

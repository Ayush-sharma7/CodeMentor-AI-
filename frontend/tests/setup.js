import '@testing-library/jest-dom/vitest'

// Lightweight ResizeObserver stub required by Recharts inside jsdom
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

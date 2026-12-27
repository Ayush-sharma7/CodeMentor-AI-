import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../src/api.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('read request reliability', () => {
  it('retries a transient response and returns the recovered data', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ detail: 'Unavailable' }, 503))
      .mockResolvedValueOnce(jsonResponse({ problems: [{ id: 'two-sum' }] }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(api.problems('All', 'All', { timeoutMs: 1000 }))
      .resolves.toEqual({ problems: [{ id: 'two-sum' }] })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not retry a missing resource', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ detail: 'Not found' }, 404))
    vi.stubGlobal('fetch', fetchMock)
    await expect(api.problem('missing', { timeoutMs: 1000 })).rejects.toMatchObject({ status: 404 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not retry a write', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Network error'))
    vi.stubGlobal('fetch', fetchMock)
    await expect(api.submitQuiz({})).rejects.toMatchObject({ isNetworkError: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('stops when cancelled during the retry delay', async () => {
    const controller = new AbortController()
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Network error'))
    vi.stubGlobal('fetch', fetchMock)
    const result = api.dashboard({ timeoutMs: 1000, signal: controller.signal })
    setTimeout(() => controller.abort(), 10)
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('can recover from a timed-out first attempt within the budget', async () => {
    const fetchMock = vi.fn()
      .mockImplementationOnce((_url, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
      }))
      .mockResolvedValueOnce(jsonResponse({ status: 'ok' }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(api.health({ timeoutMs: 300 })).resolves.toEqual({ status: 'ok' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

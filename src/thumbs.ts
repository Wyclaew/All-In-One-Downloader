import { useEffect, useState } from 'react'
import { bridge } from './api'

/**
 * Poster frames taken from the files themselves, shared across every card that
 * shows the same file. Failures are remembered briefly so a file ffmpeg cannot
 * read is not re-requested on every render, while restored/re-downloaded files
 * can still recover cleanly.
 */
const MAX_CACHE = 200
const FAILURE_TTL_MS = 60_000

interface CacheEntry {
  value: string | null
  at: number
}

const cache = new Map<string, CacheEntry>()
const inflight = new Map<string, Promise<string | null>>()

function getCached(path: string): string | null | undefined {
  const entry = cache.get(path)
  if (!entry) return undefined
  if (entry.value === null && Date.now() - entry.at >= FAILURE_TTL_MS) {
    cache.delete(path)
    return undefined
  }
  // Refresh LRU recency on hit.
  cache.delete(path)
  cache.set(path, entry)
  return entry.value
}

function setCached(path: string, value: string | null) {
  cache.delete(path)
  cache.set(path, { value, at: Date.now() })
  while (cache.size > MAX_CACHE) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

export function invalidateFileThumb(path?: string) {
  if (path) cache.delete(path)
  else cache.clear()
}

function load(path: string, duration: number | null | undefined): Promise<string | null> {
  const hit = getCached(path)
  if (hit !== undefined) return Promise.resolve(hit)
  const pending = inflight.get(path)
  if (pending) return pending
  const job = bridge
    .thumbFile(path, duration ?? null)
    .then((res) => (res && res.ok ? res.data : null))
    .catch(() => null)
    .then((url) => {
      setCached(path, url)
      inflight.delete(path)
      return url
    })
  inflight.set(path, job)
  return job
}

export function useFileThumb(path: string | null | undefined, duration?: number | null) {
  const [url, setUrl] = useState<string | null>(() => (path ? getCached(path) ?? null : null))
  useEffect(() => {
    if (!path) {
      setUrl(null)
      return
    }
    const hit = getCached(path)
    if (hit !== undefined) {
      setUrl(hit)
      return
    }
    setUrl(null)
    let alive = true
    load(path, duration).then((u) => {
      if (alive) setUrl(u)
    })
    return () => {
      alive = false
    }
  }, [path, duration])
  return url
}

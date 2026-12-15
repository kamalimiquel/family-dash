import { useCallback, useEffect, useRef, useState } from 'react'
import { COMIC_REFRESH_MS } from '../config'
import { fetchComic } from '../lib/api'
import type { ComicResponse } from '../lib/types'

export interface ComicState {
  data: ComicResponse | null
  loading: boolean
  error: string | null
  receivedAt: Date | null
  refresh: () => void
}

/**
 * La viñeta del día. Se vuelve a preguntar cada COMIC_REFRESH_MS: el feed publica
 * una tira al día, así que con esto la viñeta de mañana entra sola y la de hoy no
 * gasta red.
 */
export function useComic(): ComicState {
  const [data, setData] = useState<ComicResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [receivedAt, setReceivedAt] = useState<Date | null>(null)
  const inFlight = useRef<AbortController | null>(null)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    inFlight.current?.abort()
    const controller = new AbortController()
    inFlight.current = controller

    try {
      const snapshot = await fetchComic(controller.signal)
      if (!mounted.current) return
      setData(snapshot)
      setReceivedAt(new Date())
      setError(null)
    } catch (err) {
      if (controller.signal.aborted || !mounted.current) return
      setError(err instanceof Error ? err.message : 'Error desconocido')
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    // oxlint: carga inicial de la API; el estado solo se toca tras el await.
    // eslint-disable-next-line react/set-state-in-effect
    void load()

    const timer = window.setInterval(() => void load(), COMIC_REFRESH_MS)
    const onOnline = () => void load()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }

    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      mounted.current = false
      window.clearInterval(timer)
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
      inFlight.current?.abort()
    }
  }, [load])

  return { data, loading, error, receivedAt, refresh: () => void load() }
}

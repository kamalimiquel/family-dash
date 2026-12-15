import { createHash } from 'node:crypto'
import { getOrFetch } from '../cache.js'
import {
  COMIC_IMAGE_MAX_BYTES,
  COMIC_MAX_BYTES,
  COMIC_TIMEOUT_MS,
  COMIC_TTL_MS,
} from '../config.js'
import type { Db } from '../db.js'
import { isMock } from '../mock.js'
import { decodeEntities, cleanText } from '../news/rss.js'
import { getComicFeed } from '../settings.js'

/** La viñeta del día, ya resuelta a una imagen que el panel puede enseñar. */
export interface Comic {
  /** Feed del que sale (el ajuste del dispositivo). */
  feed: string
  /** Título tal cual lo publica el feed (suele llevar la fecha dentro). */
  title: string
  /** Página de la viñeta en el sitio original, para poder abrirla. */
  strip: string | null
  /** Fecha de publicación en ISO 8601, o null si el feed no la traía. */
  date: string | null
  /** URL absoluta de la imagen en el origen. */
  image: string
  /** Huella corta de esa URL: rompe la caché del navegador cuando cambia la viñeta. */
  imageKey: string
}

export interface ComicReason {
  error: string
  message: string
}

export interface ComicSnapshot {
  comic: Comic | null
  /** Por qué no hay viñeta (feed caído, sin imagen…), para decirlo en pantalla. */
  reason: ComicReason | null
  meta: {
    source: string
    cached: boolean
    stale: boolean
    fetchedAt: string
    expiresAt: string
    ttlSeconds: number
  }
}

const UA = 'FamilyDashboard/1.0 (panel familiar)'

const cacheKey = (feed: string): string => `comic:${createHash('sha1').update(feed).digest('hex').slice(0, 12)}`

const hash = (value: string): string => createHash('sha1').update(value).digest('hex').slice(0, 12)

/** Primera `<item>` del feed, en crudo (los feeds de viñetas traen una sola). */
function firstItem(xml: string): string {
  return xml.match(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/i)?.[1] ?? ''
}

const innerTag = (block: string, name: string): string | null => {
  const match = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'))
  return match?.[1] ?? null
}

/**
 * La imagen de la viñeta. En los feeds de comicsrss viene dentro de `<description>`
 * (CDATA con un `<img>`), pero también se acepta `<media:content>` y `<enclosure>`,
 * que es como la publican otros generadores.
 */
function imageOf(block: string): string | null {
  const candidates: string[] = []

  for (const tag of ['description', 'content:encoded', 'summary', 'content']) {
    const inner = innerTag(block, tag)
    if (inner) candidates.push(decodeEntities(inner))
  }

  // `<media:content url="…">` y `<enclosure url="…">` no llevan cuerpo: van en atributos.
  for (const tag of ['media:content', 'enclosure', 'media:thumbnail']) {
    const match = block.match(new RegExp(`<${tag}\\b[^>]*\\burl=["']([^"']+)["']`, 'i'))
    if (match?.[1]) candidates.push(decodeEntities(match[1]))
  }

  for (const candidate of candidates) {
    const match = candidate.match(/<img\b[^>]*\bsrc=["']([^"']+)["']/i)
    if (match?.[1]) return match[1].trim()
  }

  return null
}

async function download(feed: string): Promise<Comic> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), COMIC_TIMEOUT_MS)

  try {
    const response = await fetch(feed, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'user-agent': UA,
        accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
      },
    })

    if (!response.ok) throw new Error(`HTTP ${response.status}`)

    const xml = (await response.text()).slice(0, COMIC_MAX_BYTES)
    const block = firstItem(xml)
    if (!block) throw new Error('el feed no traía ninguna viñeta')

    const src = imageOf(block)
    if (!src) throw new Error('la viñeta no traía imagen')

    // Algunos feeds dan la ruta relativa al propio dominio del feed.
    const image = new URL(src, feed).toString()
    const dateText = cleanText(innerTag(block, 'pubDate') ?? innerTag(block, 'updated') ?? '')
    const parsed = dateText ? new Date(dateText) : null

    return {
      feed,
      title: cleanText(innerTag(block, 'title') ?? ''),
      strip: cleanText(innerTag(block, 'link') ?? '') || null,
      date: parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : null,
      image,
      imageKey: hash(image),
    }
  } finally {
    clearTimeout(timer)
  }
}

/** Viñeta de ejemplo para las capturas del repositorio (`DASH_MOCK=1`). */
function mockComic(feed: string): Comic {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="300" viewBox="0 0 900 300">
  <rect width="900" height="300" fill="#f4f1e8"/>
  <g fill="none" stroke="#20242c" stroke-width="4">
    <rect x="8" y="8" width="288" height="284"/><rect x="304" y="8" width="288" height="284"/>
    <rect x="600" y="8" width="292" height="284"/>
  </g>
  <g fill="#20242c" font-family="Helvetica, Arial, sans-serif" font-size="26">
    <text x="30" y="70">Viñeta de ejemplo</text>
    <text x="326" y="70">para las capturas</text>
    <text x="622" y="70">del repositorio</text>
  </g>
  <g fill="#7d8798"><circle cx="90" cy="200" r="34"/><circle cx="200" cy="210" r="26"/>
  <circle cx="420" cy="200" r="34"/><circle cx="520" cy="212" r="24"/>
  <circle cx="700" cy="200" r="34"/><circle cx="800" cy="212" r="24"/></g>
</svg>`
  const image = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
  return {
    feed,
    title: 'Viñeta de ejemplo',
    strip: null,
    date: new Date().toISOString(),
    image,
    imageKey: hash(image),
  }
}

export async function getComic(db: Db, options: { refresh?: boolean } = {}): Promise<ComicSnapshot> {
  const feed = getComicFeed(db)
  const key = cacheKey(feed)

  if (options.refresh) {
    db.prepare('DELETE FROM cache WHERE key = ?').run(key)
  }

  if (isMock()) {
    return {
      comic: mockComic(feed),
      reason: null,
      meta: {
        source: 'mock',
        cached: false,
        stale: false,
        fetchedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + COMIC_TTL_MS).toISOString(),
        ttlSeconds: Math.round(COMIC_TTL_MS / 1000),
      },
    }
  }

  try {
    const result = await getOrFetch<Comic>(db, key, COMIC_TTL_MS, () => download(feed), 'rss')
    return {
      comic: result.value,
      reason: null,
      meta: {
        source: 'rss',
        cached: result.cached,
        stale: result.stale,
        fetchedAt: new Date(result.fetchedAt).toISOString(),
        expiresAt: new Date(result.expiresAt).toISOString(),
        ttlSeconds: Math.round(COMIC_TTL_MS / 1000),
      },
    }
  } catch (error) {
    return {
      comic: null,
      reason: {
        error: 'comic_unavailable',
        message: error instanceof Error ? error.message : String(error),
      },
      meta: {
        source: 'rss',
        cached: false,
        stale: false,
        fetchedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + COMIC_TTL_MS).toISOString(),
        ttlSeconds: Math.round(COMIC_TTL_MS / 1000),
      },
    }
  }
}

/** Bytes de la imagen de la viñeta (el servidor la reenvía: el kiosco no habla con terceros). */
const imageCache = new Map<string, { body: Buffer; type: string; at: number }>()
const IMAGE_TTL_MS = 6 * 60 * 60 * 1000
const IMAGE_CACHE_MAX = 4

export async function getComicImage(comic: Comic): Promise<{ body: Buffer; type: string } | null> {
  const cached = imageCache.get(comic.imageKey)
  if (cached && Date.now() - cached.at < IMAGE_TTL_MS) return cached

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), COMIC_TIMEOUT_MS)

  try {
    const response = await fetch(comic.image, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'user-agent': UA, accept: 'image/*' },
    })

    if (!response.ok) throw new Error(`HTTP ${response.status}`)

    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.byteLength > COMIC_IMAGE_MAX_BYTES) throw new Error('la imagen es demasiado grande')

    const type = response.headers.get('content-type') ?? 'image/png'
    const entry = { body: buffer, type, at: Date.now() }

    // Cuatro viñetas en memoria: la de hoy, la de ayer y poco más.
    while (imageCache.size >= IMAGE_CACHE_MAX) {
      const oldest = [...imageCache.entries()].sort((a, b) => a[1].at - b[1].at)[0]
      if (!oldest) break
      imageCache.delete(oldest[0])
    }
    imageCache.set(comic.imageKey, entry)
    return entry
  } finally {
    clearTimeout(timer)
  }
}

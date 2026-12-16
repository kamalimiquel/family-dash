import { createHash } from 'node:crypto'
import https from 'node:https'
import { getOrFetch } from '../cache.js'
import {
  COMIC_ARCHIVE_TIMEOUT_MS,
  COMIC_FIRST,
  COMIC_IMAGE_MAX_BYTES,
  COMIC_LAST,
  COMIC_STRIP_TTL_MS,
  COMIC_TTL_MS,
} from '../config.js'
import type { Db } from '../db.js'
import { isMock } from '../mock.js'
import { getComicAnchor } from '../settings.js'

/**
 * La viñeta del día, sacada del archivo de Dilbert (1989-04-16 → 2023-03-12).
 *
 * La idea es la de github.com/rharish101/dilbert-viewer: Dilbert ya no se publica, pero
 * cada tira sigue localizable por su fecha, así que el panel **recorre el archivo en
 * orden**, una viñeta por día, empezando por la primera de todas (domingo 16 de abril de
 * 1989) y volviendo al principio cuando se acaba el archivo.
 *
 * El original es un raspador en Rust que pide la página del día a la Wayback Machine;
 * aquí se hace lo mismo (dilbert.com ya no sirve el archivo): se pide la página archivada
 * de `strip/<fecha>` y se saca de ella la imagen de `assets.amuniversal.com`. Cada fecha
 * resuelta se guarda 30 días en la caché de SQLite, así que solo se paga la primera vez.
 */
export interface Comic {
  /** Día del archivo, en ISO (YYYY-MM-DD). */
  date: string
  /** Puesto en la rotación: 0 = 1989-04-16. */
  offset: number
  /** Cuántas tiras tiene el archivo entero. */
  total: number
  /** Título para la pantalla, ya en castellano. */
  title: string
  /** Página de la tira en el archivo, para poder abrirla. */
  strip: string | null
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
  /** Por qué no hay viñeta (archivo caído, fecha sin tira…), para decirlo en pantalla. */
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

/** Día absoluto desde la época, en UTC: aritmética de fechas sin sustos de husos. */
const dayNumber = (iso: string): number => {
  const [year = 0, month = 1, day = 1] = iso.split('-').map(Number)
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000)
}

const isoFromDayNumber = (value: number): string =>
  new Date(value * 86_400_000).toISOString().slice(0, 10)

/** El día de HOY en la hora local del aparato (la viñeta cambia a medianoche local). */
const todayIso = (): string => new Date().toLocaleDateString('sv-SE')

const TOTAL = dayNumber(COMIC_LAST) - dayNumber(COMIC_FIRST) + 1

const modulo = (value: number, base: number): number => ((value % base) + base) % base

const hash = (value: string): string => createHash('sha1').update(value).digest('hex').slice(0, 12)

/**
 * El día del archivo que toca hoy: una tira por día desde el ancla, en orden, y al llegar
 * al final del archivo se vuelve a la primera.
 */
export function stripDayFor(today: string, anchor: string): { date: string; offset: number } {
  const offset = modulo(dayNumber(today) - dayNumber(anchor), TOTAL)
  return { date: isoFromDayNumber(dayNumber(COMIC_FIRST) + offset), offset }
}

const prettyDate = (iso: string): string => {
  const [year = 0, month = 1, day = 1] = iso.split('-').map(Number)
  const text = new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Petición de texto **con `node:https`, no con `fetch`**.
 *
 * La Wayback Machine contesta `429` a la huella TLS de `fetch` (undici) —da igual la
 * cabecera que se mande— y en cambio atiende a la de `node:https`/curl. Comprobado el
 * 16 dic 2026 en la Pi y en el portátil: mismo URL, mismo UA, `fetch` → 429 y
 * `node:https` → 302. Por eso esta parte no usa `fetch`.
 *
 * Sigue las redirecciones a mano (la Wayback devuelve 302 a la instantánea concreta),
 * pide la respuesta sin comprimir y reintenta si el archivo rate-limita.
 */
function httpsText(
  url: string,
  accept: string,
  hop = 0,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const request = https.get(
      url,
      { headers: { 'user-agent': UA, accept, 'accept-encoding': 'identity' } },
      (response) => {
        const status = response.statusCode ?? 0
        const location = response.headers.location

        if (status >= 300 && status < 400 && location && hop < 4) {
          response.resume()
          resolve(httpsText(new URL(location, url).toString(), accept, hop + 1))
          return
        }

        let body = ''
        response.setEncoding('utf8')
        response.on('data', (chunk: string) => (body += chunk))
        response.on('end', () => resolve({ status, body }))
      },
    )

    request.on('error', reject)
    request.setTimeout(COMIC_ARCHIVE_TIMEOUT_MS, () => request.destroy(new Error('timeout')))
  })
}

async function fetchText(url: string, accept: string, attempt = 1): Promise<string> {
  const { status, body } = await httpsText(url, accept)

  if ((status === 429 || status >= 500) && attempt < 3) {
    await sleep(3000 * attempt)
    return fetchText(url, accept, attempt + 1)
  }

  if (status < 200 || status >= 300) throw new Error(`HTTP ${status}`)
  return body
}

/** La imagen de la tira, dentro de la página archivada. */
function imageOf(html: string): string | null {
  const direct = html.match(/assets\.amuniversal\.com\/([A-Za-z0-9]+)/)
  if (direct?.[1]) return `https://assets.amuniversal.com/${direct[1]}`

  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
  return og?.[1] ? og[1] : null
}

/**
 * Resuelve una fecha del archivo. Primero el atajo de la Wayback Machine (que redirige a
 * la instantánea más cercana) y, si esa página no trae imagen, el CDX con un timestamp
 * concreto, que es lo que hace el visor original.
 */
async function downloadStrip(date: string): Promise<Omit<Comic, 'offset' | 'total' | 'title'>> {
  const pageUrl = `https://dilbert.com/strip/${date}`

  try {
    const html = await fetchText(`https://web.archive.org/web/2018/${pageUrl}`, 'text/html')
    const image = imageOf(html)
    if (image) return { date, strip: pageUrl, image, imageKey: hash(image) }
  } catch {
    /* se prueba el camino del CDX */
  }

  const cdx = await fetchText(
    `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(pageUrl)}` +
      '&fl=timestamp&filter=statuscode:^2&limit=-1&to=20230312',
    'text/plain',
  )
  const stamps = cdx.split('\n').map((line) => line.trim()).filter(Boolean)
  const stamp = stamps[stamps.length - 1]

  if (stamp) {
    const html = await fetchText(`https://web.archive.org/web/${stamp}/${pageUrl}`, 'text/html')
    const image = imageOf(html)
    if (image) return { date, strip: pageUrl, image, imageKey: hash(image) }
  }

  throw new Error(`no hay tira archivada para ${date}`)
}

/** Una fecha del archivo con su imagen; cacheada en SQLite 30 días. */
async function resolveDate(db: Db, date: string): Promise<Omit<Comic, 'offset' | 'total' | 'title'>> {
  const key = `comic:strip:${date}`
  const result = await getOrFetch(db, key, COMIC_STRIP_TTL_MS, () => downloadStrip(date), 'archive')
  return result.value
}

/**
 * La tira que toca hoy. Si la fecha exacta no tiene viñeta (el archivo tiene huecos), se
 * busca el día más cercano dentro de la misma semana antes de darse por vencido.
 */
async function resolveWithFallback(
  db: Db,
  start: { date: string; offset: number },
): Promise<{ strip: Awaited<ReturnType<typeof resolveDate>>; offset: number }> {
  let lastError: unknown = null

  for (const step of [0, 1, -1, 2, -2, 3, -3, 7, -7]) {
    const offset = modulo(start.offset + step, TOTAL)
    const date = isoFromDayNumber(dayNumber(COMIC_FIRST) + offset)
    try {
      const strip = await resolveDate(db, date)
      return { strip, offset }
    } catch (error) {
      lastError = error
    }
  }

  throw lastError instanceof Error ? lastError : new Error('sin tiras en el archivo')
}

/** Viñeta de ejemplo para las capturas del repositorio (`DASH_MOCK=1`). */
function mockComic(offset: number): Comic {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="520" viewBox="0 0 1200 520">
  <rect width="1200" height="520" fill="#f4f1e8"/>
  <g fill="none" stroke="#20242c" stroke-width="5">
    <rect x="8" y="8" width="388" height="504"/><rect x="404" y="8" width="388" height="504"/>
    <rect x="800" y="8" width="392" height="504"/>
  </g>
  <g fill="#20242c" font-family="Helvetica, Arial, sans-serif" font-size="34">
    <text x="40" y="90">Viñeta de ejemplo</text>
    <text x="436" y="90">del archivo</text>
    <text x="832" y="90">de Dilbert</text>
  </g>
  <g fill="#7d8798"><circle cx="120" cy="300" r="46"/><circle cx="260" cy="312" r="34"/>
  <circle cx="520" cy="300" r="46"/><circle cx="660" cy="312" r="34"/>
  <circle cx="920" cy="300" r="46"/><circle cx="1060" cy="312" r="34"/></g>
</svg>`
  const image = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
  return {
    date: isoFromDayNumber(dayNumber(COMIC_FIRST) + offset),
    offset,
    total: TOTAL,
    title: 'Viñeta de ejemplo',
    strip: null,
    image,
    imageKey: hash(image),
  }
}

export async function getComic(db: Db, options: { refresh?: boolean } = {}): Promise<ComicSnapshot> {
  const anchor = getComicAnchor(db)
  const { date, offset } = stripDayFor(todayIso(), anchor)
  const expires = new Date(Date.now() + COMIC_TTL_MS).toISOString()

  if (options.refresh) {
    // Al refrescar se olvida la resolución de ESTA fecha (las tiras ya resueltas no se tocan).
    db.prepare('DELETE FROM cache WHERE key = ?').run(`comic:strip:${date}`)
  }

  if (isMock()) {
    return {
      comic: mockComic(offset),
      reason: null,
      meta: {
        source: 'mock',
        cached: false,
        stale: false,
        fetchedAt: new Date().toISOString(),
        expiresAt: expires,
        ttlSeconds: Math.round(COMIC_TTL_MS / 1000),
      },
    }
  }

  try {
    const { strip, offset: realOffset } = await resolveWithFallback(db, { date, offset })
    return {
      comic: {
        ...strip,
        offset: realOffset,
        total: TOTAL,
        title: `Dilbert · ${prettyDate(strip.date)}`,
      },
      reason: null,
      meta: {
        source: 'archive',
        cached: false,
        stale: false,
        fetchedAt: new Date().toISOString(),
        expiresAt: expires,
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
        source: 'archive',
        cached: false,
        stale: false,
        fetchedAt: new Date().toISOString(),
        expiresAt: expires,
        ttlSeconds: Math.round(COMIC_TTL_MS / 1000),
      },
    }
  }
}

/** Bytes de la imagen de la viñeta (el servidor la reenvía: el kiosco no habla con terceros). */
const imageCache = new Map<string, { body: Buffer; type: string; at: number }>()
const IMAGE_TTL_MS = 6 * 60 * 60 * 1000
const IMAGE_CACHE_MAX = 8

export async function getComicImage(comic: Comic): Promise<{ body: Buffer; type: string } | null> {
  const cached = imageCache.get(comic.imageKey)
  if (cached && Date.now() - cached.at < IMAGE_TTL_MS) return cached

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), COMIC_ARCHIVE_TIMEOUT_MS)

  try {
    const response = await fetch(comic.image, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'user-agent': UA, accept: 'image/*' },
    })

    if (!response.ok) throw new Error(`HTTP ${response.status}`)

    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.byteLength > COMIC_IMAGE_MAX_BYTES) throw new Error('la imagen es demasiado grande')

    const type = response.headers.get('content-type') ?? 'image/gif'
    const entry = { body: buffer, type, at: Date.now() }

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

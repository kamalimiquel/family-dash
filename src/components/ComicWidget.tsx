import { useEffect, useState } from 'react'
import type { ComicState } from '../hooks/useComic'

/** Motivos de «no hay viñeta» explicados para la familia. */
const REASON_TEXT: Record<string, string> = {
  comic_unavailable: 'No puedo leer la viñeta de hoy',
  comic_image_unavailable: 'La viñeta no ha llegado',
}

const imageUrl = (key: string): string => `/api/comic/image?v=${encodeURIComponent(key)}`

/** La fecha de la tira, en corto: «16 abr 1989» (son tiras de archivo, el año importa). */
const dateText = (iso: string | null): string => {
  if (!iso) return ''
  const [year, month, day] = iso.split('-').map(Number)
  if (!year || !month || !day) return ''
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/**
 * La viñeta del día (el feed que diga el dispositivo: Dilbert por defecto).
 *
 * En la tarjeta se enseña entera y sin deformar; al tocarla se abre **a toda la
 * anchura de la pantalla**, encima del panel y sin salir de la aplicación —que en un
 * kiosco es la diferencia entre poder volver solo o quedarse atrapado—. La relación
 * de aspecto se mantiene siempre: el ancho lo manda la pantalla y el alto sale de la
 * propia imagen (`height: auto`), con `max-height` como red para tiras muy altas.
 */
export function ComicWidget({ state }: { state: ComicState }) {
  // El visor recuerda QUÉ viñeta se abrió: si llega la de mañana, se cierra solo
  // (mejor eso que enseñar la de ayer ampliada), y no hace falta un efecto.
  const [openKey, setOpenKey] = useState<string | null>(null)
  const comic = state.data?.comic ?? null
  const reason = state.data?.reason ?? null
  const open = openKey !== null && openKey === comic?.imageKey
  const setOpen = (value: boolean) => setOpenKey(value ? (comic?.imageKey ?? null) : null)

  useEffect(() => {
    if (!open) return

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenKey(null)
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const hint = reason
    ? (REASON_TEXT[reason.error] ?? reason.message)
    : state.error
      ? 'sin conexión con el servidor'
      : state.loading
        ? 'buscando la viñeta…'
        : null

  const openViewer = () => {
    if (!comic) return
    setOpenKey(comic.imageKey)
  }

  return (
    <>
      <div
        className="widget widget--comic"
        role="button"
        tabIndex={comic ? 0 : -1}
        aria-label={comic ? 'Ver la viñeta a toda la pantalla' : 'Viñeta no disponible'}
        data-disabled={comic ? undefined : 'true'}
        onClick={openViewer}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            openViewer()
          }
        }}
      >
        <header className="comic__head card-head">
          <h2 className="comic__title card-title">Viñeta</h2>
          <span className="comic__date">{comic ? dateText(comic.date) : '—'}</span>
        </header>

        {comic ? (
          <div className="comic__body">
            <img
              className="comic__img"
              src={imageUrl(comic.imageKey)}
              alt={comic.title || 'La viñeta del día'}
              draggable={false}
            />
          </div>
        ) : (
          <p className="comic__empty card-empty">{hint ?? 'sin viñeta'}</p>
        )}
      </div>

      {open && comic && (
        <div
          className="viewer viewer--comic"
          role="dialog"
          aria-modal="true"
          aria-label={comic.title || 'La viñeta del día'}
          onClick={() => setOpen(false)}
        >
          <div className="viewer__bar">
            <span className="viewer__name">{comic.title || 'La viñeta del día'}</span>
            <span className="viewer__close">Cerrar</span>
          </div>

          <img
            className="viewer__comic"
            src={imageUrl(comic.imageKey)}
            alt={comic.title || 'La viñeta del día'}
            draggable={false}
          />

          <p className="viewer__hint">Toca fuera para cerrar</p>
        </div>
      )}
    </>
  )
}

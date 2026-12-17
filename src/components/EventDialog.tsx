import type { CalendarEvent } from '../lib/types'
import { formatDayLabel, horarioDeEvento } from '../lib/time'
import { htmlSeguro } from '../lib/html'

/**
 * La ventana con el detalle de una cita.
 *
 * Se abre al tocar un evento de la agenda y queda **por encima de todo** (fondo oscurecido,
 * `position: fixed`): en una pantalla táctil no hay ventanas flotantes, así que «primer plano»
 * es esto. Se cierra tocando fuera de la tarjeta o con la ✕; no hace falta botón de volver.
 */
export function EventDialog({ event, onClose }: { event: CalendarEvent; onClose: () => void }) {
  return (
    <div
      className="evento-fondo"
      role="dialog"
      aria-modal="true"
      aria-label={event.title}
      onClick={onClose}
    >
      <article className="evento" onClick={(evento) => evento.stopPropagation()}>
        <header className="evento__head">
          <span className="evento__when">
            {formatDayLabel(event.day)} · {horarioDeEvento(event)}
          </span>
          <button type="button" className="evento__close" onClick={onClose} aria-label="Cerrar">
            ✕
          </button>
        </header>

        {/* El texto de Google puede traer <em>, <b>, <br>…: se pinta, saneado. */}
        <h3 className="evento__title" dangerouslySetInnerHTML={{ __html: htmlSeguro(event.title) }} />

        {event.location && (
          <p className="evento__where" dangerouslySetInnerHTML={{ __html: htmlSeguro(event.location) }} />
        )}
        {event.description && (
          <p className="evento__notes" dangerouslySetInnerHTML={{ __html: htmlSeguro(event.description) }} />
        )}

        <footer className="evento__foot">
          {/* «primary» y las direcciones @group.calendar.google.com son nombres técnicos:
              no se enseñan. Solo un nombre de verdad (p. ej. «Familiar»). */}
          <span className="evento__calendar">
            {event.calendar && event.calendar !== 'primary' && !event.calendar.includes('@')
              ? event.calendar
              : ''}
          </span>
          <span className="evento__hint">toca fuera para cerrar</span>
        </footer>
      </article>
    </div>
  )
}

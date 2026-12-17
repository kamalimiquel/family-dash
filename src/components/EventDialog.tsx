import type { CalendarEvent } from '../lib/types'
import { formatDayLabel, horarioDeEvento } from '../lib/time'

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

        <h3 className="evento__title">{event.title}</h3>

        {event.location && <p className="evento__where">{event.location}</p>}
        {event.description && <p className="evento__notes">{event.description}</p>}

        <footer className="evento__foot">
          {/* «primary» es el nombre técnico del calendario de Google: no se enseña. */}
          <span className="evento__calendar">
            {event.calendar && event.calendar !== 'primary' ? event.calendar : ''}
          </span>
          <span className="evento__hint">toca fuera para cerrar</span>
        </footer>
      </article>
    </div>
  )
}

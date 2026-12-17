import { useRef, useState } from 'react'
import type { AgendaState } from '../hooks/useAgenda'
import { LOCALE } from '../config'
import type { CalendarEvent } from '../lib/types'
import { formatDayLabel, formatTimeShort, horarioDeEvento, toDayId } from '../lib/time'
import { htmlSeguro } from '../lib/html'
import { EventDialog } from './EventDialog'

/** Cuánto tiene que moverse el dedo para que cuente como gesto y no como un roce. */
const DESLIZAMIENTO_MINIMO = 36

/** Motivos de "todavía no hay datos" explicados para la familia. */
const REASON_TEXT: Record<string, string> = {
  google_not_configured: 'Falta conectar la app de Google',
  google_not_connected: 'Conecta tu cuenta de Google para ver la agenda',
  invalid_grant: 'La autorización caducó: hay que volver a conectar la cuenta',
}

/** «20 oct – 26 oct», para saber qué semana se está viendo cuando no es la de hoy. */
function rangoDeLaSemana(offset: number): string {
  const desde = new Date()
  desde.setDate(desde.getDate() + offset * 7)
  const hasta = new Date(desde)
  hasta.setDate(hasta.getDate() + 6)

  const formato = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' })
  return `${formato.format(desde)} – ${formato.format(hasta)}`
}

/**
 * Los **siete días** de la semana que se está viendo, empiece hoy o no. La agenda enseña la
 * semana entera aunque no haya nada apuntado: saber que el jueves está libre también es
 * información, y una lista que cambia de largo según lo que haya se lee peor.
 */
function diasDeLaSemana(offset: number): string[] {
  const dos = (n: number) => String(n).padStart(2, '0')
  const dias: string[] = []
  for (let i = 0; i < 7; i++) {
    const dia = new Date()
    dia.setDate(dia.getDate() + offset * 7 + i)
    dias.push(`${dia.getFullYear()}-${dos(dia.getMonth() + 1)}-${dos(dia.getDate())}`)
  }
  return dias
}

/**
 * Widget 3: la agenda de la semana.
 *
 * Se pasa de semana deslizando el dedo por encima: **a la izquierda, la siguiente; a la
 * derecha, la anterior** (el mismo sentido que los titulares). Mientras no sea la semana de
 * hoy, la cabecera lo dice y aparece un botón para volver.
 *
 * **Siempre están los siete días.** Los que no tienen citas se quedan, con un «sin citas» en
 * gris. Tocar una cita abre su detalle en primer plano (`EventDialog`).
 *
 * El gesto se queda con el puntero al soltar, así que sigue contando aunque el dedo acabe
 * fuera de la tarjeta. Con `touch-action: pan-y` el desplazamiento vertical de dentro se lo
 * sigue llevando el navegador: nosotros solo nos quedamos el horizontal.
 */
export function CalendarWidget({ state }: { state: AgendaState }) {
  const { events, status, reason, loading, error, receivedAt, refresh, weekOffset, moveWeek, goToday } = state

  // «Hoy» sale de la fecha de la última respuesta de la agenda (que ya es un Date), no de un
  // `new Date()` en pleno render: es puro y, como la agenda se refresca cada dos minutos, el
  // tinte cambia solo al pasar la medianoche.
  const hoy = receivedAt ? toDayId(receivedAt) : ''
  const dias = diasDeLaSemana(weekOffset)
  const porDia = new Map<string, CalendarEvent[]>()
  for (const event of events) {
    const lista = porDia.get(event.day)
    if (lista) lista.push(event)
    else porDia.set(event.day, [event])
  }

  const [abierto, setAbierto] = useState<CalendarEvent | null>(null)

  const hint = reason
    ? (REASON_TEXT[reason.error] ?? reason.message)
    : error
      ? 'sin conexión con el servidor'
      : loading && events.length === 0
        ? 'consultando…'
        : null

  const stale = [reason?.error, error].some(Boolean)

  // Última posición del dedo al empezar: el gesto se decide al soltar. Va en un `ref` y no
  // en una variable normal porque cualquier repintado (la agenda se refresca sola cada dos
  // minutos) la borraría y el deslizamiento se perdería a medias.
  const desde = useRef<{ x: number; y: number } | null>(null)

  return (
    <section
      className="widget widget--calendar"
      aria-label="Agenda familiar"
      onPointerDown={(evento) => {
        desde.current = { x: evento.clientX, y: evento.clientY }
      }}
      onPointerUp={(evento) => {
        const inicio = desde.current
        desde.current = null
        if (!inicio) return

        const dx = evento.clientX - inicio.x
        const dy = evento.clientY - inicio.y
        // Solo cuenta si el dedo va claramente en horizontal: un roce al pasar la mano por
        // delante no debe cambiar de semana.
        if (Math.abs(dx) < DESLIZAMIENTO_MINIMO || Math.abs(dx) < Math.abs(dy)) return

        // Como se pidió: a la izquierda, la semana siguiente; a la derecha, la anterior.
        moveWeek(dx < 0 ? 1 : -1)
      }}
      onPointerCancel={() => {
        desde.current = null
      }}
    >
      <header className="calendar__head card-head">
        <h2 className="calendar__title card-title">Agenda</h2>
        <div className="calendar__actions">
          {weekOffset !== 0 && (
            <>
              <span className="calendar__week card-meta">{rangoDeLaSemana(weekOffset)}</span>
              <button type="button" className="calendar__today" onClick={goToday}>
                Hoy
              </button>
            </>
          )}
          {status?.email && (
            <span className="calendar__account card-meta" title={status.email}>
              {status.email.split('@')[0]}
            </span>
          )}
          <button
            type="button"
            className="calendar__refresh"
            onClick={refresh}
            aria-label="Actualizar el calendario y las tareas"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M20 11a8 8 0 1 0 -2.6 5.9M20 5.5V11h-5.5" />
            </svg>
          </button>
        </div>
      </header>

      {hint && <p className="calendar__hint card-hint">{hint}</p>}

      <ul className="calendar__days">
        {dias.map((dia) => {
          const delDia = porDia.get(dia) ?? []
          const esHoy = dia === hoy
          return (
            <li
              className={`calendar__day-group${esHoy ? ' calendar__day-group--hoy' : ''}`}
              key={dia}
            >
              <span className="calendar__day">{formatDayLabel(dia)}</span>
              {delDia.length === 0 ? (
                <span className="calendar__vacio">sin citas</span>
              ) : (
                <ul className="calendar__events">
                  {delDia.map((event) => (
                    <li className="calendar__event" key={event.id}>
                      <button
                        type="button"
                        className="calendar__evento"
                        onClick={() => setAbierto(event)}
                      >
                        <span className="calendar__time">{horarioDeEvento(event)}</span>
                        <span className="calendar__what">
                          {/* Google deja escribir etiquetas básicas en el evento: se pintan. */}
                          <span
                            className="calendar__event-title"
                            dangerouslySetInnerHTML={{ __html: htmlSeguro(event.title) }}
                          />
                          {event.location && (
                            <span
                              className="calendar__where"
                              dangerouslySetInnerHTML={{ __html: htmlSeguro(event.location) }}
                            />
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>

      <footer className={`calendar__foot card-foot${stale ? ' card-foot--warn' : ''}`}>
        <span className="calendar__status">
          {receivedAt ? `actualizado a las ${formatTimeShort(receivedAt)}` : '—'}
        </span>
        {events.length > 0 && (
          <span className="calendar__counts">
            {events.length} evento{events.length === 1 ? '' : 's'}
          </span>
        )}
      </footer>

      {abierto && <EventDialog event={abierto} onClose={() => setAbierto(null)} />}
    </section>
  )
}

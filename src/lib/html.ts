/**
 * El HTML «ligero» que se escribe en Google Calendar, convertido en algo que React pueda pintar.
 *
 * Google permite un puñado de etiquetas en la descripción de un evento (`<b>`, `<em>`, `<a>`,
 * `<br>`…) y llegan tal cual: sin esto se leen los `<em>` y los `<a href=…>` en la pantalla.
 *
 * Se analiza con el `DOMParser` (no interpreta nada mientras lo hace), se deja solo una lista
 * blanca de etiquetas **sin atributos** —nada de enlaces, estilos ni manejadores— y todo lo demás
 * se devuelve como texto escapado. Lo que no se entiende se ve; lo que no está permitido, no se
 * ejecuta. Los enlaces se quedan como su texto: en una pantalla de kiosco no hay a dónde ir.
 */
const PERMITIDAS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'BR'])

const escapar = (texto: string): string =>
  texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function htmlSeguro(texto: string | null | undefined): string {
  if (!texto) return ''
  // Sin nada que parezca una etiqueta no hace falta analizar el HTML.
  if (!/[<&]/.test(texto)) return escapar(texto)

  const doc = new DOMParser().parseFromString(texto, 'text/html')
  const salida: string[] = []

  const recorrer = (nodo: Node): void => {
    for (const hijo of Array.from(nodo.childNodes)) {
      if (hijo.nodeType === Node.TEXT_NODE) {
        salida.push(escapar(hijo.textContent ?? ''))
        continue
      }
      if (hijo.nodeType !== Node.ELEMENT_NODE) continue

      const elemento = hijo as Element
      const nombre = elemento.tagName.toUpperCase()

      if (nombre === 'BR') {
        salida.push('<br>')
        continue
      }
      if (PERMITIDAS.has(nombre)) {
        const etiqueta = nombre.toLowerCase()
        salida.push(`<${etiqueta}>`)
        recorrer(elemento)
        salida.push(`</${etiqueta}>`)
        continue
      }
      // Etiqueta no permitida: se conserva su contenido (como texto o con sus etiquetas buenas).
      recorrer(elemento)
    }
  }

  recorrer(doc.body)
  return salida.join('')
}

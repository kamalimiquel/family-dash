/**
 * Tipos de la API del panel. Espejo de lo que devuelve `server/src`
 * (no se importan directamente: el backend es otro proyecto TS con NodeNext).
 */

export type IconKey =
  | 'clear'
  | 'clear-night'
  | 'mostly-clear'
  | 'mostly-clear-night'
  | 'partly-cloudy'
  | 'partly-cloudy-night'
  | 'overcast'
  | 'fog'
  | 'drizzle'
  | 'freezing-drizzle'
  | 'rain'
  | 'freezing-rain'
  | 'snow'
  | 'snow-grains'
  | 'showers'
  | 'snow-showers'
  | 'thunderstorm'
  | 'thunderstorm-hail'
  | 'unknown'

export interface Condition {
  code: number
  label: string
  icon: IconKey
}

export interface DailyForecast {
  date: string
  min: number | null
  max: number | null
  precipitationProbability: number | null
  condition: Condition
}

export interface WeatherSnapshot {
  place: { name: string; country?: string; latitude: number; longitude: number }
  timezone: string
  attribution: string
  current: {
    time: string
    temperature: number | null
    apparent: number | null
    humidity: number | null
    precipitation: number | null
    cloudCover: number | null
    pressure: number | null
    windSpeed: number | null
    windGusts: number | null
    windDirection: number | null
    windDirectionLabel: string | null
    isDay: boolean
    condition: Condition
  }
  today: {
    date: string
    min: number | null
    max: number | null
    sunrise: string | null
    sunset: string | null
    precipitationProbability: number | null
    windSpeedMax: number | null
    condition: Condition
  }
  daily: DailyForecast[]
  meta: {
    source: string
    cached: boolean
    stale: boolean
    fetchedAt: string
    expiresAt: string
    ttlSeconds: number
  }
}

/* --- agenda (Google Calendar y Tasks) ------------------------------------ */

export interface GoogleStatus {
  configured: boolean
  connected: boolean
  email: string | null
  scope: string | null
  mock: boolean
}

export interface CalendarEvent {
  id: string
  title: string
  start: string
  end: string | null
  allDay: boolean
  /** `YYYY-MM-DD` del día al que pertenece el evento. */
  day: string
  location: string | null
  /** Notas del evento; en la ventana de detalle es lo que se enseña debajo. */
  description: string | null
  calendar: string | null
}

export interface TaskItem {
  id: string
  title: string
  due: string | null
  list: string
  /** Id de la lista en Google: hace falta para marcarla como hecha. */
  listId: string
  notes: string | null
}

export interface CacheMeta {
  source: string
  cached: boolean
  stale: boolean
  fetchedAt: string
  expiresAt: string
  ttlSeconds: number
}

/** Motivo por el que no hay datos (falta configurar o autorizar Google). */
export interface AgendaReason {
  error: string
  message: string
}

export interface CalendarResponse {
  events: CalendarEvent[]
  /** Qué calendario se está enseñando (el configurado en el dispositivo). */
  selection?: { calendar: string }
  status: GoogleStatus
  reason: AgendaReason | null
  meta: CacheMeta | null
}

export interface TasksResponse {
  tasks: TaskItem[]
  lists: string[]
  /** Qué lista de tareas se está enseñando (vacío = todas). */
  selection?: { taskList: string }
  status: GoogleStatus
  reason: AgendaReason | null
  meta: CacheMeta | null
}

/* --- noticias (RSS) ------------------------------------------------------ */

export interface NewsItem {
  title: string
  link: string | null
  /** ISO 8601, o `null` si el feed no traía fecha. */
  date: string | null
}

export interface NewsFeed {
  name: string
  url: string
  items: NewsItem[]
  /** Motivo por el que esta fuente no trajo nada (las demás siguen). */
  error: string | null
  stale: boolean
  cached: boolean
}

export interface NewsResponse {
  feeds: NewsFeed[]
  meta: CacheMeta
}

/* --- dónde está la familia ---------------------------------------------- */

export interface LocationPerson {
  name: string
  address: string | null
  latitude: number
  longitude: number
  /** ISO 8601 de cuándo se supo esa posición. */
  updatedAt: string
  accuracy: number | null
  battery: number | null
  charging: boolean | null
}

/** Dónde está casa: el punto de referencia del mapa (ajuste del dispositivo). */
export interface HomePlace {
  label: string
  latitude: number
  longitude: number
}

export interface LocationsResponse {
  people: LocationPerson[]
  /** Dónde está casa, si está configurada; el mapa encuadra casa + gente. */
  home: HomePlace | null
  /** Por qué no hay ubicaciones (falta conectar la fuente de datos). */
  reason: AgendaReason | null
  meta: CacheMeta | null
}

/* --- el radar de Meteocat (desplegable del tiempo) ---------------------- */

export interface RadarFrame {
  /** ISO 8601 de la imagen de radar. */
  imageAt: string | null
  /** Prefijo de las teselas del radar: el navegador añade /{z}/000/000/{x}/000/000/{y}.png */
  tiles: { radar: string } | null
  /** Trozos de la ruta de las teselas (año, mes, día, hora, minuto). */
  path: { year: string; month: string; day: string; hour: string; minute: string } | null
  /** Rectángulo que se enseña (Cataluña). */
  view: { south: number; west: number; north: number; east: number }
  /** El mismo radar encuadrado en la localidad: el de la tarjeta en reposo. */
  viewCiudad: { south: number; west: number; north: number; east: number }
  credit: string
  reason: AgendaReason | null
  meta: CacheMeta | null
}

/* --- los agentes de Hermes (el cuarto) ---------------------------------- */

export type AgentState = 'working' | 'waiting' | 'sleeping'

export interface AgentInfo {
  agentId: string
  displayName: string
  /** Color con el que se le pinta la peana y la etiqueta en el cuarto. */
  color: string
  state: AgentState
  since: string
  detail: string | null
  /** Cuántas sesiones de Hermes tiene despiertas esta máquina. */
  sessions: number
  /** ISO 8601 de la última señal recibida (evento o latido), o null si nunca avisó. */
  lastSeen?: string | null
}

export interface AgentsResponse {
  agents: AgentInfo[]
  /** Cuántos navegadores están escuchando el SSE. */
  listeners: number
}

/* --- PDF (el menú que se deja en la carpeta compartida) ------------------ */

export interface PdfDocument {
  file: string
  pages: number
  bytes: number
  modifiedAt: string
  version: string
  /** Ancho/alto de la página: la miniatura se coloca sin deformarla. */
  aspect: number
}

export interface PdfResponse {
  document: PdfDocument | null
  /** Por qué no hay PDF (carpeta sin montar, sin ficheros…). */
  reason: AgendaReason | null
  meta: { source: string; fetchedAt: string; ttlSeconds: number }
}

/* --- la viñeta del día --------------------------------------------------- */

export interface Comic {
  /** Día del archivo, en ISO (YYYY-MM-DD). */
  date: string
  /** Puesto en la rotación diaria: 0 = la tira del 1989-04-16. */
  offset: number
  /** Cuántas tiras tiene el archivo entero. */
  total: number
  title: string
  /** Página de la viñeta en el archivo. */
  strip: string | null
  /** URL absoluta de la imagen en el origen (el panel usa `/api/comic/image`). */
  image: string
  imageKey: string
}

export interface ComicResponse {
  comic: Comic | null
  reason: AgendaReason | null
  meta: { source: string; fetchedAt: string; expiresAt: string; ttlSeconds: number; stale: boolean }
}


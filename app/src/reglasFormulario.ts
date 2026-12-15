// =====================================================================
// Las reglas del formulario
//
// Aparte de la pantalla y sin importar nada, por lo mismo que
// radio.ts: son las reglas que deciden si una visita se puede cerrar,
// y hay que poder probarlas sin levantar React Native.
//
// Dos cosas viven aqui: cuando se muestra una pregunta condicional, y
// cuando una respuesta cuenta como contestada.
// =====================================================================

export type TipoPregunta =
  | 'texto' | 'numero' | 'booleano' | 'opcion_unica' | 'opcion_multiple'
  | 'fecha' | 'foto' | 'precio_sku' | 'existencia_sku'
  | 'firma' | 'codigo_barras' | 'venta'

export type Operador =
  | 'igual' | 'distinto' | 'mayor' | 'menor' | 'contiene' | 'vacio' | 'no_vacio'

export type Condicion = {
  depende_de_id: string
  operador: Operador
  valor: unknown
}

export type Opcion = { id: string; orden: number; texto: string }

export type Pregunta = {
  id: string
  orden: number
  texto: string
  tipo: TipoPregunta
  obligatoria: boolean
  config: Record<string, unknown>
  opcion_pregunta: Opcion[]
  condicion_pregunta: Condicion[]
}

/**
 * El valor de una respuesta en el telefono. Para las preguntas por SKU
 * es un mapa de sku a valor, porque la base guarda una sola fila por
 * pregunta —unique (visita_id, pregunta_id)— y los SKU de un cliente
 * cambian con el tiempo.
 */
export type Valor =
  | string | number | boolean | null
  | string[]                            // opcion_multiple
  | Record<string, number | boolean>    // precio_sku / existencia_sku

export type Respuestas = Record<string, Valor>

/**
 * Un renglon de un ticket: que SKU y cuantas piezas.
 *
 * El precio es opcional porque no todos los clientes lo piden —el
 * control de Cuervo no lleva precios, solo botellas— y cuando se pide
 * se prellena con el sugerido del catalogo y el promotor lo corrige.
 */
export type RenglonVenta = {
  sku_id: string
  cantidad: number
  precio_unitario?: number | null
}

/**
 * Un ticket capturado en el telefono.
 *
 * El objeto es el TICKET, no la venta suelta: un cliente que se lleva
 * dos botellas genera un papel, no dos. Si cada producto pidiera su
 * foto, el promotor fotografiaria el mismo ticket dos veces y nadie
 * podria distinguir dos ventas de una capturada dos veces.
 *
 * id_local lo genera el telefono para que un reintento no duplique el
 * ticket, igual que visita.id_local. Tambien es por donde la foto lo
 * encuentra cuando sube, que es despues.
 */
export type TicketLocal = {
  id_local: string
  folio?: string | null
  capturada_en: string
  renglones: RenglonVenta[]
}

/** Cuantas piezas lleva un ticket, sumando sus renglones. */
export const piezasDe = (t: TicketLocal) =>
  t.renglones.reduce((suma, r) => suma + (Number(r.cantidad) || 0), 0)

const vacio = (v: Valor | undefined) =>
  v === undefined || v === null || v === '' ||
  (Array.isArray(v) && v.length === 0) ||
  (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0)

/** Compara como lo haria una persona: "3" y 3 son lo mismo. */
function iguales(a: unknown, b: unknown) {
  if (a === b) return true
  if (a == null || b == null) return false
  return String(a) === String(b)
}

function cumpleUna(c: Condicion, respuestas: Respuestas): boolean {
  const v = respuestas[c.depende_de_id]
  switch (c.operador) {
    case 'vacio':    return vacio(v)
    case 'no_vacio': return !vacio(v)
    case 'igual':
      // En opcion_multiple "igual" quiere decir que esa opcion esta
      // entre las elegidas: es lo que espera quien arma el formulario.
      if (Array.isArray(v)) return v.some(x => iguales(x, c.valor))
      return iguales(v, c.valor)
    case 'distinto':
      if (Array.isArray(v)) return !v.some(x => iguales(x, c.valor))
      return !iguales(v, c.valor)
    case 'mayor':  return Number(v) > Number(c.valor)
    case 'menor':  return Number(v) < Number(c.valor)
    case 'contiene':
      if (Array.isArray(v)) return v.some(x => iguales(x, c.valor))
      return String(v ?? '').toLowerCase().includes(String(c.valor ?? '').toLowerCase())
    default: return true
  }
}

/**
 * Si la pregunta se muestra. Varias condiciones se exigen todas: la
 * pregunta aparece cuando se cumplen todas, no cuando se cumple
 * alguna. Es lo que espera quien las captura una por una.
 */
export function seMuestra(p: Pregunta, respuestas: Respuestas): boolean {
  const cs = p.condicion_pregunta ?? []
  if (cs.length === 0) return true
  return cs.every(c => cumpleUna(c, respuestas))
}

/**
 * Si una pregunta visible y obligatoria ya quedo contestada. Las de
 * por SKU piden todos los SKU de la lista: media tabla llena no es una
 * auditoria, y es el error mas facil de cometer con el telefono en una
 * mano.
 */
export function contestada(
  p: Pregunta, valor: Valor | undefined, skus: string[],
  fotos: Record<string, number> = {},
  tickets = 0,
): boolean {
  // Un dia sin ventas ES un dato, no un formulario a medias. Se
  // contesta de dos maneras: capturando tickets, o diciendo
  // expresamente que no hubo. Sin ese "no hubo" explicito,
  // 'obligatoria' no podria significar nada en este tipo: no habria
  // forma de distinguir un dia flojo de un promotor que no abrio la
  // pantalla.
  if (p.tipo === 'venta') return tickets > 0 || valor === false

  // Las fotos no viven en respuesta sino en evidencia, cada una su
  // propio renglon: una pregunta de foto puede llevar varias. Lo que
  // cuenta aqui es si ya hay al menos una, tomada o subida.
  if (p.tipo === 'foto') return (fotos[p.id] ?? 0) > 0

  if (p.tipo === 'precio_sku' || p.tipo === 'existencia_sku') {
    if (skus.length === 0) return true          // cliente sin catalogo
    const m = (valor ?? {}) as Record<string, unknown>
    return skus.every(id => m[id] !== undefined && m[id] !== null && m[id] !== '')
  }
  // Un "no" es una respuesta; false no es vacio.
  if (typeof valor === 'boolean') return true
  return !vacio(valor)
}

/** Las que faltan para poder cerrar la visita. */
export function pendientes(
  preguntas: Pregunta[], respuestas: Respuestas, skus: string[],
  fotos: Record<string, number> = {},
  tickets = 0,
): Pregunta[] {
  return preguntas.filter(p =>
    p.obligatoria && seMuestra(p, respuestas) &&
    !contestada(p, respuestas[p.id], skus, fotos, tickets))
}

/** Lo que va a cada columna de la tabla respuesta, segun el tipo. */
export function filaDeRespuesta(p: Pregunta, valor: Valor) {
  const base = {
    pregunta_id: p.id,
    valor_texto: null as string | null,
    valor_numero: null as number | null,
    valor_bool: null as boolean | null,
    valor_fecha: null as string | null,
    valor_opcion: null as unknown,
  }
  switch (p.tipo) {
    case 'booleano':
      return { ...base, valor_bool: valor as boolean }
    case 'numero':
      return { ...base, valor_numero: Number(valor) }
    case 'fecha':
      return { ...base, valor_fecha: valor as string }
    case 'opcion_unica':
      // Se guarda como lista de uno para que la consola lea igual las
      // de una y las de varias.
      return { ...base, valor_opcion: valor == null ? null : [valor] }
    case 'opcion_multiple':
      return { ...base, valor_opcion: valor }
    case 'precio_sku':
    case 'existencia_sku':
      return { ...base, valor_opcion: valor }
    case 'venta':
      // Los tickets viven en sus propias tablas; aqui solo queda la
      // marca de que la pregunta se contesto. false es "no hubo
      // ventas" dicho a proposito, y nulo es que no se contesto.
      return { ...base, valor_bool: valor == null ? null : valor === true }
    default:
      return { ...base, valor_texto: valor == null ? null : String(valor) }
  }
}

// ---------------------------------------------------------------------
// La firma
//
// Vive aqui y no en la pantalla que la dibuja porque la escriben dos
// programas distintos —la aplicacion nativa y la web— y la lee un
// tercero, el portal. Si cada uno tuviera su propio formato, una
// firma capturada en iPhone se veria rota en la oficina y nadie
// sabria de que lado estuvo el error.
//
// Se guarda como TRAZOS, no como imagen. Una firma son lineas, y
// guardarla como foto costaria unos 100 KB, una subida mas y una ruta
// en el bucket; como texto son dos o tres kilobytes que viajan con
// las respuestas que ya se mandan. Ademas se dibuja nitida a
// cualquier tamaño, que una imagen de 320 px no hace.
//
// El formato lleva el tamaño del recuadro en el que se firmo, porque
// sin el no se puede reconstruir la proporcion en la oficina.
// ---------------------------------------------------------------------

export type FirmaGuardada = {
  w: number
  h: number
  /** Un elemento por trazo, en formato de ruta SVG. */
  t: string[]
}

/** Lo que se guarda en la respuesta: texto, para que viaje como las demas. */
export function serializar(f2: FirmaGuardada) { return JSON.stringify(f2) }

export function leerFirma(valor: unknown): FirmaGuardada | null {
  if (typeof valor !== 'string' || valor === '') return null
  try {
    const o = JSON.parse(valor) as FirmaGuardada
    return Array.isArray(o?.t) && o.t.length > 0 ? o : null
  } catch { return null }
}

/**
 * Los tipos que la aplicacion todavia no sabe capturar. Vacio: ya se
 * capturan todos. Se deja la lista y no se borra el concepto porque
 * el dia que se agregue un tipo nuevo al editor, el telefono tiene
 * que poder decir "esta todavia no" en vez de pintar un hueco.
 */
export const SIN_SOPORTE: TipoPregunta[] = []
export const soportada = (t: TipoPregunta) => !SIN_SOPORTE.includes(t)

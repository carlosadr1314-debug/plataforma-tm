import type { Pregunta } from '../src/compartido/reglasFormulario'

export type Sku = { id: string; codigo: string; nombre: string; precio_sugerido: number | null }
export type FormularioGuardado = { preguntas: Pregunta[]; skus: Sku[] }

const op = (id: string, orden: number, texto: string) => ({ id, orden, texto })

const P = (
  id: string, orden: number, texto: string, tipo: Pregunta['tipo'],
  obligatoria = true, config: Record<string, unknown> = {},
  opciones: { id: string; orden: number; texto: string }[] = [],
  condiciones: Pregunta['condicion_pregunta'] = [],
): Pregunta => ({
  id, orden, texto, tipo, obligatoria, config,
  opcion_pregunta: opciones, condicion_pregunta: condiciones,
})

export const PREGUNTAS: Pregunta[] = [
  P('q1', 1, '¿Quién te atendió en la tienda?', 'texto', true, { bloque: 'Llegada' }),
  P('q2', 2, '¿Había promotor de la competencia?', 'booleano', true, { bloque: 'Llegada' }),
  P('q3', 3, '¿De qué marca?', 'texto', true, { bloque: 'Llegada' }, [],
    [{ depende_de_id: 'q2', operador: 'igual', valor: true }]),
  P('q4', 4, 'Foto del anaquel completo', 'foto', true, { bloque: 'Anaquel' }),
  P('q5', 5, 'Caras de frente', 'numero', true, { bloque: 'Anaquel' }),
  P('q6', 6, '¿Cómo está el acomodo?', 'opcion_unica', true, { bloque: 'Anaquel' },
    [op('o1', 1, 'Igual que el planograma'), op('o2', 2, 'Parecido'),
     op('o3', 3, 'Nada que ver')]),
  P('q7', 7, '¿Qué material POP hay puesto?', 'opcion_multiple', false, { bloque: 'Anaquel' },
    [op('m1', 1, 'Cenefa'), op('m2', 2, 'Colgante'), op('m3', 3, 'Exhibidor de piso'),
     op('m4', 4, 'Nada')]),
  P('q8', 8, 'Precio en góndola', 'precio_sku', true, { bloque: 'Precios' }),
  P('q9', 9, '¿Hay existencia?', 'existencia_sku', true, { bloque: 'Precios' }),
  P('q10', 10, 'Fecha de caducidad más próxima', 'fecha', false, { bloque: 'Precios' }),
  P('q11', 11, 'Código del producto en promoción', 'codigo_barras', false, { bloque: 'Cierre' }),
  P('q13', 13, 'Ventas del turno', 'venta', true, { bloque: 'Ventas' }),
  P('q12', 12, 'Firma de quien te atendió', 'firma', true, { bloque: 'Cierre' }),
]

export const SKUS: Sku[] = [
  { id: 's1', codigo: '7501001', nombre: 'Detergente multiusos botella 1 L aroma lavanda', precio_sugerido: 38.5 },
  { id: 's2', codigo: '7501002', nombre: 'Jabón en barra 150 g', precio_sugerido: 12 },
  { id: 's3', codigo: '7501003', nombre: 'Suavizante concentrado 800 ml', precio_sugerido: 45 },
]

export async function formularioGuardado(): Promise<FormularioGuardado | null> {
  return { preguntas: PREGUNTAS, skus: SKUS }
}
export async function bajarFormulario() {
  return { datos: { preguntas: PREGUNTAS, skus: SKUS }, error: '', desactivado: false }
}
export async function respuestasGuardadas() { return {} as Record<string, { valor: unknown }> }
export async function apuntarRespuestas() { /* nada */ }

// Los tickets, en memoria, como la cola de verdad.
let ventas: unknown[] = []
export async function ventasGuardadas() { return ventas as never[] }
export async function apuntarVentas(_id: string, t: unknown[]) { ventas = t }
// La cola de apuntes, en memoria. Se porta como la de verdad: apuntar
// guarda, pendientes devuelve lo guardado, y sincronizar NO la vacia,
// para que la prueba vea exactamente lo que pasa cuando no hay señal.
export const apuntados: Record<string, unknown>[] = []
const cola: Record<string, Record<string, unknown>> = {}
export async function apuntar(id: string, campos: Record<string, unknown>) {
  apuntados.push(campos)
  cola[id] = { ...(cola[id] ?? {}), ...campos }
  return cola
}
export async function pendientes() { return cola }

// Con ?rechaza=1 el servidor de mentiras dice que no: sirve para ver
// el aviso de "el servidor no aceptó" sin romper nada de verdad.
const rechazaTodo =
  typeof location !== 'undefined' && location.search.includes('rechaza=1')
export async function rechazados() {
  if (!rechazaTodo) return {}
  const r: Record<string, { campos: Record<string, unknown> }> = {}
  for (const [k, v] of Object.entries(cola)) r[k] = { campos: v }
  return r
}
// Con ?sincroniza=1 la cola SI se vacia, como cuando hay señal. Es el
// caso que rompia la pantalla: al vaciarse, repintar la ruta cruda
// —la de antes de sincronizar— borraba lo que el promotor acababa de
// hacer y lo regresaba a REGISTRAR LLEGADA.
const vaciaAlSincronizar =
  typeof location !== 'undefined' && location.search.includes('sincroniza=1')

export async function sincronizar() {
  if (!vaciaAlSincronizar) return 0
  // Con ?servidorSordo=1 la cola se vacia pero el servidor NO se
  // entera. Es imposible en la vida real, y justo por eso sirve: deja
  // la ventana abierta de par en par y comprueba que la pantalla
  // sostiene lo que el promotor hizo.
  const sordo = location.search.includes('servidorSordo=1')
  if (!sordo) {
    const { elServidorSeEntera } = await import('./falso-supabase')
    elServidorSeEntera(cola)
  }
  for (const k of Object.keys(cola)) delete cola[k]
  return 0
}
export async function guardarRuta() { /* nada */ }
export async function rutaGuardada() { return null }
export async function nombreGuardado() { return null }
export async function guardarNombre() { /* nada */ }

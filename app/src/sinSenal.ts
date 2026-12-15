import AsyncStorage from '@react-native-async-storage/async-storage'
import { supabase } from './supabase'
import { subirFotos, cuantasFotosFaltan } from './fotos'
import { filaDeRespuesta, type Pregunta, type Valor,
         type TicketLocal } from './reglasFormulario'

// =====================================================================
// Trabajar sin señal
//
// El promotor pierde la señal justo donde la necesita: adentro de la
// tienda, en una plaza, en un sotano. Si la aplicacion depende de la
// red para registrar una llegada, no sirve.
//
// Dos cosas viven aqui:
//
//   · La ruta del dia guardada. Se refresca cada vez que hay red, y
//     es lo que se pinta cuando no la hay. Sin esto, abrir la
//     aplicacion sin señal muestra una pantalla vacia y el promotor no
//     sabe ni a donde iba.
//
//   · Los cambios de visita que no han salido. Todo lo que el promotor
//     hace —llegar, cerrar, marcar no realizada— se escribe PRIMERO
//     aqui y se manda despues. Nunca al reves: si se mandara primero y
//     la red tarda doce segundos en fallar, el promotor se queda
//     mirando una rueda girar con el gerente esperandolo.
//
// Los cambios de una misma visita se funden en un solo registro, no se
// encolan uno tras otro. La tabla visita tiene una fila por itinerario
// y el upsert manda el estado final: llegada + cierre fundidos son una
// sola escritura, y reenviarla no hace daño.
// =====================================================================

const LLAVE_RUTA = 'tm.ruta'
const LLAVE_PENDIENTES = 'tm.visitas.pendientes'
const LLAVE_RESPUESTAS = 'tm.respuestas.pendientes'
// Lo capturado, aparte de lo que falta por mandar. Son dos cosas
// distintas y confundirlas fue un error caro: al sincronizar se vacia
// la lista de pendientes, y si la pantalla leyera de ahi, el
// formulario se veria vacio justo despues de guardarse bien.
const LLAVE_RESP_ESTADO = 'tm.respuestas.estado'
// Los tickets de venta. Mismo reparto que las respuestas: el estado
// es lo que el promotor capturo y sigue siendo cierto despues de
// mandarlo; los pendientes son lo que falta por salir.
const LLAVE_VENTAS_ESTADO = 'tm.ventas.estado'
const LLAVE_VENTAS = 'tm.ventas.pendientes'
const LLAVE_FORMULARIOS = 'tm.formularios'
const LLAVE_NOMBRE = 'tm.nombre'
// Lo que el servidor NO acepto. Ver abajo por que no se tira.
const LLAVE_RECHAZOS = 'tm.visitas.rechazadas'

export type CamposVisita = Record<string, unknown>
export type Pendientes = Record<string, CamposVisita>

/**
 * Una visita que el servidor rechazo por algo que no es falta de red.
 *
 * POR QUE SE GUARDA EN VEZ DE TIRARSE
 *
 * Antes, ante un error que no fuera de red, esto borraba el apunte y
 * sus respuestas y seguia adelante. El razonamiento era que
 * reintentar algo que el servidor va a rechazar siempre no lleva a
 * ningun lado, y eso es cierto. Lo que estaba mal era la conclusion.
 *
 * Paso de verdad: una columna obligatoria en la base, un valor nulo
 * mandado desde el navegador, y cada llegada que registraba el
 * promotor se tiraba a la basura con todo y formulario. En la oficina
 * la visita aparecia sin registro, en el telefono no quedaba rastro, y
 * nada —ni una linea, ni un aviso— decia que se habia perdido algo. El
 * promotor habria terminado su dia convencido de que todo salio.
 *
 * Un error permanente es un defecto nuestro, no del promotor. Lo que
 * el capturo se queda en el telefono hasta que alguien lo arregle, y
 * la pantalla lo dice. Se deja de reintentar para no castigar al
 * servidor, pero no se borra.
 */
export type Rechazo = {
  campos: CamposVisita
  respuestas: Record<string, RespuestaLocal> | null
  ventas?: TicketLocal[] | null
  error: string
  intentos: number
  cuando: string
}
export type Rechazos = Record<string, Rechazo>

// Cuantas veces se vuelve a intentar antes de dejarlo quieto. Mas de
// esto es insistir con algo que no va a cambiar solo.
//
// Ojo con lo rapido que se gasta: la pantalla sincroniza en cada
// guardado, asi que cinco intentos pueden irse en un minuto. Por eso
// existe reintentarRechazados(): cuando el defecto SI se corrige del
// lado del servidor, hay que poder volver a tocar la puerta sin
// esperar a que el promotor capture de nuevo lo que ya capturo.
const TOPE_INTENTOS = 5

/** Lo capturado de un formulario: pregunta -> tipo y valor. */
export type RespuestaLocal = { tipo: Pregunta['tipo']; valor: Valor }
export type RespuestasPorVisita = Record<string, Record<string, RespuestaLocal>>

/** Los tickets de cada visita, por itinerario. */
export type VentasPorVisita = Record<string, TicketLocal[]>

// AsyncStorage no es transaccional: la pantalla y el sincronizador
// escriben en la misma llave y se pisarian.
let fila: Promise<unknown> = Promise.resolve()
function enFila<T>(tarea: () => Promise<T>): Promise<T> {
  const r = fila.then(tarea, tarea)
  fila = r.catch(() => {})
  return r
}

async function leerJson<T>(llave: string, siNada: T): Promise<T> {
  try {
    const crudo = await AsyncStorage.getItem(llave)
    return crudo ? (JSON.parse(crudo) as T) : siNada
  } catch {
    return siNada
  }
}

async function guardarJson(llave: string, valor: unknown) {
  try { await AsyncStorage.setItem(llave, JSON.stringify(valor)) } catch { /* ni modo */ }
}

// ---------------------------------------------------------------------
// La ruta del dia
// ---------------------------------------------------------------------

export function guardarRuta(fecha: string, paradas: unknown[]) {
  return guardarJson(LLAVE_RUTA, { fecha, paradas, guardada_en: new Date().toISOString() })
}

/** Devuelve la ruta guardada solo si es la de hoy: una de ayer confunde más que ayuda. */
export async function rutaGuardada(fecha: string) {
  const r = await leerJson<{ fecha: string; paradas: unknown[]; guardada_en: string } | null>(
    LLAVE_RUTA, null)
  return r && r.fecha === fecha ? r : null
}

// ---------------------------------------------------------------------
// Los cambios que no han salido
// ---------------------------------------------------------------------

/**
 * Lo que el servidor rechazo y sigue guardado en el telefono. La ruta
 * lo enseña: que algo no se pueda entregar es una cosa, y que nadie se
 * entere es otra muy distinta.
 */
export function rechazados(): Promise<Rechazos> {
  return enFila(() => leerJson<Rechazos>(LLAVE_RECHAZOS, {}))
}

/**
 * Vuelve a poner en cero los intentos de lo apartado, para que la
 * proxima sincronizacion lo intente de nuevo.
 *
 * Se usa despues de corregir el defecto del servidor. Lo apartado
 * deja de reintentarse al quinto intento —y cinco se gastan en un
 * minuto— asi que sin esto una captura de hace dos dias se quedaria
 * en el telefono para siempre aunque la base ya la acepte.
 *
 * Devuelve cuantas quedaron listas para reintentar.
 */
export function reintentarRechazados(): Promise<number> {
  return enFila(async () => {
    const rechazos = await leerJson<Rechazos>(LLAVE_RECHAZOS, {})
    const llaves = Object.keys(rechazos)
    if (llaves.length === 0) return 0
    for (const k of llaves) rechazos[k] = { ...rechazos[k], intentos: 0 }
    await guardarJson(LLAVE_RECHAZOS, rechazos)
    return llaves.length
  })
}

export function pendientes(): Promise<Pendientes> {
  return enFila(() => leerJson<Pendientes>(LLAVE_PENDIENTES, {}))
}

/**
 * Apunta un cambio de visita. Se funde con lo que ya hubiera pendiente
 * de esa misma visita, de modo que lo guardado siempre es el estado
 * completo que hay que mandar.
 */
export function apuntar(itinerarioId: string, campos: CamposVisita): Promise<Pendientes> {
  return enFila(async () => {
    const p = await leerJson<Pendientes>(LLAVE_PENDIENTES, {})
    p[itinerarioId] = { ...(p[itinerarioId] ?? {}), ...campos, itinerario_id: itinerarioId }
    await guardarJson(LLAVE_PENDIENTES, p)
    return p
  })
}

/** El nombre del promotor no cambia; preguntarlo cada vez es un viaje
 *  al servidor a cambio de nada. */
export const nombreGuardado = () => leerJson<string>(LLAVE_NOMBRE, '')
export const guardarNombre = (n: string) => guardarJson(LLAVE_NOMBRE, n)

// ---------------------------------------------------------------------
// Los formularios del dia
//
// Se bajan con la ruta, de manana y con señal, no al llegar a la
// tienda. Adentro ya no hay red, y un formulario que no se pudo bajar
// deja al promotor parado sin poder capturar nada.
// ---------------------------------------------------------------------

export type Sku = {
  id: string; codigo: string; nombre: string; precio_sugerido: number | null
}
export type FormularioGuardado = { preguntas: Pregunta[]; skus: Sku[] }

export function formularioGuardado(id: string) {
  return enFila(async () => {
    const f = await leerJson<Record<string, FormularioGuardado>>(LLAVE_FORMULARIOS, {})
    return f[id] ?? null
  })
}

/**
 * Tira la copia guardada. Se usa cuando la oficina da de baja el
 * formulario: si se quedara en el telefono, la pantalla de visita
 * seguiria contando preguntas obligatorias de algo que ya nadie pide,
 * y el promotor no podria cerrar la visita.
 */
function olvidarFormulario(id: string) {
  return enFila(async () => {
    const f = await leerJson<Record<string, FormularioGuardado>>(LLAVE_FORMULARIOS, {})
    delete f[id]
    await guardarJson(LLAVE_FORMULARIOS, f)
  })
}

function guardarFormulario(id: string, datos: FormularioGuardado) {
  return enFila(async () => {
    const f = await leerJson<Record<string, FormularioGuardado>>(LLAVE_FORMULARIOS, {})
    f[id] = datos
    await guardarJson(LLAVE_FORMULARIOS, f)
  })
}

/**
 * Baja un formulario con los SKU del cliente y lo deja guardado.
 * Devuelve lo que haya: lo recien bajado, o lo guardado de antes si
 * no hubo red.
 */
export async function bajarFormulario(
  formularioId: string, clienteId: string,
): Promise<{ datos: FormularioGuardado | null; error: string | null; desactivado: boolean }> {
  const [f, p, k] = await Promise.all([
    // Si la oficina lo saco de circulacion, el promotor no tiene que
    // llenarlo. No se le bloquea la visita por eso: se le dice y se
    // le deja cerrarla.
    supabase.from('formulario').select('activo').eq('id', formularioId).maybeSingle(),
    supabase.from('pregunta')
      .select(`id,orden,texto,tipo,obligatoria,config,
               opcion_pregunta(id,orden,texto),
               condicion_pregunta!pregunta_id(depende_de_id,operador,valor)`)
      .eq('formulario_id', formularioId).order('orden'),
    supabase.from('sku')
      .select('id,codigo,nombre,precio_sugerido,subproducto!inner(producto!inner(cliente_id))')
      .eq('subproducto.producto.cliente_id', clienteId)
      .eq('activo', true).order('codigo'),
  ])

  // condicion_pregunta apunta DOS veces a pregunta —pregunta_id y
  // depende_de_id— asi que hay que decirle a PostgREST por cual de las
  // dos se arma el anidado. Sin la pista contesta que la relacion es
  // ambigua y no trae nada.
  const desactivado = f.data ? (f.data as { activo: boolean }).activo === false : false
  if (desactivado) {
    await olvidarFormulario(formularioId)
    return { datos: null, error: null, desactivado: true }
  }

  if (p.error || !p.data) {
    return {
      datos: await formularioGuardado(formularioId),
      error: p.error?.message ?? null,
      desactivado: false,
    }
  }

  const datos: FormularioGuardado = {
    preguntas: (p.data as any[]).map(q => ({
      ...q,
      opcion_pregunta: (q.opcion_pregunta ?? []).sort(
        (a: any, b: any) => a.orden - b.orden),
    })) as Pregunta[],
    skus: ((k.data as any[]) ?? []).map(x => ({
      id: x.id, codigo: x.codigo, nombre: x.nombre, precio_sugerido: x.precio_sugerido,
    })),
  }
  await guardarFormulario(formularioId, datos)
  return { datos, error: k.error?.message ?? null, desactivado: false }
}

// ---------------------------------------------------------------------
// Las respuestas del formulario
// ---------------------------------------------------------------------

/**
 * Lo capturado de esa visita, haya salido o no. Lee del estado, nunca
 * de la lista de pendientes: lo entregado sigue siendo lo contestado.
 */
export function respuestasGuardadas(itinerarioId: string) {
  return enFila(async () => {
    const r = await leerJson<RespuestasPorVisita>(LLAVE_RESP_ESTADO, {})
    return r[itinerarioId] ?? {}
  })
}

/**
 * Apunta lo capturado. Se guarda en cada cambio, no al cerrar: si la
 * aplicacion se muere a media auditoria de veinticinco preguntas, el
 * promotor no las vuelve a teclear.
 */
export function apuntarRespuestas(
  itinerarioId: string, nuevas: Record<string, RespuestaLocal>,
) {
  return enFila(async () => {
    // El estado: lo que el promotor contesto. Esto no se borra al
    // sincronizar, porque sigue siendo cierto despues de mandarlo.
    const e = await leerJson<RespuestasPorVisita>(LLAVE_RESP_ESTADO, {})
    e[itinerarioId] = { ...(e[itinerarioId] ?? {}), ...nuevas }
    await guardarJson(LLAVE_RESP_ESTADO, e)

    // Y la lista de lo que falta por mandar, que si se vacia.
    const r = await leerJson<RespuestasPorVisita>(LLAVE_RESPUESTAS, {})
    r[itinerarioId] = { ...(r[itinerarioId] ?? {}), ...nuevas }
    await guardarJson(LLAVE_RESPUESTAS, r)
  })
}

/** Al cerrar la visita ya no hace falta cargar con lo capturado. */
export function olvidarRespuestas(itinerarioId: string) {
  return enFila(async () => {
    const e = await leerJson<RespuestasPorVisita>(LLAVE_RESP_ESTADO, {})
    delete e[itinerarioId]
    await guardarJson(LLAVE_RESP_ESTADO, e)
  })
}

// ---------------------------------------------------------------------
// Los tickets de venta
//
// No cuelgan de una pregunta sino de la visita, porque asi los guarda
// la base: venta.visita_id. La pregunta de tipo 'venta' solo decide
// si la pantalla aparece. Lo que SI queda en respuesta es la marca de
// "no hubo ventas", que es un dato y no un formulario a medias.
// ---------------------------------------------------------------------

/** Los tickets de esa visita, hayan salido o no. */
export function ventasGuardadas(itinerarioId: string) {
  return enFila(async () => {
    const v = await leerJson<VentasPorVisita>(LLAVE_VENTAS_ESTADO, {})
    return v[itinerarioId] ?? []
  })
}

/**
 * Apunta los tickets de esa visita. Se manda la lista COMPLETA, no
 * uno a uno: el promotor puede borrar un ticket que capturo mal, y
 * con un apunte incremental no habria forma de decirlo.
 */
export function apuntarVentas(itinerarioId: string, tickets: TicketLocal[]) {
  return enFila(async () => {
    const e = await leerJson<VentasPorVisita>(LLAVE_VENTAS_ESTADO, {})
    e[itinerarioId] = tickets
    await guardarJson(LLAVE_VENTAS_ESTADO, e)

    const v = await leerJson<VentasPorVisita>(LLAVE_VENTAS, {})
    v[itinerarioId] = tickets
    await guardarJson(LLAVE_VENTAS, v)
  })
}

export function olvidarVentas(itinerarioId: string) {
  return enFila(async () => {
    const e = await leerJson<VentasPorVisita>(LLAVE_VENTAS_ESTADO, {})
    delete e[itinerarioId]
    await guardarJson(LLAVE_VENTAS_ESTADO, e)
  })
}

/**
 * Intenta entregar lo pendiente. Devuelve cuantas visitas quedaron sin
 * salir: cero significa que todo llego.
 */
export function sincronizar(): Promise<number> {
  const faltan = enFila(async () => {
    const visitas = await leerJson<Pendientes>(LLAVE_PENDIENTES, {})
    const respuestas = await leerJson<RespuestasPorVisita>(LLAVE_RESPUESTAS, {})
    const ventas = await leerJson<VentasPorVisita>(LLAVE_VENTAS, {})
    const rechazos = await leerJson<Rechazos>(LLAVE_RECHAZOS, {})

    // Lo apartado se vuelve a intentar, pero no para siempre: puede
    // que el defecto ya se haya corregido del lado del servidor.
    for (const [k, r] of Object.entries(rechazos)) {
      if (r.intentos >= TOPE_INTENTOS) continue
      if (!visitas[k]) visitas[k] = r.campos
      if (r.respuestas && !respuestas[k]) respuestas[k] = r.respuestas
      if (r.ventas && !ventas[k]) ventas[k] = r.ventas
    }

    const itinerarios = [...new Set([...Object.keys(visitas),
                                     ...Object.keys(respuestas),
                                     ...Object.keys(ventas)])]
    if (itinerarios.length === 0) return Object.keys(rechazos).length

    for (const k of itinerarios) {
      // 1. La visita primero: las respuestas cuelgan de ella y sin
      //    fila no hay a que colgarlas.
      let visitaId: string | null = null

      if (visitas[k]) {
        // El cierre se guarda para el final, despues de las respuestas.
        // Si la visita llegara ya cerrada, el trigger
        // bloquear_visita_cerrada() rechazaria todo lo que viene atras
        // y se perderia la captura entera de una visita hecha sin
        // señal: el promotor llena veinticinco preguntas, cierra, y a
        // la oficina solo le llega el encabezado. La migracion 025
        // tambien deja pasar la entrega tardia, pero el orden correcto
        // es entregar primero y cerrar despues, y asi no se depende de
        // una sola defensa.
        const campos = { ...visitas[k] }
        const cierre: CamposVisita | null =
          (respuestas[k] || ventas[k]) && campos.check_out != null
            ? { itinerario_id: campos.itinerario_id,
                estado: campos.estado, check_out: campos.check_out }
            : null
        if (cierre) { delete campos.estado; delete campos.check_out }

        const { data, error } = await supabase.from('visita')
          .upsert({ ...campos, sincronizada_en: new Date().toISOString() },
                  { onConflict: 'itinerario_id' })
          .select('id').single()

        // Sin red: se queda todo como esta y se reintenta despues.
        if (error && esDeRed(error)) break

        if (error) {
          // El servidor dijo que no por algo que no va a cambiar solo.
          // NO se borra: se aparta, con el mensaje tal cual lo mando el
          // servidor, para que la pantalla pueda decirlo y para que
          // quien lo arregle sepa que fue. Ver el comentario de Rechazo.
          const yaRechazado = rechazos[k]
          rechazos[k] = {
            campos: visitas[k],
            respuestas: respuestas[k] ?? yaRechazado?.respuestas ?? null,
            // Los tickets se apartan junto con lo demas de esa visita:
            // si la llegada no entro, lo vendido no tiene de donde
            // colgar, y tiene que viajar con ella cuando se reintente.
            ventas: ventas[k] ?? yaRechazado?.ventas ?? null,
            error: error.message ?? 'el servidor no lo aceptó',
            intentos: (yaRechazado?.intentos ?? 0) + 1,
            cuando: new Date().toISOString(),
          }
          delete visitas[k]
          delete respuestas[k]
          delete ventas[k]
          continue
        }

        visitaId = data?.id ?? null
        // Si falta cerrar, el apunte sigue pendiente con SOLO el
        // cierre. Asi, si esta corrida no llega hasta el final, la
        // siguiente lo termina en vez de dar la visita por entregada.
        if (cierre) visitas[k] = cierre
        else delete visitas[k]
        // Entro bien: si venia de un rechazo viejo, ya quedo saldado.
        delete rechazos[k]
      }

      if (!respuestas[k] && !ventas[k]) continue

      // 2. Si la visita ya estaba sincronizada de antes, hay que
      //    preguntar su id: el telefono solo conoce el itinerario.
      if (!visitaId) {
        const { data, error } = await supabase.from('visita')
          .select('id').eq('itinerario_id', k).maybeSingle()
        if (error && esDeRed(error)) break
        visitaId = data?.id ?? null
        // Sin visita no hay donde poner las respuestas. Se quedan
        // esperando a que la llegada salga.
        if (!visitaId) continue
      }

      if (respuestas[k]) {
        const filas = Object.entries(respuestas[k]).map(([preguntaId, r]) => ({
          visita_id: visitaId,
          ...filaDeRespuesta({ id: preguntaId, tipo: r.tipo } as Pregunta, r.valor),
        }))

        const { error } = await supabase.from('respuesta')
          .upsert(filas, { onConflict: 'visita_id,pregunta_id' })

        if (error && esDeRed(error)) break

        if (error) {
          // Mismo criterio que con la visita: un formulario que el
          // servidor rechaza es media jornada de captura. Se aparta, no
          // se tira.
          const yaRechazado = rechazos[k]
          rechazos[k] = {
            campos: yaRechazado?.campos ?? visitas[k] ?? {},
            respuestas: respuestas[k],
            ventas: ventas[k] ?? yaRechazado?.ventas ?? null,
            error: error.message ?? 'el servidor no aceptó las respuestas',
            intentos: (yaRechazado?.intentos ?? 0) + 1,
            cuando: new Date().toISOString(),
          }
          delete respuestas[k]
          delete ventas[k]
          continue
        }

        delete respuestas[k]
      }

      // 3. Los tickets de venta.
      //
      // Van en dos viajes y no en uno por ticket: primero TODOS los
      // tickets, que vuelven con su id, y luego TODOS los renglones.
      // Un promotor hace diez o quince ventas al dia; a un viaje por
      // ticket serian treinta idas y vueltas por visita, y sin señal
      // eso es la diferencia entre sincronizar y no sincronizar.
      //
      // El upsert va por id_local —el uuid que genero el telefono—
      // para que un reintento no duplique el ticket.
      if (ventas[k] && ventas[k].length > 0) {
        const tickets = ventas[k].map(t => ({
          visita_id: visitaId,
          id_local: t.id_local,
          folio: t.folio ?? null,
          capturada_en: t.capturada_en,
        }))

        const { data: puestos, error: eVenta } = await supabase.from('venta')
          .upsert(tickets, { onConflict: 'id_local' })
          .select('id,id_local')

        if (eVenta && esDeRed(eVenta)) break

        if (eVenta) {
          const yaRechazado = rechazos[k]
          rechazos[k] = {
            campos: yaRechazado?.campos ?? visitas[k] ?? {},
            respuestas: yaRechazado?.respuestas ?? null,
            ventas: ventas[k],
            error: eVenta.message ?? 'el servidor no aceptó las ventas',
            intentos: (yaRechazado?.intentos ?? 0) + 1,
            cuando: new Date().toISOString(),
          }
          delete ventas[k]
          continue
        }

        // De id_local a id, para colgarle los renglones.
        const porLocal = new Map<string, string>()
        for (const v of (puestos ?? []) as { id: string; id_local: string }[]) {
          porLocal.set(v.id_local, v.id)
        }

        const renglones = ventas[k].flatMap(t => {
          const ventaId = porLocal.get(t.id_local)
          if (!ventaId) return []
          return t.renglones.map(r => ({
            venta_id: ventaId,
            sku_id: r.sku_id,
            cantidad: r.cantidad,
            precio_unitario: r.precio_unitario ?? null,
          }))
        })

        if (renglones.length > 0) {
          const { error: eRen } = await supabase.from('venta_renglon')
            .upsert(renglones, { onConflict: 'venta_id,sku_id' })

          if (eRen && esDeRed(eRen)) break

          if (eRen) {
            const yaRechazado = rechazos[k]
            rechazos[k] = {
              campos: yaRechazado?.campos ?? visitas[k] ?? {},
              respuestas: yaRechazado?.respuestas ?? null,
              ventas: ventas[k],
              error: eRen.message ?? 'el servidor no aceptó los productos vendidos',
              intentos: (yaRechazado?.intentos ?? 0) + 1,
              cuando: new Date().toISOString(),
            }
            delete ventas[k]
            continue
          }
        }

        delete ventas[k]
      } else {
        delete ventas[k]
      }

      // 4. Ya entregado lo de adentro, ahora si se cierra la visita.
      if (visitas[k] && visitas[k].check_out != null) {
        const { error: eCierre } = await supabase.from('visita')
          .update({ ...visitas[k], sincronizada_en: new Date().toISOString() })
          .eq('id', visitaId)

        if (eCierre && esDeRed(eCierre)) break

        if (eCierre) {
          const yaRechazado = rechazos[k]
          rechazos[k] = {
            campos: visitas[k],
            respuestas: yaRechazado?.respuestas ?? null,
            ventas: yaRechazado?.ventas ?? null,
            error: eCierre.message ?? 'el servidor no aceptó el cierre',
            intentos: (yaRechazado?.intentos ?? 0) + 1,
            cuando: new Date().toISOString(),
          }
          delete visitas[k]
          continue
        }

        delete visitas[k]
      }

      if (rechazos[k] && !visitas[k]) delete rechazos[k]
    }

    await guardarJson(LLAVE_PENDIENTES, visitas)
    await guardarJson(LLAVE_RESPUESTAS, respuestas)
    await guardarJson(LLAVE_VENTAS, ventas)
    await guardarJson(LLAVE_RECHAZOS, rechazos)

    return Object.keys(visitas).length + Object.keys(respuestas).length
         + Object.keys(ventas).length + Object.keys(rechazos).length
  })
  // Las fotos van DESPUES y fuera del candado, por dos razones. Una:
  // la ruta dentro del bucket lleva el id de la visita, asi que la
  // visita tiene que existir primero. Dos: subir una foto tarda, y
  // adentro del candado dejaba esperando a cualquier guardado de la
  // pantalla —el boton de terminar visita se quedaba girando.
  return faltan.then(async n => {
    let fotos = 0
    try { fotos = await subirFotos() } catch { fotos = await cuantasFotosFaltan() }
    return n + fotos
  })
}

// supabase-js no distingue "no hubo red" de "el servidor dijo que no",
// asi que se mira el mensaje. Ante la duda se trata como red y se
// reintenta: perder un registro es peor que intentarlo de mas.
function esDeRed(error: { message?: string; code?: string }) {
  const m = (error.message ?? '').toLowerCase()
  if (m.includes('duplicate') || m.includes('violates') ||
      m.includes('row-level security') || m.includes('policy') ||
      m.includes('invalid input')) return false
  return true
}

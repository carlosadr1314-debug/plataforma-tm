import AsyncStorage from '@react-native-async-storage/async-storage'
import { supabase } from './supabase'

// =====================================================================
// Las fotos, version navegador
//
// Misma idea que en la aplicacion nativa: tomar la foto nunca puede
// depender de que haya señal. Se guarda en el telefono, se marca como
// subida cuando se logra, y NUNCA se borra de la lista hasta que el
// renglon existe del otro lado. Adentro de una tienda en plaza no hay
// red, y ahi es justo donde se trabaja.
//
// Lo que cambia respecto a la nativa es por donde entra y donde vive
// la imagen:
//
//   alla  camara de Expo        -> archivo JPEG en disco
//   aqui  <input capture>       -> JPEG en base64 en IndexedDB
//
// La logica de cola es la misma y esta escrita igual a proposito: si
// manana se corrige un caso raro, se corrige en los dos lados leyendo
// el mismo razonamiento.
//
// POR QUE UN <input> Y NO LA CAMARA EN LA PAGINA
//
// Con getUserMedia habria que pintar el visor, el boton de disparo, el
// cambio de camara y el enfoque, y aun asi se saca peor foto que la
// camara del telefono. Con <input type="file" capture="environment">
// se abre la camara DE VERDAD, la que el promotor ya sabe usar, con su
// enfoque y su flash. Es menos codigo y mejor foto.
//
// El precio es que un <input> no avisa bien cuando lo cancelan. Abajo
// se explica como se resuelve.
// =====================================================================

const LLAVE_FOTOS = 'tm.fotos.pendientes'
const PREFIJO_IMAGEN = 'tm.foto.'
const TOPE_INTENTOS = 8
const LADO_LARGO = 1280
const CALIDAD = 0.6

// El ticket se trata distinto al anaquel, porque no es la misma
// imagen. Un anaquel son formas grandes y color; un ticket son trazos
// negros finos sobre papel blanco, y ahi el ajuste de siempre es el
// peor de los dos mundos: pesado de mas y borroso para lo que importa,
// que son los numeros.
//
// Medido contra un ticket de verdad, de 3024x4032 salido de un
// telefono:
//
//   1280 color JPEG 0.6  ... 97 kB   <- el ajuste de siempre
//   1600 color WebP 0.6  ... 87 kB   <- este
//   1600 gris  WebP 0.6  ... 83 kB
//
// O sea que WebP a 1600 pesa MENOS que lo de antes y trae 1.56 veces
// mas resolucion. La escala de grises ahorraba otros 4 kB y se
// descarto: no paga el codigo ni el riesgo de dejar en blanco y negro
// una foto que si necesitaba color.
const LADO_TICKET = 1600
const CALIDAD_TICKET = 0.6
/** Supabase rechaza arriba de 5 MB. Si una reducida llega ahi, algo salio mal. */
const TOPE_BYTES = 5 * 1024 * 1024

export type TipoFoto =
  | 'pregunta' | 'inicio_visita' | 'regreso_comida' | 'salida_anticipada'
  | 'venta'

/**
 * Si este navegador sabe GENERAR WebP, no solo leerlo.
 *
 * Se pregunta en vez de suponer. WebP comprime texto mucho mejor que
 * JPEG, pero los Safari viejos lo leen y no lo escriben, y ahi
 * toDataURL devuelve un PNG disfrazado —que pesaria el triple— sin
 * avisar de nada. La prueba es mirar lo que de verdad salio.
 *
 * Se resuelve una sola vez: no cambia a media jornada.
 */
let sabeWebp: boolean | null = null
function hayWebp(): boolean {
  if (sabeWebp !== null) return sabeWebp
  try {
    const l = document.createElement('canvas')
    l.width = 1; l.height = 1
    sabeWebp = l.toDataURL('image/webp').startsWith('data:image/webp')
  } catch { sabeWebp = false }
  return sabeWebp
}

export type FotoPendiente = {
  id: string
  tipo: TipoFoto
  itinerario_id: string | null
  pregunta_id: string | null
  cliente_id: string | null
  jornada_id: string | null
  /** El id_local del ticket, para las fotos de venta. */
  venta_local?: string | null
  /** Llave del base64 en el almacen, no una ruta de disco. */
  archivo: string
  bytes: number
  lat: number | null
  lng: number | null
  tomada_en: string
  intentos: number
  /** Se marca, no se borra: perderla seria perder la evidencia. */
  subida: boolean
}

type Lista = Record<string, FotoPendiente>

// Misma fila que en sinSenal: la pantalla y el sincronizador escriben
// en la misma llave y se pisarian.
let fila: Promise<unknown> = Promise.resolve()
function enFila<T>(tarea: () => Promise<T>): Promise<T> {
  const r = fila.then(tarea, tarea)
  fila = r.catch(() => {})
  return r
}

async function leer(): Promise<Lista> {
  try {
    const crudo = await AsyncStorage.getItem(LLAVE_FOTOS)
    if (!crudo) return {}
    const d = JSON.parse(crudo)
    // La primera version guardaba un arreglo. Si quedo uno en el
    // telefono de alguien se convierte en vez de tirarlo: adentro hay
    // evidencia que todavia no sube.
    if (Array.isArray(d)) {
      const m: Lista = {}
      for (const f of d as FotoPendiente[]) m[f.id] = f
      return m
    }
    return d as Lista
  } catch { return {} }
}

async function guardar(l: Lista): Promise<void> {
  try { await AsyncStorage.setItem(LLAVE_FOTOS, JSON.stringify(l)) } catch { /* ni modo */ }
}

// ---------------------------------------------------------------------
// Tomar la foto
// ---------------------------------------------------------------------

export type ResultadoFoto =
  | { ok: true; foto: FotoPendiente }
  | { ok: false; cancelada: boolean; error: string }

/**
 * De donde cuelga la foto. O de una visita —con su cliente, para armar
 * la ruta dentro del bucket— o de la jornada.
 */
export type Donde =
  | { tipo: 'pregunta'; itinerarioId: string; clienteId: string; preguntaId: string }
  | { tipo: 'inicio_visita'; itinerarioId: string; clienteId: string }
  | { tipo: 'regreso_comida'; jornadaId: string }
  | { tipo: 'salida_anticipada'; jornadaId: string }
  // La foto del ticket. Viaja con el id_local del ticket y NO con su
  // id de servidor, porque cuando se toma el ticket todavia no existe
  // alla: las fotos suben despues que los datos. El id se resuelve al
  // subir, igual que ya se resuelve el de la visita.
  | { tipo: 'venta'; itinerarioId: string; clienteId: string; ventaLocal: string }

// ---------------------------------------------------------------------
// NO HAY UNA FUNCION QUE ABRA LA CAMARA, Y ES A PROPOSITO
//
// Habia una: creaba un <input type="file"> escondido y le daba click
// desde codigo. Funciona... mientras el click salga en el mismo
// instante en que el dedo toco algo. En cuanto se espera cualquier
// cosa antes —leer el GPS, por ejemplo— iPhone ignora ese click en
// silencio: no abre la camara, no da error, no avisa. Quien esperaba
// la foto se cuelga y la pantalla gira para siempre. Paso en campo.
//
// La version buena no necesita codigo: un <label> con el campo de
// archivo adentro. El dedo toca la etiqueta, el navegador abre la
// camara, y no hay nada que se pueda perder entremedio. Eso vive en
// las pantallas —PasoFoto en Visita.tsx y Fotos en Formulario.tsx— y
// este archivo solo recibe el resultado, en guardarFoto.
//
// Por eso aqui no se deja una funcion que "abra la camara": tenerla
// seria invitar a que alguien la use despues de un await y vuelva a
// caer en lo mismo, sin que nada falle a la vista.
// ---------------------------------------------------------------------

/** La imagen, ya con su orientacion aplicada. */
async function aLienzo(archivo: Blob): Promise<{ ancho: number; alto: number; dibujar: (ctx: CanvasRenderingContext2D, a: number, b: number) => void }> {
  // createImageBitmap con imageOrientation respeta el EXIF sin que uno
  // tenga que leerlo. Importa: una foto tomada con el telefono de lado
  // se guardaria acostada, y en la oficina se ve un anaquel volteado.
  if (typeof createImageBitmap === 'function') {
    try {
      const bm = await createImageBitmap(archivo, { imageOrientation: 'from-image' })
      return {
        ancho: bm.width, alto: bm.height,
        dibujar: (ctx, a, b) => { ctx.drawImage(bm, 0, 0, a, b); bm.close() },
      }
    } catch { /* abajo va el camino viejo */ }
  }
  const url = URL.createObjectURL(archivo)
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => {
      const i = new Image()
      i.onload = () => ok(i)
      i.onerror = () => mal(new Error('no se pudo leer la imagen'))
      i.src = url
    })
    return {
      ancho: img.naturalWidth, alto: img.naturalHeight,
      dibujar: (ctx, a, b) => ctx.drawImage(img, 0, 0, a, b),
    }
  } finally { URL.revokeObjectURL(url) }
}

/**
 * Reduce al lado largo y comprime. Mismos numeros que la nativa —1280
 * px y calidad 0.6— para que una visita se vea igual en la oficina sin
 * importar con que la capturaron.
 *
 * Exportada para poder probarla: es lo unico de este archivo que hace
 * cuentas, y equivocarse aqui se ve hasta que en la oficina abren una
 * foto de 4 MB o un anaquel acostado.
 */
export async function reducir(archivo: Blob, tipo?: TipoFoto): Promise<string> {
  const ticket = tipo === 'venta'
  const img = await aLienzo(archivo)
  const lado = Math.max(img.ancho, img.alto) || 1
  const escala = Math.min(1, (ticket ? LADO_TICKET : LADO_LARGO) / lado)
  const ancho = Math.max(1, Math.round(img.ancho * escala))
  const alto = Math.max(1, Math.round(img.alto * escala))

  const lienzo = document.createElement('canvas')
  lienzo.width = ancho
  lienzo.height = alto
  const ctx = lienzo.getContext('2d')
  if (!ctx) throw new Error('sin canvas')
  img.dibujar(ctx, ancho, alto)

  // toDataURL y no toBlob: lo que se guarda es texto, porque el almacen
  // es el mismo que usa AsyncStorage y ahi solo caben cadenas.
  if (ticket && hayWebp()) return lienzo.toDataURL('image/webp', CALIDAD_TICKET)
  return lienzo.toDataURL('image/jpeg', ticket ? CALIDAD_TICKET : CALIDAD)
}

/** Cuanto pesa de verdad un base64, sin contar el encabezado. */
function bytesDe(dataUrl: string): number {
  const coma = dataUrl.indexOf(',')
  const b64 = coma >= 0 ? dataUrl.slice(coma + 1) : dataUrl
  const relleno = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  return Math.floor(b64.length * 3 / 4) - relleno
}

function nuevoId(): string {
  // Sin dependencias: hora mas azar basta para no repetirse en un
  // telefono, y el servidor manda su propio id de todos modos.
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Guarda una foto QUE YA SE TOMO. Esta separada de abrir la camara a
 * proposito, y vale la pena explicar por que.
 *
 * EL GESTO DEL DEDO SE PIERDE
 *
 * En iPhone, abrir la camara desde codigo solo funciona si ocurre en
 * el MISMO instante en que el dedo toco algo. Si entremedio se espera
 * cualquier cosa —leer el GPS, por ejemplo— Safari ignora la orden en
 * silencio: no abre la camara, no da error, no avisa. Quien esperaba
 * la foto se queda esperando para siempre y la pantalla gira sin fin.
 *
 * Paso en campo con la foto de llegada, que va despues de medir la
 * distancia. Por eso esa pantalla ya no manda abrir la camara: pone
 * un boton que ES el campo de archivo, el dedo lo toca y la camara
 * abre sola. Despues llama aqui con lo que haya tomado.
 */
export async function guardarFoto(archivo: Blob, datos: Donde & {
  lat?: number | null
  lng?: number | null
}): Promise<ResultadoFoto> {
  let dataUrl: string
  try {
    dataUrl = await reducir(archivo, datos.tipo)
  } catch {
    return { ok: false, cancelada: false,
      error: 'No se pudo procesar la foto. Inténtalo otra vez.' }
  }

  const bytes = bytesDe(dataUrl)
  if (bytes > TOPE_BYTES) {
    return { ok: false, cancelada: false,
      error: 'La foto quedó demasiado pesada. Inténtalo otra vez.' }
  }

  const id = nuevoId()
  const llave = PREFIJO_IMAGEN + id

  try {
    await AsyncStorage.setItem(llave, dataUrl)
  } catch {
    // IndexedDB lleno o bloqueado. Decirlo es mejor que dejar un
    // renglon apuntando a una imagen que no existe.
    return { ok: false, cancelada: false,
      error: 'No queda espacio para guardar la foto en este teléfono.' }
  }

  // Se nombran las que cuelgan de la jornada, no las que no cuelgan de
  // una visita: dicho al reves, cada tipo nuevo que no fuera de visita
  // se colaba por el lado equivocado sin que nadie lo notara.
  const deJornada =
    datos.tipo === 'regreso_comida' || datos.tipo === 'salida_anticipada'

  const foto: FotoPendiente = {
    id,
    tipo: datos.tipo,
    itinerario_id: deJornada ? null : datos.itinerarioId,
    pregunta_id: datos.tipo === 'pregunta' ? datos.preguntaId : null,
    cliente_id: deJornada ? null : datos.clienteId,
    jornada_id: deJornada ? datos.jornadaId : null,
    venta_local: datos.tipo === 'venta' ? datos.ventaLocal : null,
    archivo: llave,
    bytes,
    lat: datos.lat ?? null,
    lng: datos.lng ?? null,
    tomada_en: new Date().toISOString(),
    intentos: 0,
    subida: false,
  }

  await enFila(async () => {
    const l = await leer()
    l[id] = foto
    await guardar(l)
  })

  return { ok: true, foto }
}

// ---------------------------------------------------------------------
// Consultar lo pendiente
// ---------------------------------------------------------------------

export function fotosPendientes(): Promise<Lista> {
  return enFila(leer)
}

/** Las de una visita, para pintarlas en el formulario. */
export async function fotosDe(itinerarioId: string): Promise<FotoPendiente[]> {
  const l = await fotosPendientes()
  return Object.values(l)
    .filter(f => f.itinerario_id === itinerarioId)
    .sort((a, b) => a.tomada_en.localeCompare(b.tomada_en))
}

/** Si ya hay foto de llegada a ese punto de venta. */
export async function hayFotoDeLlegada(itinerarioId: string): Promise<boolean> {
  const l = await fotosPendientes()
  return Object.values(l).some(
    f => f.itinerario_id === itinerarioId && f.tipo === 'inicio_visita')
}

/** Para enseñarla en la pantalla sin volver a leer el almacen entero. */
export function imagenDe(foto: FotoPendiente): Promise<string | null> {
  return AsyncStorage.getItem(foto.archivo)
}

/** Quita una foto que el promotor tomo mal. Si ya subio, se queda: lo
 *  que esta en el servidor se borra desde la oficina, no desde aqui. */
export async function descartarFoto(id: string): Promise<void> {
  await enFila(async () => {
    const l = await leer()
    const f = l[id]
    if (!f || f.subida) return
    try { await AsyncStorage.removeItem(f.archivo) } catch { /* ya no estaba */ }
    delete l[id]
    await guardar(l)
  })
}

/**
 * Suelta el espacio de las fotos de una visita que ya cerro Y ya
 * subieron. Las que todavia no salen se quedan: la visita esta
 * cerrada, pero la evidencia sigue debiendose.
 */
export function olvidarFotosDe(itinerarioId: string): Promise<void> {
  return enFila(async () => {
    const l = await leer()
    for (const [id, f] of Object.entries(l)) {
      if (f.itinerario_id !== itinerarioId || !f.subida) continue
      try { await AsyncStorage.removeItem(f.archivo) } catch { /* ya no estaba */ }
      delete l[id]
    }
    await guardar(l)
  })
}

export async function cuantasFotosFaltan(): Promise<number> {
  const l = await fotosPendientes()
  return Object.values(l).filter(f => !f.subida).length
}

// ---------------------------------------------------------------------
// Subir
//
// EL RENGLON VA CON visita_id, NO CON itinerario_id
//
// La tabla evidencia cuelga de visita, no del itinerario: el
// itinerario es el plan del dia y la visita es lo que de verdad paso.
// Hay que traducir de uno al otro, y eso pide red —por eso se hace
// aqui, al subir, y no al tomar la foto, que tiene que funcionar sin
// señal.
//
// Si la visita todavia no existe del otro lado, la foto ESPERA. No se
// marca como fallida: lo que falta es que suba primero el apunte de
// la visita, y eso lo hace sinSenal.
// ---------------------------------------------------------------------

/** El base64 guardado, ya como Blob para mandarlo. */
async function cuerpoDe(llave: string): Promise<Blob | null> {
  const dataUrl = await AsyncStorage.getItem(llave)
  if (!dataUrl) return null
  try {
    const r = await fetch(dataUrl)
    return await r.blob()
  } catch { return null }
}

const LLAVE_ORG = 'tm.organizacion'

/** La empresa del promotor. No cambia, asi que se guarda. */
async function miOrganizacion(): Promise<string | null> {
  try {
    const guardada = await AsyncStorage.getItem(LLAVE_ORG)
    if (guardada) return guardada
    const { data } = await supabase.from('usuario')
      .select('organizacion_id').eq('id',
        (await supabase.auth.getUser()).data.user?.id ?? '').maybeSingle()
    const org = (data as { organizacion_id?: string } | null)?.organizacion_id ?? null
    if (org) await AsyncStorage.setItem(LLAVE_ORG, org)
    return org
  } catch { return null }
}

// Igual que en sinSenal: supabase-js no distingue "no hubo red" de "el
// servidor dijo que no". Ante la duda se reintenta, porque perder una
// foto es peor que intentarlo de mas.
function esDeRed(error: { message?: string; statusCode?: string }) {
  const m = (error.message ?? '').toLowerCase()
  if (m.includes('duplicate') || m.includes('violates') ||
      m.includes('row-level security') || m.includes('policy') ||
      m.includes('invalid input') || m.includes('exceeded the maximum') ||
      m.includes('could not find') || m.includes('does not exist')) return false
  return true
}

let subiendo = false

/**
 * Intenta entregar las fotos pendientes. Devuelve cuantas quedaron sin
 * salir: cero significa que todas llegaron.
 *
 * Todo corre adentro de la fila, igual que en la nativa. Eso quiere
 * decir que mientras sube, tomar otra foto espera su turno —unos
 * milisegundos de escritura, no la subida entera— y a cambio nadie
 * guarda encima de nadie.
 */
export function subirFotos(): Promise<number> {
  if (subiendo) return cuantasFotosFaltan()
  subiendo = true
  return enFila(async () => {
    const l = await leer()
    const ids = Object.keys(l).filter(k => !l[k].subida)
    if (ids.length === 0) return 0

    const organizacion = await miOrganizacion()
    if (!organizacion) return ids.length

    // El id de visita se pide una vez por itinerario, no una por foto.
    const visitas = new Map<string, string | null>()

    let cortar = false

    for (const id of ids) {
      if (cortar) break
      const f = l[id]

      let ruta: string | null = null
      let visitaId: string | null = null
      let ventaId: string | null = null

      if (f.jornada_id) {
        ruta = `${organizacion}/jornada/${f.jornada_id}/${id}.jpg`
      } else if (f.itinerario_id) {
        if (!visitas.has(f.itinerario_id)) {
          const { data, error } = await supabase.from('visita')
            .select('id').eq('itinerario_id', f.itinerario_id).maybeSingle()
          if (error) { cortar = true; continue }   // sin red: se reintenta
          visitas.set(f.itinerario_id, data?.id ?? null)
        }
        visitaId = visitas.get(f.itinerario_id) ?? null
        if (!visitaId) continue                // la visita aun no sale; esta espera

        // La del ticket necesita ademas a que ticket cuelga. Si la
        // venta todavia no sale, la foto espera igual que esperaria a
        // la visita: no se tira ni se cuelga de cualquier cosa.
        if (f.tipo === 'venta') {
          if (!f.venta_local) { delete l[id]; continue }
          const { data, error } = await supabase.from('venta')
            .select('id').eq('id_local', f.venta_local).maybeSingle()
          if (error) { cortar = true; continue }
          ventaId = data?.id ?? null
          if (!ventaId) continue
        }

        ruta = `${organizacion}/${f.cliente_id}/${visitaId}/${id}.jpg`
      } else {
        // No cuelga de nada: no deberia existir, y reintentarla no la
        // va a arreglar.
        delete l[id]
        continue
      }

      const cuerpo = await cuerpoDe(f.archivo)
      if (!cuerpo) {
        // El navegador limpio el almacen pese a todo. Reintentar algo
        // que ya no existe no lleva a ningun lado.
        delete l[id]
        continue
      }

      // En un reintento la subida pudo haber quedado a medias: el
      // archivo arriba y el renglon sin escribir.
      if (f.intentos > 0) {
        const { data: ya } = await supabase.from('evidencia')
          .select('id').eq('storage_path', ruta).maybeSingle()
        if (ya) { f.subida = true; continue }
      }

      f.intentos += 1

      const { error: errSubida } = await supabase.storage
        .from('evidencia').upload(ruta, cuerpo, {
          contentType: 'image/jpeg',
          upsert: true,     // la ruta sale del id del telefono: reenviar es inofensivo
        })

      if (errSubida) {
        await guardar(l)                       // se conserva el contador de intentos
        if (esDeRed(errSubida)) { cortar = true; continue }
        continue                               // permanente: las demas si pueden salir
      }

      const { error: errRenglon } = await supabase.from('evidencia').insert({
        visita_id: visitaId,
        venta_id: ventaId,
        jornada_id: f.jornada_id,
        tipo: f.tipo,
        pregunta_id: f.pregunta_id,
        storage_path: ruta,
        bytes: f.bytes,
        lat: f.lat,
        lng: f.lng,
        tomada_en: f.tomada_en,
      })

      if (errRenglon) {
        await guardar(l)
        if (esDeRed(errRenglon)) { cortar = true; continue }
        continue
      }

      // No se borra el apunte: se marca. Una foto entregada sigue
      // siendo evidencia tomada, y si desapareciera de la pantalla el
      // promotor creeria que la perdio. Peor: una pregunta de foto
      // obligatoria volveria a contar como sin contestar y la visita
      // se quedaria sin poder cerrarse.
      f.subida = true
      await AsyncStorage.removeItem(f.archivo)
    }

    await guardar(l)
    return Object.values(l).filter(x => !x.subida).length
  }).finally(() => { subiendo = false })
}

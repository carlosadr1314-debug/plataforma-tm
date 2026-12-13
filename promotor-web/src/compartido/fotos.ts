import AsyncStorage from '@react-native-async-storage/async-storage'
import { supabase } from './supabase'

// =====================================================================
// La cola de fotos, version navegador
//
// Misma idea que en la aplicacion nativa: tomar la foto nunca puede
// depender de que haya señal. Se guarda en el telefono, se marca como
// subida cuando se logra, y NUNCA se borra de la lista hasta que el
// renglon existe del otro lado. Adentro de una tienda en plaza no hay
// red, y ahi es justo donde se trabaja.
//
// Lo que cambia respecto a la nativa es por donde entra y donde vive
// la imagen: alla era la camara de Expo y un archivo en disco; aqui
// es un Blob en IndexedDB. La logica de cola es la misma, y por eso
// esta escrita igual: si manana se corrige un caso raro, se corrige
// en los dos lados leyendo el mismo razonamiento.
// =====================================================================

const LLAVE_FOTOS = 'tm.fotos.pendientes'
const TOPE_INTENTOS = 8

export type TipoFoto =
  | 'pregunta' | 'inicio_visita' | 'regreso_comida' | 'salida_anticipada'

export type FotoPendiente = {
  id: string
  tipo: TipoFoto
  itinerario_id: string | null
  pregunta_id: string | null
  cliente_id: string | null
  jornada_id: string | null
  /** Llave del blob en el almacen, no una ruta de disco. */
  archivo: string
  bytes: number
  lat: number | null
  lng: number | null
  tomada_en: string
  intentos: number
  /** Se marca, no se borra: perderla seria perder la evidencia. */
  subida: boolean
}

async function lista(): Promise<FotoPendiente[]> {
  try {
    const crudo = await AsyncStorage.getItem(LLAVE_FOTOS)
    return crudo ? (JSON.parse(crudo) as FotoPendiente[]) : []
  } catch { return [] }
}

async function guardar(l: FotoPendiente[]): Promise<void> {
  try { await AsyncStorage.setItem(LLAVE_FOTOS, JSON.stringify(l)) } catch { /* ni modo */ }
}

export async function cuantasFotosFaltan(): Promise<number> {
  return (await lista()).filter(f => !f.subida).length
}

/** El blob guardado para esa foto, o null si ya no esta. */
async function cuerpoDe(llave: string): Promise<Blob | null> {
  const dataUrl = await AsyncStorage.getItem(llave)
  if (!dataUrl) return null
  try {
    const r = await fetch(dataUrl)
    return await r.blob()
  } catch { return null }
}

/**
 * Sube lo que falte. Devuelve cuantas quedaron pendientes, que es lo
 * que la barra le enseña al promotor.
 */
export async function subirFotos(): Promise<number> {
  const l = await lista()
  const faltan = l.filter(f => !f.subida)
  if (faltan.length === 0) return 0

  const org = await AsyncStorage.getItem('tm.organizacion')
  if (!org) return faltan.length

  for (const f of faltan) {
    if (f.intentos >= TOPE_INTENTOS) continue

    const cuerpo = await cuerpoDe(f.archivo)
    if (!cuerpo) {
      // El blob se perdio: marcarla subida seria mentir, pero
      // reintentar para siempre tampoco sirve.
      f.intentos = TOPE_INTENTOS
      continue
    }

    const ruta = f.jornada_id
      ? `${org}/jornada/${f.jornada_id}/${f.id}.jpg`
      : `${org}/${f.cliente_id}/${f.itinerario_id}/${f.id}.jpg`

    const { error } = await supabase.storage
      .from('evidencia').upload(ruta, cuerpo, {
        contentType: 'image/jpeg', upsert: true,
      })
    if (error) { f.intentos += 1; continue }

    const { error: errRenglon } = await supabase.from('evidencia').insert({
      itinerario_id: f.itinerario_id,
      pregunta_id: f.pregunta_id,
      jornada_id: f.jornada_id,
      tipo: f.tipo,
      storage_path: ruta,
      bytes: f.bytes,
      lat: f.lat,
      lng: f.lng,
      tomada_en: f.tomada_en,
    })
    // Si el archivo subio pero el renglon no, se reintenta: el upsert
    // del storage hace que volver a subirlo no duplique nada.
    if (errRenglon) { f.intentos += 1; continue }

    f.subida = true
    await AsyncStorage.removeItem(f.archivo)
  }

  await guardar(l)
  return l.filter(f => !f.subida).length
}

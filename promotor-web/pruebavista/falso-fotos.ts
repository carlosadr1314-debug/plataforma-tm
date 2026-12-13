export type TipoFoto = 'pregunta' | 'inicio_visita' | 'regreso_comida' | 'salida_anticipada'
export type FotoPendiente = {
  id: string; tipo: TipoFoto; itinerario_id: string | null; pregunta_id: string | null
  cliente_id: string | null; jornada_id: string | null; archivo: string; bytes: number
  lat: number | null; lng: number | null; tomada_en: string; intentos: number; subida: boolean
}
// Un pixel gris, para ver la miniatura sin abrir la camara.
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAJmZmQAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw=='
let guardadas: FotoPendiente[] = [{
  id: 'f1', tipo: 'pregunta', itinerario_id: 'i1', pregunta_id: 'q4', cliente_id: 'c1',
  jornada_id: null, archivo: 'k1', bytes: 180_000, lat: null, lng: null,
  tomada_en: new Date().toISOString(), intentos: 0, subida: false,
}]
export async function guardarFoto() {
  const f: FotoPendiente = { ...guardadas[0], id: 'f' + (guardadas.length + 1) }
  guardadas = [...guardadas, f]
  return { ok: true as const, foto: f }
}
export async function fotosDe() { return guardadas }
export async function hayFotoDeLlegada() { return true }
export async function descartarFoto(id: string) { guardadas = guardadas.filter(f => f.id !== id) }
export async function olvidarFotosDe() { /* nada */ }
export async function imagenDe() { return PIXEL }
export async function subirFotos() { return 0 }
export async function cuantasFotosFaltan() { return guardadas.length }
export async function fotosPendientes() { return {} }

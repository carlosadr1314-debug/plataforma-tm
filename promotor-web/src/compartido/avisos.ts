import type { Horario } from './horario'

// =====================================================================
// Avisos, version navegador
//
// QUE SE PUEDE Y QUE NO
//
// Un navegador no sabe programar un aviso para dentro de dos horas y
// entregarlo con la aplicacion cerrada. Eso en el telefono lo hace el
// sistema operativo, y aqui no hay a quien pedirselo: si la pagina no
// esta viva, no corre nada. No es un pendiente de programacion, es
// como funcionan los navegadores.
//
// Entonces:
//
//   · avisarSalidaDeRadio  — SI. Pasa mientras el promotor trabaja,
//                            con la aplicacion abierta.
//   · avisarFinDeComida    — A MEDIAS. Se arma con un temporizador que
//                            solo vive mientras la pagina este
//                            despierta. Si el promotor bloquea el
//                            telefono durante su comida, no suena.
//   · programarAvisos      — NO. Son los de dos horas y una hora antes
//                            del check-in, y para esos la aplicacion
//                            esta cerrada por definicion.
//
// Lo que falta se resuelve con envios desde el servidor, y eso se
// decidio dejar para despues a proposito. Mientras tanto estas
// funciones existen y no hacen nada en vez de fingir: asi la pantalla
// que las llama no tiene que saber en que plataforma corre, y el dia
// que se monte el envio desde el servidor se cambia solo este archivo.
// =====================================================================

export const AVISO_COMIDA_MIN = 10

export async function permisoAvisos(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  try { return (await Notification.requestPermission()) === 'granted' }
  catch { return false }
}

async function mostrar(titulo: string, cuerpo: string, etiqueta: string) {
  if (!(await permisoAvisos())) return
  try {
    new Notification(titulo, { body: cuerpo, tag: etiqueta, lang: 'es' })
  } catch { /* algunos navegadores solo dejan desde el service worker */ }
}

/**
 * Los de dos horas y una hora antes del check-in. En el navegador no
 * se pueden programar: devuelve cero, que es el numero honesto de
 * avisos que quedaron puestos.
 */
export async function programarAvisos(_opciones: {
  primeraVisita: string | null
  horario: Horario | null
  yaHizoCheckIn: boolean
}): Promise<number> {
  return 0
}

export async function olvidarAvisos(): Promise<void> {
  // No hay nada programado que cancelar.
}

/** Se salio del radio con una visita abierta. Esto si llega. */
export async function avisarSalidaDeRadio(metros: number): Promise<void> {
  await mostrar(
    'Te alejaste del punto de venta',
    `Estás a unos ${Math.round(metros)} m. Si ya saliste, cierra tu visita; `
    + 'si no, regresa a la tienda.',
    'tm-radio',
  )
}

let temporizadorComida: ReturnType<typeof setTimeout> | null = null

/**
 * Diez minutos antes de que se acabe la comida. El temporizador vive
 * mientras la pagina este despierta; si el telefono se bloquea, el
 * navegador lo congela y el aviso no sale. El contador en pantalla
 * sigue siendo correcto porque se calcula contra la hora de inicio,
 * no contra este temporizador.
 */
export async function avisarFinDeComida(cuando: Date): Promise<void> {
  await olvidarAvisoDeComida()
  const falta = cuando.getTime() - Date.now()
  if (falta <= 0) return
  temporizadorComida = setTimeout(() => {
    mostrar('Tu comida está por terminar',
            `Te quedan ${AVISO_COMIDA_MIN} minutos.`, 'tm-comida')
  }, falta)
}

export async function olvidarAvisoDeComida(): Promise<void> {
  if (temporizadorComida !== null) {
    clearTimeout(temporizadorComida)
    temporizadorComida = null
  }
}

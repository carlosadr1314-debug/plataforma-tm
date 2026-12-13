// =====================================================================
// La ubicacion, con la del navegador por debajo
//
// Misma firma que expo-location para que jornada.ts y los modulos de
// radio corran sin tocarlos.
//
// UNA DIFERENCIA QUE IMPORTA Y NO SE PUEDE TAPAR: aqui no hay
// ubicacion en segundo plano. Cuando el promotor bloquea la pantalla
// o se cambia de aplicacion, el navegador congela la pagina y deja de
// llegar posicion. Lo que se reporta es el recorrido con la
// aplicacion a la vista, no el recorrido completo.
//
// El check-in por radio si funciona, porque para eso el promotor
// tiene la aplicacion abierta y en la mano.
// =====================================================================

export enum Accuracy {
  Lowest = 1, Low = 2, Balanced = 3, High = 4, Highest = 5, BestForNavigation = 6,
}

export type LocationObject = {
  coords: {
    latitude: number; longitude: number
    accuracy: number | null; altitude: number | null
    heading: number | null; speed: number | null
  }
  timestamp: number
  /**
   * En Android, expo-location avisa si la ubicacion viene de una
   * aplicacion que la falsea. El navegador NO lo dice y no hay forma
   * de averiguarlo: una extension o un telefono con ubicacion
   * simulada se ve igual que la real.
   *
   * Queda siempre en undefined, que la aplicacion trata como "no
   * simulada". Es una perdida real frente a la version de Android y
   * conviene tenerla presente: aqui el radio sirve para ordenar el
   * trabajo, no como prueba a prueba de malicia.
   */
  mocked?: boolean
}

export type LocationSubscription = { remove: () => void }

type Permiso = { granted: boolean; status: 'granted' | 'denied' | 'undetermined' }

const hayGps = () => typeof navigator !== 'undefined' && !!navigator.geolocation

function dePosicion(p: GeolocationPosition): LocationObject {
  return {
    coords: {
      latitude: p.coords.latitude,
      longitude: p.coords.longitude,
      accuracy: p.coords.accuracy ?? null,
      altitude: p.coords.altitude,
      heading: p.coords.heading,
      speed: p.coords.speed,
    },
    timestamp: p.timestamp,
  }
}

// El navegador no distingue "alta" de "equilibrada" como expo: solo
// tiene un interruptor. Se prende de Balanced para arriba, que es lo
// que la aplicacion pide cuando de verdad necesita precision.
const opciones = (acc?: Accuracy): PositionOptions => ({
  enableHighAccuracy: (acc ?? Accuracy.Balanced) >= Accuracy.Balanced,
  // Generoso a proposito. Adentro de una tienda, con techo y sin
  // satelites a la vista, el primer arreglo tarda; cortarlo a los 20
  // segundos lo daba por imposible cuando solo iba lento.
  timeout: 60_000,
  // Al arrancar vale una posicion reciente: sirve para que la barra
  // deje de decir que no se esta registrando mientras llega la fina.
  maximumAge: 60_000,
})

/**
 * Consulta el permiso sin pedirlo.
 *
 * El caso incomodo es WebKit —o sea todo iPhone, Chrome incluido, que
 * ahi por dentro es Safari— donde la API de permisos no responde por
 * la ubicacion. Antes se devolvia 'denegado' y la aplicacion le decia
 * al promotor que tenia el permiso apagado, con el permiso dado. Un
 * mensaje falso que lo manda a buscar en los ajustes del telefono
 * algo que ya esta bien.
 *
 * Cuando no se puede saber, se responde que si y se deja que el
 * vigilante lo averigue intentando. Si de verdad no hay permiso, no
 * llega posicion y la barra lo dice con el aviso de que no se esta
 * registrando, que es igual de visible y esta vez cierto.
 */
export async function getForegroundPermissionsAsync(): Promise<Permiso> {
  if (!hayGps()) return { granted: false, status: 'denied' }
  try {
    const p = await navigator.permissions.query({ name: 'geolocation' as PermissionName })
    if (p.state === 'granted') return { granted: true, status: 'granted' }
    if (p.state === 'denied') return { granted: false, status: 'denied' }
    // 'prompt': todavia no lo ha dado. No se pide aqui, que seria
    // abrirle una ventana de permiso nada mas al abrir la aplicacion.
    return { granted: false, status: 'undetermined' }
  } catch {
    return { granted: true, status: 'undetermined' }
  }
}

/**
 * Pedirlo es intentar leer la posicion: el navegador enseña su
 * ventana la primera vez y recuerda la respuesta.
 */
export async function requestForegroundPermissionsAsync(): Promise<Permiso> {
  if (!hayGps()) return { granted: false, status: 'denied' }
  try {
    await getCurrentPositionAsync({ accuracy: Accuracy.Balanced })
    return { granted: true, status: 'granted' }
  } catch {
    const ya = await getForegroundPermissionsAsync()
    return ya.status === 'granted' ? ya : { granted: false, status: 'denied' }
  }
}

export function getCurrentPositionAsync(
  o?: { accuracy?: Accuracy },
): Promise<LocationObject> {
  return new Promise((resolver, rechazar) => {
    if (!hayGps()) { rechazar(new Error('Este navegador no da ubicación')); return }
    navigator.geolocation.getCurrentPosition(
      p => resolver(dePosicion(p)),
      e => rechazar(new Error(e.message || 'No se pudo obtener la ubicación')),
      opciones(o?.accuracy),
    )
  })
}

/**
 * El navegador avisa cuando se mueve, no cada tantos segundos ni cada
 * tantos metros. Esos dos filtros se aplican aqui para que el
 * comportamiento sea el mismo que en la nativa, y sobre todo para no
 * llenar la cola con cien puntos del mismo lugar.
 */
export async function watchPositionAsync(
  o: { accuracy?: Accuracy; timeInterval?: number; distanceInterval?: number },
  alLlegar: (p: LocationObject) => void,
): Promise<LocationSubscription> {
  if (!hayGps()) return { remove() {} }

  let ultimoEn = 0
  let ultima: LocationObject | null = null

  const id = navigator.geolocation.watchPosition(
    bruto => {
      const p = dePosicion(bruto)
      const ahora = Date.now()

      if (o.timeInterval && ahora - ultimoEn < o.timeInterval) return

      if (o.distanceInterval && ultima) {
        if (metros(ultima, p) < o.distanceInterval) return
      }

      ultimoEn = ahora
      ultima = p
      alLlegar(p)
    },
    () => { /* un error puntual no tumba la vigilancia */ },
    opciones(o.accuracy),
  )

  return { remove: () => navigator.geolocation.clearWatch(id) }
}

/** Haversine. Vive aqui y no en radio.ts para no cambiar lo compartido. */
function metros(a: LocationObject, b: LocationObject): number {
  const R = 6_371_000
  const rad = (g: number) => (g * Math.PI) / 180
  const dLat = rad(b.coords.latitude - a.coords.latitude)
  const dLng = rad(b.coords.longitude - a.coords.longitude)
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.coords.latitude)) * Math.cos(rad(b.coords.latitude))
      * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

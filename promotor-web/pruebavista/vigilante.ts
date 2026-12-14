import { watchPositionAsync, Accuracy } from '../src/adaptadores/expo-location'

// Prueba del filtro del vigilante con el promotor QUIETO, que es el
// caso que fallaba: parado frente a un anaquel no se mueve 40 m, y
// antes eso lo dejaba sin un solo punto despues del primero.
const linea: string[] = []
const di = (s: string) => {
  linea.push(s)
  const e = document.getElementById('salida'); if (e) e.textContent = linea.join('\n')
}

// Se finge el GPS: reporta cada segundo, siempre el mismo lugar.
let reloj = 0
const w = globalThis as unknown as { __t?: number }
Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
  watchPosition(ok: (p: unknown) => void) {
    const id = setInterval(() => {
      reloj += 1000
      w.__t = reloj
      ok({ coords: { latitude: 19.3, longitude: -99.13, accuracy: 8,
                     altitude: null, heading: null, speed: null },
           timestamp: Date.now() })
    }, 4)
    return id as unknown as number
  },
  clearWatch(id: number) { clearInterval(id) },
} })

// Y el reloj, para no esperar minutos de verdad.
const ahoraReal = Date.now
Date.now = () => (w.__t ?? 0) + 1_700_000_000_000

const recibidos: number[] = []
const sub = await watchPositionAsync(
  { accuracy: Accuracy.High, timeInterval: 60_000, distanceInterval: 40 },
  () => { recibidos.push(w.__t ?? 0) },
)

// Se dejan correr diez minutos de reloj fingido.
await new Promise(r => setTimeout(r, 3000))
sub.remove()
Date.now = ahoraReal

const minutos = Math.round((w.__t ?? 0) / 60000)
di(`Reloj simulado: ${minutos} minutos, quieto en el mismo lugar.`)
di(`Puntos recibidos: ${recibidos.length}`)
di(`En los minutos: ${recibidos.map(t => Math.round(t / 60000)).join(', ')}`)
const esperados = minutos
const bien = recibidos.length >= esperados - 1 && recibidos.length <= esperados + 1
di('')
di(bien
  ? 'OK  manda un punto por minuto aunque no se mueva'
  : `FALLO  esperaba ~${esperados} puntos y llegaron ${recibidos.length}`)

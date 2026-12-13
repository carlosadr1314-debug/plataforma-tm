import { useCallback, useEffect, useRef, useState } from 'react'

// =====================================================================
// Lector de codigo de barras, version navegador
//
// Dos decisiones que importan en el piso de tienda, las mismas que en
// la aplicacion nativa:
//
//   · Se puede escribir a mano. Un codigo rayado o un empaque
//     maltratado no se leen nunca, y dejar al promotor sin salida
//     frente a un anaquel es peor que un codigo tecleado.
//   · Al leer uno se cierra de inmediato. Si siguiera escaneando, el
//     ultimo codigo que pasara por el cuadro ganaria, y no es
//     necesariamente el que apuntaba.
//
// LO QUE EL NAVEGADOR NO DA
//
// La nativa lee el codigo con la camara de Expo, que trae el lector
// adentro. En el navegador el equivalente es BarcodeDetector, y
// WebKit NO LO TRAE: ni Safari ni Chrome de iPhone, porque todos los
// navegadores de iPhone son Safari por dentro.
//
// Asi que aqui hay dos caminos de verdad, no uno con adorno:
//
//   Android / Chrome de escritorio   camara y lectura automatica
//   iPhone                           captura a mano, y se dice
//
// Meter una libreria de lectura en JavaScript resolveria iPhone, pero
// son entre 200 y 500 KB que bajarian TODOS los promotores, incluidos
// los de Android que no la necesitan, en la red de una tienda. No se
// mete a la ligera: se mete el dia que haya promotores de iPhone
// escaneando seguido, y cargada aparte, solo cuando haga falta.
//
// Mientras tanto la pantalla no finge. Donde no hay lector no sale un
// boton de escanear que falla: sale el campo, con la razon.
// =====================================================================

/** Los que se usan en punto de venta. Los demas solo dan falsos positivos. */
const TIPOS = [
  'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code',
]

type Detector = {
  detect: (origen: CanvasImageSource) => Promise<{ rawValue: string }[]>
}
type ConstructorDetector = {
  new (opciones?: { formats?: string[] }): Detector
  getSupportedFormats?: () => Promise<string[]>
}

const hayLector = (): ConstructorDetector | null => {
  const g = globalThis as unknown as { BarcodeDetector?: ConstructorDetector }
  return typeof g.BarcodeDetector === 'function' ? g.BarcodeDetector : null
}

export default function LectorCodigo({ valor, onCambio }: {
  valor: unknown
  onCambio: (v: string | null) => void
}) {
  const [abierto, setAbierto] = useState(false)
  const [aMano, setAMano] = useState(false)
  const [escrito, setEscrito] = useState('')
  const [fallo, setFallo] = useState('')

  const actual = typeof valor === 'string' && valor !== '' ? valor : null
  const sePuedeEscanear = hayLector() !== null
    && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

  function abrirManual() {
    setEscrito(actual ?? '')
    setFallo('')
    setAMano(v => !v)
  }

  function guardarManual() {
    const limpio = escrito.trim()
    onCambio(limpio === '' ? null : limpio)
    setAMano(false)
  }

  return (
    <div>
      {actual && (
        <div className="codigo-leido">
          <p className="codigo-rotulo">CÓDIGO</p>
          <p className="codigo-valor cifras">{actual}</p>
        </div>
      )}

      {fallo !== '' && <p className="aviso-texto" role="status">{fallo}</p>}

      <div className="codigo-botones">
        {sePuedeEscanear && (
          <button type="button" className="btn"
                  onClick={() => { setFallo(''); setAbierto(true) }}>
            {actual ? 'ESCANEAR OTRO' : 'ESCANEAR'}
          </button>
        )}
        <button type="button" className="btn sec" onClick={abrirManual}>
          A MANO
        </button>
      </div>

      {!sePuedeEscanear && !aMano && (
        <p className="ayuda">
          Este navegador no puede leer códigos con la cámara. Escríbelo a mano
          tal como viene impreso.
        </p>
      )}

      {aMano && (
        <div className="codigo-mano">
          <label className="etiqueta" htmlFor="codigo-a-mano">
            Escríbelo tal como viene impreso
          </label>
          <input id="codigo-a-mano" className="campo-texto cifras" type="text"
                 inputMode="numeric" autoComplete="off" value={escrito}
                 onChange={e => setEscrito(e.target.value)} />
          <div className="codigo-botones">
            <button type="button" className="btn sec"
                    onClick={() => setAMano(false)}>CANCELAR</button>
            <button type="button" className="btn" onClick={guardarManual}>GUARDAR</button>
          </div>
        </div>
      )}

      {abierto && (
        <Camara
          onLeido={cod => { setAbierto(false); onCambio(cod) }}
          onCerrar={() => setAbierto(false)}
          onFallo={m => { setAbierto(false); setFallo(m); setEscrito(actual ?? ''); setAMano(true) }}
        />
      )}
    </div>
  )
}

/**
 * El visor. Se monta solo mientras esta abierto para que la camara se
 * apague sola al cerrar: una camara encendida de mas se come la
 * bateria y enciende la luz del telefono, y el promotor cree que la
 * aplicacion lo esta grabando.
 */
function Camara({ onLeido, onCerrar, onFallo }: {
  onLeido: (codigo: string) => void
  onCerrar: () => void
  onFallo: (mensaje: string) => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const vivo = useRef(true)
  const [listo, setListo] = useState(false)

  const avisarFallo = useRef(onFallo)
  avisarFallo.current = onFallo
  const avisarLeido = useRef(onLeido)
  avisarLeido.current = onLeido

  const cerrar = useCallback(() => { vivo.current = false; onCerrar() }, [onCerrar])

  useEffect(() => {
    vivo.current = true
    let flujo: MediaStream | null = null
    let reloj: ReturnType<typeof setInterval> | null = null

    ;(async () => {
      const Lector = hayLector()
      if (!Lector) { avisarFallo.current('Este navegador no puede leer códigos.'); return }

      try {
        flujo = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } }, audio: false,
        })
      } catch {
        avisarFallo.current('No se pudo abrir la cámara. Revisa que le hayas dado '
          + 'permiso a este sitio, o escribe el código a mano.')
        return
      }
      if (!vivo.current) { flujo.getTracks().forEach(t => t.stop()); return }

      const v = video.current
      if (!v) { flujo.getTracks().forEach(t => t.stop()); return }
      v.srcObject = flujo
      try { await v.play() } catch { /* algunos navegadores ya lo arrancaron */ }
      if (vivo.current) setListo(true)

      // Solo los formatos que el navegador dice soportar: pedir uno
      // que no conoce hace que el constructor truene entero.
      let formatos = TIPOS
      try {
        const soportados = await Lector.getSupportedFormats?.()
        if (soportados?.length) formatos = TIPOS.filter(t => soportados.includes(t))
      } catch { /* se queda con la lista completa */ }
      if (formatos.length === 0) formatos = TIPOS

      const detector = new Lector({ formats: formatos })

      // Cada 250 ms y no en cada cuadro: leer 60 veces por segundo
      // calienta el telefono sin leer un codigo mas rapido.
      let ocupado = false
      reloj = setInterval(async () => {
        if (!vivo.current || ocupado || !video.current) return
        ocupado = true
        try {
          const hallados = await detector.detect(video.current)
          const codigo = hallados.find(h => h.rawValue)?.rawValue
          if (codigo && vivo.current) {
            vivo.current = false
            avisarLeido.current(codigo)
          }
        } catch { /* un cuadro borroso no es un error */ }
        finally { ocupado = false }
      }, 250)
    })()

    return () => {
      vivo.current = false
      if (reloj) clearInterval(reloj)
      if (flujo) flujo.getTracks().forEach(t => t.stop())
    }
  }, [])

  // Escape cierra, igual que en Dialogo.
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrar() }
    document.addEventListener('keydown', alTeclear)
    return () => document.removeEventListener('keydown', alTeclear)
  }, [cerrar])

  return (
    <div className="visor" role="dialog" aria-modal="true" aria-label="Escanear código">
      <video ref={video} className="visor-video" playsInline muted />
      <div className="visor-marco" aria-hidden="true" />
      <p className="visor-ayuda">
        {listo ? 'Apunta al código de barras' : 'Abriendo la cámara…'}
      </p>
      <button type="button" className="btn sec visor-cerrar" onClick={cerrar}>
        CANCELAR
      </button>
    </div>
  )
}

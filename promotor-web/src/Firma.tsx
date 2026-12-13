import { useCallback, useRef, useState } from 'react'
import { serializar, leerFirma } from './compartido/reglasFormulario'

// =====================================================================
// Firma, version navegador
//
// El recuadro donde se firma. El FORMATO de lo que se guarda no esta
// aqui: vive en compartido/reglasFormulario.ts, el mismo archivo que
// usa la aplicacion nativa y que explica por que son trazos y no una
// imagen. Asi una firma hecha en iPhone y una hecha en Android se leen
// igual en la oficina.
//
// POR QUE EVENTOS DE PUNTERO Y NO DE TACTO
//
// Los eventos de puntero cubren dedo, lapiz y raton con el mismo
// codigo. Importa mas de lo que parece: el supervisor que abre esto en
// una laptop para probar tiene que poder firmar con el raton, y el
// promotor con tableta puede traer lapiz.
//
// setPointerCapture es lo que hace que el trazo no se corte cuando el
// dedo se sale del recuadro: sin el, el navegador le entrega el gesto
// a lo que haya debajo y la firma queda partida. Y touch-action: none
// en el CSS es lo que impide que la pagina se desplace mientras firma,
// que es el equivalente de bloquear el scroll en la nativa.
// =====================================================================

export default function Firma({ valor, onCambio }: {
  valor: unknown
  onCambio: (v: string | null) => void
}) {
  const guardada = leerFirma(valor)
  const [trazos, setTrazos] = useState<string[]>(guardada?.t ?? [])
  const [enCurso, setEnCurso] = useState('')

  const caja = useRef<SVGSVGElement>(null)
  const actual = useRef('')
  const dibujando = useRef(false)

  /** Coordenadas dentro del recuadro, no de la pagina. */
  const punto = useCallback((e: React.PointerEvent) => {
    const r = caja.current?.getBoundingClientRect()
    if (!r) return null
    return {
      x: +(e.clientX - r.left).toFixed(1),
      y: +(e.clientY - r.top).toFixed(1),
      w: Math.round(r.width),
      h: Math.round(r.height),
    }
  }, [])

  const medida = useRef({ w: guardada?.w ?? 0, h: guardada?.h ?? 0 })

  function empezar(e: React.PointerEvent) {
    const p = punto(e)
    if (!p) return
    medida.current = { w: p.w, h: p.h }
    dibujando.current = true
    actual.current = `M${p.x},${p.y}`
    setEnCurso(actual.current)
    // El puntero queda amarrado a este elemento hasta que se suelte.
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* da igual */ }
  }

  function mover(e: React.PointerEvent) {
    if (!dibujando.current) return
    const p = punto(e)
    if (!p) return
    actual.current += ` L${p.x},${p.y}`
    setEnCurso(actual.current)
  }

  function soltar() {
    if (!dibujando.current) return
    dibujando.current = false
    const t = actual.current
    actual.current = ''
    setEnCurso('')
    // Un toque sin arrastre no es un trazo: sin esto, rozar el
    // recuadro dejaria un punto y la firma contaria como puesta.
    if (!t || !t.includes(' L')) return

    const todos = [...trazos, t]
    setTrazos(todos)
    onCambio(serializar({ w: medida.current.w, h: medida.current.h, t: todos }))
  }

  function borrar() {
    setTrazos([])
    setEnCurso('')
    actual.current = ''
    dibujando.current = false
    onCambio(null)
  }

  const vacia = trazos.length === 0 && enCurso === ''

  return (
    <div className="firma">
      <svg ref={caja} className="firma-lienzo" role="img"
           aria-label={vacia ? 'Recuadro para firmar, vacío' : 'Firma capturada'}
           onPointerDown={empezar} onPointerMove={mover}
           onPointerUp={soltar} onPointerCancel={soltar}>
        {trazos.map((d, i) => (
          <path key={i} d={d} stroke="currentColor" strokeWidth="2.5"
                strokeLinecap="round" strokeLinejoin="round" fill="none" />
        ))}
        {enCurso !== '' && (
          <path d={enCurso} stroke="currentColor" strokeWidth="2.5"
                strokeLinecap="round" strokeLinejoin="round" fill="none" />
        )}
      </svg>

      {vacia && <p className="firma-marca" aria-hidden="true">Firma aquí con el dedo</p>}

      <button type="button" className="enlace" onClick={borrar} disabled={vacia}>
        Borrar y volver a firmar
      </button>
    </div>
  )
}

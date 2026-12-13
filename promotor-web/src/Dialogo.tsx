import { useEffect, useRef, type ReactNode } from 'react'

// =====================================================================
// Diálogo propio
//
// POR QUE NO alert() NI confirm()
//
// En iPhone, Safari ofrece "Suprimir diálogos" en cuanto salen dos
// seguidos. Si el promotor lo acepta —y lo va a aceptar, porque suena
// a quitarse una molestia— confirm() deja de preguntar y devuelve
// "no" de inmediato. Resultado: el boton de cerrar sesion deja de
// funcionar y la aplicacion parece descompuesta, hasta que recarga la
// pagina. Lo vimos en campo.
//
// Aparte, los dialogos del navegador congelan todo mientras estan
// abiertos, no se pueden leer con lector de pantalla como parte de la
// aplicacion, y se ven como una pagina de los noventa.
//
// Este es un dialogo normal: se puede cerrar con Escape, atrapa el
// foco mientras esta abierto y lo devuelve al salir.
// =====================================================================

export type Accion = {
  texto: string
  onPress?: () => void
  /** El de peso visual. Solo uno por dialogo. */
  principal?: boolean
}

export default function Dialogo({ titulo, children, acciones, onCerrar }: {
  titulo: string
  children?: ReactNode
  acciones: Accion[]
  onCerrar: () => void
}) {
  const caja = useRef<HTMLDivElement>(null)
  const antes = useRef<HTMLElement | null>(null)

  useEffect(() => {
    antes.current = document.activeElement as HTMLElement | null
    // El foco entra al dialogo: si no, quien usa teclado o lector de
    // pantalla se queda navegando la pantalla de atras.
    caja.current?.querySelector('button')?.focus()

    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onCerrar(); return }
      if (e.key !== 'Tab' || !caja.current) return

      const focos = caja.current.querySelectorAll<HTMLElement>(
        'button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])')
      if (focos.length === 0) return
      const primero = focos[0]
      const ultimo = focos[focos.length - 1]

      // El tabulador da la vuelta dentro del dialogo en vez de
      // escaparse a lo que hay detras.
      if (e.shiftKey && document.activeElement === primero) {
        e.preventDefault(); ultimo.focus()
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault(); primero.focus()
      }
    }

    document.addEventListener('keydown', alTeclear)
    return () => {
      document.removeEventListener('keydown', alTeclear)
      antes.current?.focus?.()
    }
  }, [onCerrar])

  return (
    <div className="velo" onClick={e => { if (e.target === e.currentTarget) onCerrar() }}>
      <div className="dialogo" ref={caja} role="dialog" aria-modal="true"
           aria-labelledby="dialogo-titulo">
        <h2 className="titulo" id="dialogo-titulo">{titulo}</h2>
        {children}
        <div className="barra-botones">
          {acciones.map((a, i) => (
            <button key={i} type="button"
                    className={'btn' + (a.principal ? '' : ' sec')}
                    onClick={() => { a.onPress?.(); }}>
              {a.texto}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

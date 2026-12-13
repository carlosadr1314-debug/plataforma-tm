import { useCallback, useEffect, useState } from 'react'

// =====================================================================
// Registrar el service worker y avisar cuando hay version nueva
//
// El service worker esta en sw-plantilla.js, y ahi se explica que hace
// y por que no se actualiza solo. Este archivo es el otro lado: lo
// registra, se entera de que ya bajo una version nueva, y le da a la
// pantalla la forma de aplicarla cuando el promotor acepte.
//
// EL REGISTRO VIVE AQUI AFUERA, NO ADENTRO DE UNA PANTALLA
//
// Primero lo puse adentro del itinerario, que es donde se iba a
// enseñar el aviso. Resultado: no se registraba nunca. El itinerario
// solo se monta DESPUES de iniciar sesion, y un promotor que abre la
// aplicacion sin señal se queda en la pantalla de acceso —justo la
// que tiene que funcionar sin red— sin service worker que se la
// sirva. Se vio probando sin señal en el navegador, no leyendo el
// codigo.
//
// Asi que el registro se hace una vez al arrancar, desde main.tsx, y
// el estado vive en este modulo. La pantalla solo se suscribe.
//
// La recarga ocurre UNA sola vez, cuando el service worker nuevo toma
// el control. Sin ese seguro, dos pestañas abiertas pueden mandarse
// recargas entre ellas y quedarse en un ciclo.
// =====================================================================

let registro: ServiceWorkerRegistration | null = null
let hayNueva = false
let recargando = false
const oyentes = new Set<() => void>()

function avisar(v: boolean) {
  if (hayNueva === v) return
  hayNueva = v
  oyentes.forEach(f => f())
}

/** Se llama una vez al arrancar, desde main.tsx. */
export function registrarServiceWorker(): void {
  // En desarrollo no: un service worker sirviendo archivos viejos
  // mientras uno edita es media hora de confusion por cada minuto que
  // ahorra.
  if (!import.meta.env.PROD) return
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (recargando) return
    recargando = true
    window.location.reload()
  })

  // Despues de que cargue la pagina: registrarlo antes compite por la
  // red con los archivos que la pantalla necesita para pintarse.
  const arrancar = async () => {
    try {
      const r = await navigator.serviceWorker.register(
        import.meta.env.BASE_URL + 'sw.js',
        { scope: import.meta.env.BASE_URL },
      )
      registro = r

      // Ya habia una esperando de antes: pudo quedarse ahi de la
      // sesion pasada si el promotor cerro sin aceptarla.
      if (r.waiting && navigator.serviceWorker.controller) avisar(true)

      r.addEventListener('updatefound', () => {
        const nuevo = r.installing
        if (!nuevo) return
        nuevo.addEventListener('statechange', () => {
          // installed CON un controlador ya presente quiere decir
          // "hay version nueva". Sin controlador quiere decir que es
          // la primera instalacion, que no se anuncia: no hay nada
          // que actualizar todavia.
          if (nuevo.state === 'installed' && navigator.serviceWorker.controller) {
            avisar(true)
          }
        })
      })
    } catch {
      // Sin service worker la aplicacion funciona igual mientras haya
      // señal. No es para avisarle al promotor.
    }
  }

  if (document.readyState === 'complete') void arrancar()
  else window.addEventListener('load', () => { void arrancar() }, { once: true })
}

export type Actualizacion = {
  /** Si ya bajo una version nueva y esta esperando. */
  hayNueva: boolean
  /** Aplicarla. La pantalla se recarga sola en cuanto toma el control. */
  aplicar: () => void
  /** Preguntar si hay version nueva. Lo llama el boton de actualizar. */
  buscar: () => Promise<void>
}

export function useActualizacion(): Actualizacion {
  const [, repintar] = useState(0)

  useEffect(() => {
    const f = () => repintar(n => n + 1)
    oyentes.add(f)
    return () => { oyentes.delete(f) }
  }, [])

  const aplicar = useCallback(() => {
    const esperando = registro?.waiting
    if (!esperando) { window.location.reload(); return }
    esperando.postMessage('activar-ya')
    // No se recarga aqui: se recarga cuando el nuevo tome el control,
    // que es cuando de verdad cambiaron los archivos.
  }, [])

  const buscar = useCallback(async () => {
    try { await registro?.update() } catch { /* sin red, ni modo */ }
  }, [])

  return { hayNueva, aplicar, buscar }
}

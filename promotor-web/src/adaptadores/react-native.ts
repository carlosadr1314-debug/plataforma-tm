// =====================================================================
// Lo poquito de React Native que usan los modulos compartidos
//
// jornada.ts escucha AppState para saber cuando el promotor vuelve a
// la aplicacion: es el mejor momento para reintentar lo que quedo en
// la cola y para preguntar si el supervisor ya contesto.
//
// En el navegador el equivalente exacto es visibilitychange. No es
// una aproximacion: en un telefono, cambiar de pestaña o bloquear la
// pantalla dispara 'hidden', y volver dispara 'visible'.
// =====================================================================

type Estado = 'active' | 'background' | 'inactive'
type Oyente = (estado: Estado) => void

export const AppState = {
  get currentState(): Estado {
    return document.visibilityState === 'visible' ? 'active' : 'background'
  },

  addEventListener(evento: 'change', oyente: Oyente) {
    if (evento !== 'change') return { remove() {} }
    const fn = () => oyente(
      document.visibilityState === 'visible' ? 'active' : 'background')
    document.addEventListener('visibilitychange', fn)
    return { remove: () => document.removeEventListener('visibilitychange', fn) }
  },
}

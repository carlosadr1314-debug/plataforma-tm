import { c, TOCABLE, SEPARACION } from './compartido/tema'

// =====================================================================
// El tema, pasado a variables de CSS
//
// Los colores NO se escriben aqui: se leen de compartido/tema.ts, que
// es el mismo archivo que pinta la aplicacion nativa. Si algun dia se
// ajusta un tono por contraste, se ajusta una vez y cambia en los dos
// lados. Copiar la paleta a un .css habria sido mas comodo hoy y una
// fuente de divergencia a partir de mañana.
// =====================================================================

export function aplicarTema(): void {
  const r = document.documentElement.style
  for (const [nombre, valor] of Object.entries(c)) {
    // azulSuave -> --azul-suave
    r.setProperty('--' + nombre.replace(/([A-Z])/g, '-$1').toLowerCase(), valor)
  }
  r.setProperty('--tocable', TOCABLE + 'px')
  r.setProperty('--separacion', SEPARACION + 'px')
}

export { c }

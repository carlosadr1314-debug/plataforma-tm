// =====================================================================
// Por que fallo
//
// Todas las llamadas al servidor decian lo mismo cuando algo salia
// mal: "revisa que tengas senal". Cuando el problema era otro —un
// permiso de la base, una cuenta sin organizacion, una regla que
// rechaza— el promotor revisaba su senal, la encontraba bien, y
// volvia a intentar en vano. Y quien da soporte se quedaba sin nada
// que leer.
//
// Aqui se separan las dos cosas: lo que el promotor puede resolver
// solo (moverse a donde haya senal) y lo que tiene que reportar.
// =====================================================================

export type ErrorServidor =
  { message?: string; code?: string; details?: string; hint?: string } | null | undefined

// Como se ven los fallos de red en React Native y en supabase-js.
const DE_RED = [
  'network request failed',
  'failed to fetch',
  'network error',
  'timeout',
  'timed out',
  'econnrefused',
  'econnreset',
  'enotfound',
  'aborted',
  'load failed',
]

export function esFalloDeRed(e: ErrorServidor): boolean {
  const t = String(e?.message ?? '').toLowerCase()
  return DE_RED.some(s => t.includes(s))
}

/**
 * El mensaje que ve el promotor. `accion` se escribe en infinitivo y
 * en minuscula: "hacer el check-in", "cerrar la jornada".
 */
export function porQueFallo(e: ErrorServidor, accion: string): string {
  if (esFalloDeRed(e)) {
    return `No se pudo ${accion}. Revisa que tengas señal e inténtalo otra vez.`
  }

  const detalle = String(e?.message ?? '').trim()
  if (!detalle) {
    return `No se pudo ${accion}. Inténtalo otra vez; si vuelve a pasar, repórtalo.`
  }

  // Se le ensena el texto del servidor a proposito. Es feo, pero es lo
  // unico que convierte un "no me deja" en un reporte que sirve.
  const codigo = e?.code ? ` (${e.code})` : ''
  return `No se pudo ${accion}. Repórtalo con este detalle: ${detalle}${codigo}`
}

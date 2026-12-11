import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useSesion, puede } from './sesion'

// =====================================================================
// Cuantas salidas anticipadas estan esperando respuesta
//
// Desde la migracion 022, un promotor con una solicitud pendiente NO
// puede cerrar su jornada hasta que alguien le conteste. Si el aviso
// viviera solo dentro de la pantalla de Jornadas, al supervisor le
// bastaria con andar en otra pagina para dejar a alguien esperando sin
// enterarse. Por eso el conteo va en el menu, visible desde donde sea.
//
// Es sondeo y no tiempo real a proposito: una suscripcion que se cae
// sin avisar deja el contador en cero para siempre, que es peor que
// preguntar cada medio minuto.
// =====================================================================

const CADA_MS = 30_000

export function useSalidasPendientes(): number {
  const { perfil } = useSesion()
  const autoriza = puede(perfil, 'gestionar_itinerarios')
  const [cuantas, setCuantas] = useState(0)

  useEffect(() => {
    if (!autoriza) { setCuantas(0); return }
    let vivo = true

    const contar = async () => {
      const { count } = await supabase.from('solicitud_salida')
        .select('id', { count: 'exact', head: true })
        .eq('estado', 'pendiente')
      if (vivo) setCuantas(count ?? 0)
    }

    contar()
    const t = setInterval(contar, CADA_MS)
    // Volver a la pestaña es buen momento para preguntar: pudo haber
    // llegado una mientras el supervisor andaba en otra cosa.
    const alVolver = () => { if (document.visibilityState === 'visible') contar() }
    document.addEventListener('visibilitychange', alVolver)

    return () => {
      vivo = false
      clearInterval(t)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [autoriza])

  return cuantas
}

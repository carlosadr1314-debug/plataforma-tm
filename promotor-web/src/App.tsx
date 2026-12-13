import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, faltanLlaves } from './compartido/supabase'
import { useActualizacion } from './actualizacion'
import Login from './Login'
import Itinerario from './Itinerario'

/**
 * El aviso de version nueva. Va aqui arriba y no adentro del
 * itinerario porque tambien aplica en la pantalla de acceso: si el
 * promotor todavia no entra, la version que corra cuando entre debe
 * ser la de hoy.
 */
function FranjaVersion() {
  const nueva = useActualizacion()
  if (!nueva.hayNueva) return null
  return (
    <div className="franja-version" role="status">
      <span>Hay una versión nueva de la aplicación.</span>
      <button type="button" className="btn sec chico" onClick={nueva.aplicar}>
        ACTUALIZAR
      </button>
    </div>
  )
}

export default function App() {
  const [sesion, setSesion] = useState<Session | null>(null)
  const [revisando, setRevisando] = useState(true)

  useEffect(() => {
    if (faltanLlaves) { setRevisando(false); return }
    supabase.auth.getSession().then(({ data }) => {
      setSesion(data.session)
      setRevisando(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSesion(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  // Compilada sin las llaves de Supabase. No es algo que el promotor
  // pueda resolver, asi que se le dice a quien si puede.
  if (faltanLlaves) {
    return (
      <div className="pantalla centrado">
        <div className="caja" style={{ textAlign: 'center' }}>
          <h1 className="titulo">Falta configurar la aplicación</h1>
          <p className="ayuda">
            Esta versión se publicó sin la conexión al servidor. No es una falla
            de tu teléfono. Repórtalo a soporte y pide la versión corregida.
          </p>
        </div>
      </div>
    )
  }

  if (revisando) {
    return (
      <div className="pantalla centrado">
        <span className="cargando" role="status" aria-label="Abriendo" />
      </div>
    )
  }

  return (
    <>
      <FranjaVersion />
      {sesion ? <Itinerario /> : <Login />}
    </>
  )
}

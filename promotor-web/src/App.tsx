import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, faltanLlaves } from './compartido/supabase'
import Login from './Login'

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

  if (!sesion) return <Login />

  // Lo que sigue: el itinerario del dia. Por ahora, la constancia de
  // que la sesion quedo abierta de verdad contra la base.
  return (
    <div className="pantalla">
      <div className="marca">PLATAFORMA TM</div>
      <div className="sub-marca">Aplicación del promotor</div>
      <div className="caja">
        <h1 className="titulo">Sesión iniciada</h1>
        <p className="ayuda">
          Entraste correctamente. El itinerario del día es lo siguiente que
          se va a construir aquí.
        </p>
        <button type="button" className="btn sec"
                onClick={() => supabase.auth.signOut()}>
          CERRAR SESIÓN
        </button>
      </div>
    </div>
  )
}

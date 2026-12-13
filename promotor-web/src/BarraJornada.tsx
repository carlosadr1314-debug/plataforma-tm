import { useCallback, useEffect, useState } from 'react'
import { useJornada } from './compartido/jornada'
import {
  horarioDeHoy, limiteCheckIn, efectivas, enHoras, hhmm, hoyALas, fechaLocal,
  type Horario,
} from './compartido/horario'
import { sincronizar } from './compartido/sinSenal'

// =====================================================================
// La barra de la jornada
//
// Es lo primero que ve el promotor al abrir y lo que lo acompaña todo
// el dia: a que hora entra, cuanto lleva, su comida, y el boton de
// terminar. Toda la logica —check-in, comida, cierre, salida
// anticipada— viene de compartido/jornada.ts, el mismo archivo que
// corre en Android. Aqui solo se dibuja.
// =====================================================================

const RETRASO_MIN = 20

export default function BarraJornada({ dia, primeraVisita }: {
  dia: ReturnType<typeof useJornada>
  primeraVisita: string | null
}) {
  const [horario, setHorario] = useState<Horario | null | undefined>(undefined)
  const [volviendo, setVolviendo] = useState(false)

  // El dialogo de salida anticipada.
  const [pidiendo, setPidiendo] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [errorSol, setErrorSol] = useState('')

  const {
    estado, jornada, pendientes, ultimo, aviso, listo, comida, comidaTomada,
    solicitud,
    checkInSeguridad, cerrar, empezarComida, terminarComida, pedirSalida,
  } = dia

  // Se vuelve a pedir, no se pide una sola vez: si le asignan el
  // horario despues de que abrio, tiene que aparecer sin reiniciar.
  const traerHorario = useCallback(() => {
    horarioDeHoy(fechaLocal()).then(setHorario).catch(() => setHorario(undefined))
  }, [])

  useEffect(() => {
    traerHorario()
    const alVolver = () => {
      if (document.visibilityState === 'visible') traerHorario()
    }
    document.addEventListener('visibilitychange', alVolver)
    return () => document.removeEventListener('visibilitychange', alVolver)
  }, [traerHorario])

  useEffect(() => { if (estado === 'abierta') traerHorario() }, [estado, traerHorario])

  const abierta = estado === 'abierta'
  const terminada = estado === 'terminada'
  const enComida = !!comida

  function intentarCerrar() {
    const salida = horario ? hoyALas(horario.salida) : null
    const antes = !!salida && Date.now() < salida.getTime()

    if (!antes || solicitud?.estado === 'aprobada') { cerrar(); return }

    if (solicitud?.estado === 'pendiente') {
      alert('Ya mandaste tu solicitud y tu supervisor todavía no contesta. '
        + 'En cuanto la autorice vas a poder cerrar tu jornada desde aquí.')
      return
    }

    const faltan = Math.ceil((salida!.getTime() - Date.now()) / 60_000)
    const seguir = confirm(
      `Todavía no acaba tu horario.\n\nTu salida es a las ${hhmm(horario!.salida)} `
      + `y faltan ${enHoras(faltan)}. `
      + (solicitud?.estado === 'rechazada'
          ? 'Tu solicitud anterior no fue autorizada. Puedes volver a pedirlo.'
          : 'Si tienes que irte antes, pídele autorización a tu supervisor.')
      + '\n\n¿Quieres pedir autorización para salir?')
    if (seguir) { setMotivo(''); setErrorSol(''); setPidiendo(true) }
  }

  const enviarSolicitud = useCallback(async () => {
    if (enviando) return
    const limpio = motivo.trim()
    // La base pide diez caracteres. Se revisa aqui tambien para que no
    // pierda el viaje al servidor por un motivo de dos letras.
    if (limpio.length < 10) {
      setErrorSol('Escribe el motivo con un poco más de detalle. '
        + 'Es lo que va a leer tu supervisor.')
      return
    }
    setEnviando(true)
    const ok = await pedirSalida(limpio)
    setEnviando(false)
    if (ok) { setPidiendo(false); sincronizar().catch(() => {}) }
    else setErrorSol('No se pudo enviar. Revisa que tengas señal e inténtalo otra vez.')
  }, [motivo, enviando, pedirSalida])

  async function volverDeComer() {
    if (volviendo) return
    setVolviendo(true)
    await terminarComida()
    setVolviendo(false)
    sincronizar().catch(() => {})
  }

  if (!listo) return null

  const retrasado = abierta && !enComida && (
    pendientes > 0
    || (ultimo != null && Date.now() - ultimo.getTime() > RETRASO_MIN * 60_000)
    || ultimo == null
  )
  const limite = limiteCheckIn(primeraVisita, horario ?? null)
  const tarde = !abierta && !terminada && limite != null && Date.now() > limite.getTime()

  return (
    <div className="barra">
      <div className="barra-tope">
        <div>
          <div className="barra-estado">
            <span className={'punto-estado ' + (abierta ? 'vivo' : terminada ? 'fin' : 'quieto')} />
            {terminada ? 'Jornada terminada'
              : abierta ? (enComida ? 'En tu comida' : 'Jornada abierta')
              : 'Sin iniciar'}
          </div>
          {horario && (
            <div className="barra-horario cifras">
              {hhmm(horario.entrada)}–{hhmm(horario.salida)}
              {' · '}{enHoras(efectivas(horario))} efectivas
            </div>
          )}
          {horario === null && (
            <div className="barra-horario">Hoy no tienes horario asignado</div>
          )}
        </div>
        {pendientes > 0 && (
          <span className="pendientes-cola" title="Pendientes por enviar">
            {pendientes} sin enviar
          </span>
        )}
      </div>

      {tarde && (
        <div className="aviso" role="alert">
          Ya pasó la hora de tu check-in. Hazlo ahora y avísale a tu supervisor.
        </div>
      )}

      {retrasado && (
        <div className="aviso">
          No se está registrando tu ubicación. Revisa que le hayas dado permiso
          a la aplicación y que tengas señal.
        </div>
      )}

      {abierta && solicitud && solicitud.estado !== 'rechazada' && (
        <div className={solicitud.estado === 'aprobada' ? 'aviso ok' : 'aviso'} role="status">
          {solicitud.estado === 'aprobada'
            ? 'Tu supervisor autorizó tu salida. Ya puedes terminar tu jornada.'
            : 'Mandaste una solicitud de salida. Esperando que tu supervisor conteste.'}
          {solicitud.comentario ? ` “${solicitud.comentario}”` : ''}
        </div>
      )}

      {abierta && solicitud?.estado === 'rechazada' && (
        <div className="aviso" role="status">
          Tu solicitud de salida no fue autorizada.
          {solicitud.comentario ? ` “${solicitud.comentario}”` : ''}
        </div>
      )}

      {aviso !== '' && <div className="aviso" role="alert">{aviso}</div>}

      {!abierta && !terminada && (
        <>
          <p className="ayuda">
            Hazlo al salir de casa. Desde aquí tu supervisor sabe que ya vas en camino.
          </p>
          <button type="button" className="btn" disabled={estado === 'ocupado'}
                  onClick={checkInSeguridad}>
            {estado === 'ocupado' ? 'REGISTRANDO…' : 'CHECK-IN DE SEGURIDAD'}
          </button>
        </>
      )}

      {terminada && (
        <p className="ayuda">
          Ya terminaste tu jornada de hoy. El check-in es uno por día.
        </p>
      )}

      {abierta && enComida && (
        <>
          <Contador comida={comida!} />
          <button type="button" className="btn" disabled={volviendo}
                  onClick={volverDeComer}>
            {volviendo ? 'REGISTRANDO…' : 'YA VOLVÍ DE COMER'}
          </button>
        </>
      )}

      {abierta && !enComida && (
        <div className="barra-botones">
          {!comidaTomada && (
            <button type="button" className="btn sec"
                    onClick={() => {
                      const min = horario?.minutos_comida ?? 60
                      if (confirm(`Te tocan ${min} minutos de comida. `
                        + 'Para volver vas a tener que tomar una foto.\n\n¿Empezar?')) {
                        empezarComida(min)
                      }
                    }}>
              TOMAR COMIDA
            </button>
          )}
          <button type="button" className="btn sec" onClick={intentarCerrar}>
            TERMINAR JORNADA
          </button>
        </div>
      )}

      {pidiendo && (
        <div className="velo" role="dialog" aria-modal="true"
             aria-label="Pedir salida anticipada">
          <div className="dialogo">
            <h2 className="titulo">Pedir salida anticipada</h2>
            <p className="ayuda">
              Tu supervisor lo lee y decide. Entre más claro, más rápido te contesta.
            </p>
            <label className="etiqueta" htmlFor="motivo-salida">Motivo</label>
            <textarea id="motivo-salida" className="campo-texto" rows={3}
                      value={motivo}
                      onChange={e => { setMotivo(e.target.value); setErrorSol('') }}
                      placeholder="Se enfermó mi hija y tengo que ir por ella" />
            {errorSol !== '' && <div className="aviso" role="alert">{errorSol}</div>}
            <div className="barra-botones">
              <button type="button" className="btn sec"
                      onClick={() => setPidiendo(false)}>CANCELAR</button>
              <button type="button" className="btn" disabled={enviando}
                      onClick={enviarSolicitud}>
                {enviando ? 'ENVIANDO…' : 'ENVIAR'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** Cuenta regresiva de la comida, contra la hora que dio la base. */
function Contador({ comida }: { comida: { inicio: string; minutos_asignados: number } }) {
  const [ahora, setAhora] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const fin = new Date(comida.inicio).getTime() + comida.minutos_asignados * 60_000
  const restan = Math.max(0, Math.round((fin - ahora) / 1000))
  const mm = String(Math.floor(restan / 60)).padStart(2, '0')
  const ss = String(restan % 60).padStart(2, '0')
  const pasado = fin < ahora

  return (
    <div className={'contador' + (pasado ? ' pasado' : '')} aria-live="off">
      <span className="etiqueta">{pasado ? 'Te pasaste por' : 'Te quedan'}</span>
      <span className="contador-cifra cifras">
        {pasado
          ? `${String(Math.floor((ahora - fin) / 60000)).padStart(2, '0')}:`
            + `${String(Math.floor(((ahora - fin) % 60000) / 1000)).padStart(2, '0')}`
          : `${mm}:${ss}`}
      </span>
    </div>
  )
}

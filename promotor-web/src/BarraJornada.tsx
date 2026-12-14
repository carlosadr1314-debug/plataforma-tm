import { useCallback, useEffect, useState } from 'react'
import { useJornada } from './compartido/jornada'
import {
  horarioDeHoy, limiteCheckIn, efectivas, enHoras, hhmm, hoyALas, fechaLocal,
  type Horario,
} from './compartido/horario'
import { sincronizar } from './compartido/sinSenal'
import { guardarFoto } from './compartido/fotos'
import Dialogo from './Dialogo'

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

// Cuanto se le da al GPS para el primer arreglo antes de considerar
// que algo anda mal.
//
// Al recargar la pagina, 'ultimo' vuelve a empezar en nulo: el
// vigilante arranca de cero y todavia no ha llegado ninguna posicion.
// Sin esta gracia, la barra decia "no se esta registrando tu
// ubicacion" en el instante mismo de abrir, con el permiso dado y
// todo funcionando. Un aviso falso al arrancar es peor que ninguno:
// entrena al promotor a ignorarlo, y el dia que sea cierto tampoco lo
// va a leer.
const GRACIA_PRIMER_PUNTO_MS = 90_000

export default function BarraJornada({ dia, primeraVisita }: {
  dia: ReturnType<typeof useJornada>
  primeraVisita: string | null
}) {
  const [horario, setHorario] = useState<Horario | null | undefined>(undefined)
  const [volviendo, setVolviendo] = useState(false)
  const [errorFoto, setErrorFoto] = useState('')

  // Desde cuando se esta esperando el primer punto.
  const [desde] = useState(() => Date.now())
  const [ahora, setAhora] = useState(() => Date.now())

  // El dialogo de salida anticipada.
  const [pidiendo, setPidiendo] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [errorSol, setErrorSol] = useState('')

  // Los dialogos de la barra. Son propios y no del navegador: Safari
  // ofrece suprimir los del navegador y entonces los botones dejan de
  // responder sin decir por que.
  const [esperando, setEsperando] = useState(false)
  const [temprano, setTemprano] = useState<{ salida: string; faltan: string } | null>(null)
  const [preguntaComida, setPreguntaComida] = useState<number | null>(null)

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

  // Un latido mientras no llega el primer punto, para que el aviso
  // aparezca solo cuando de verdad se haya pasado la espera.
  useEffect(() => {
    if (ultimo != null) return
    const t = setInterval(() => setAhora(Date.now()), 5_000)
    return () => clearInterval(t)
  }, [ultimo])

  const abierta = estado === 'abierta'
  const terminada = estado === 'terminada'
  const enComida = !!comida

  function intentarCerrar() {
    const salida = horario ? hoyALas(horario.salida) : null
    const antes = !!salida && Date.now() < salida.getTime()

    if (!antes || solicitud?.estado === 'aprobada') { cerrar(); return }

    if (solicitud?.estado === 'pendiente') { setEsperando(true); return }

    const faltan = Math.ceil((salida!.getTime() - Date.now()) / 60_000)
    setTemprano({ salida: hhmm(horario!.salida), faltan: enHoras(faltan) })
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

  /**
   * Volver de comer pide foto, igual que en la aplicacion nativa.
   *
   * La foto es la constancia de que de verdad regreso a trabajar a la
   * hora que dice el registro. Sin ella, "ya volvi" es un boton que
   * cualquiera puede tocar desde su casa.
   *
   * Esta pantalla no manda abrir la camara desde codigo: el boton ES
   * el campo de archivo. En iPhone, abrirla desde codigo solo funciona
   * en el mismo instante del toque, y basta con esperar cualquier cosa
   * para que Safari lo ignore en silencio. Ver guardarFoto en fotos.ts.
   */
  async function volverDeComer(archivo: File) {
    if (volviendo || !jornada) return
    setVolviendo(true)

    const r = await guardarFoto(archivo, {
      tipo: 'regreso_comida', jornadaId: jornada.id,
    })
    if (!r.ok) {
      setVolviendo(false)
      setErrorFoto(r.error || 'No se pudo guardar la foto. Inténtalo otra vez.')
      return
    }

    await terminarComida()
    setVolviendo(false)
    sincronizar().catch(() => {})
  }

  if (!listo) return null

  const esperandoElPrimero = ultimo == null && ahora - desde < GRACIA_PRIMER_PUNTO_MS
  const retrasado = abierta && !enComida && !esperandoElPrimero && (
    pendientes > 0
    || (ultimo != null && ahora - ultimo.getTime() > RETRASO_MIN * 60_000)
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

      {abierta && esperandoElPrimero && (
        <div className="aviso ojo">Buscando tu ubicación…</div>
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
          <label className={'btn etiqueta-camara' + (volviendo ? ' ocupado' : '')}>
            {volviendo ? 'REGISTRANDO…' : 'YA VOLVÍ: TOMAR FOTO'}
            <input type="file" accept="image/*" capture="environment"
                   className="oculto-visualmente" disabled={volviendo}
                   onChange={e => {
                     const a = e.target.files?.[0]
                     e.target.value = ''
                     if (a) void volverDeComer(a)
                   }} />
          </label>
          {errorFoto !== ''
            ? <p className="aviso-texto" role="alert">{errorFoto}</p>
            : <p className="ayuda centrado-texto">
                La foto es la constancia de que volviste a trabajar.
              </p>}
        </>
      )}

      {abierta && !enComida && (
        <div className="barra-botones">
          {!comidaTomada && (
            <button type="button" className="btn sec"
                    onClick={() => setPreguntaComida(horario?.minutos_comida ?? 60)}>
              TOMAR COMIDA
            </button>
          )}
          <button type="button" className="btn sec" onClick={intentarCerrar}>
            TERMINAR JORNADA
          </button>
        </div>
      )}

      {esperando && (
        <Dialogo titulo="Tu solicitud está esperando"
                 onCerrar={() => setEsperando(false)}
                 acciones={[{ texto: 'Entendido', principal: true,
                              onPress: () => setEsperando(false) }]}>
          <p className="ayuda">
            Ya la mandaste y tu supervisor todavía no contesta. En cuanto la
            autorice vas a poder cerrar tu jornada desde aquí.
          </p>
        </Dialogo>
      )}

      {temprano && (
        <Dialogo titulo="Todavía no acaba tu horario"
                 onCerrar={() => setTemprano(null)}
                 acciones={[
                   { texto: 'Me quedo', onPress: () => setTemprano(null) },
                   { texto: 'Pedir salida', principal: true, onPress: () => {
                       setTemprano(null); setMotivo(''); setErrorSol(''); setPidiendo(true)
                     } },
                 ]}>
          <p className="ayuda">
            Tu salida es a las {temprano.salida} y faltan {temprano.faltan}.{' '}
            {solicitud?.estado === 'rechazada'
              ? 'Tu solicitud anterior no fue autorizada. Puedes volver a pedirlo.'
              : 'Si tienes que irte antes, pídele autorización a tu supervisor.'}
          </p>
        </Dialogo>
      )}

      {preguntaComida !== null && (
        <Dialogo titulo="Tomar tu comida"
                 onCerrar={() => setPreguntaComida(null)}
                 acciones={[
                   { texto: 'Todavía no', onPress: () => setPreguntaComida(null) },
                   { texto: 'Empezar', principal: true, onPress: () => {
                       empezarComida(preguntaComida); setPreguntaComida(null)
                     } },
                 ]}>
          <p className="ayuda">
            Te tocan {preguntaComida} minutos. Para volver vas a tener que
            tomar una foto.
          </p>
        </Dialogo>
      )}

      {pidiendo && (
        <Dialogo titulo="Pedir salida anticipada"
                 onCerrar={() => setPidiendo(false)}
                 acciones={[
                   { texto: 'Cancelar', onPress: () => setPidiendo(false) },
                   { texto: enviando ? 'Enviando…' : 'Enviar', principal: true,
                     onPress: enviarSolicitud },
                 ]}>
          <p className="ayuda">
            Tu supervisor lo lee y decide. Entre más claro, más rápido te contesta.
          </p>
          <label className="etiqueta" htmlFor="motivo-salida">Motivo</label>
          <textarea id="motivo-salida" className="campo-texto" rows={3}
                    value={motivo}
                    onChange={e => { setMotivo(e.target.value); setErrorSol('') }}
                    placeholder="Se enfermó mi hija y tengo que ir por ella" />
          {errorSol !== '' && <div className="aviso" role="alert">{errorSol}</div>}
        </Dialogo>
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

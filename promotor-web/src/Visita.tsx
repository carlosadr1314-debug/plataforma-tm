import { useCallback, useEffect, useState } from 'react'
import * as Location from 'expo-location'
import {
  apuntar, sincronizar, formularioGuardado, respuestasGuardadas,
} from './compartido/sinSenal'
import { pendientes as faltantes, type Valor } from './compartido/reglasFormulario'
import { fotosDe, olvidarFotosDe, guardarFoto, hayFotoDeLlegada } from './compartido/fotos'
import { zonaDeCheckin, TOLERANCIA_M, metrosEntre } from './compartido/radio'
import Formulario from './Formulario'
import Dialogo from './Dialogo'

// =====================================================================
// La visita, version navegador
//
// Lo que el promotor abre al llegar a una tienda. Tres momentos:
// registrar la llegada, levantar el formulario y cerrar.
//
// Las reglas son las mismas que en la aplicacion nativa porque salen
// del mismo archivo: radio.ts decide las zonas, reglasFormulario.ts
// decide si se puede cerrar, sinSenal.ts guarda sin red. Aqui solo
// esta la pantalla.
//
// El radio tiene tres zonas, no dos:
//
//   dentro del radio       se registra y ya
//   hasta 20 m mas alla    se avisa con la cifra y se deja registrar
//   mas lejos que eso      no se deja; solo queda marcarla no realizada
//
// Veinte metros suenan a poquisimo y lo serian si se comparara la
// distancia pelona. No se compara esa: se compara la distancia MENOS
// el margen de error que reporta el propio telefono. La pregunta es
// "¿aun en el mejor de los casos sigue lejos?". Si el GPS dice 300 m
// con margen de 250, el mejor caso son 50 y se le da el beneficio de
// la duda; si dice 900 con margen de 15, no hay duda que dar.
//
// LO QUE SE PIERDE EN EL NAVEGADOR
//
// La nativa guarda ubicacion_simulada con lo que reporta el sistema.
// Aqui no: el navegador no dice si la ubicacion viene de una app de
// GPS falso, y no hay forma de averiguarlo. Se manda null, que es
// "no se sabe", y no false, que seria afirmar que es legitima.
// =====================================================================

export type Parada = {
  id: string
  hora_estimada: string | null
  pdv: {
    codigo: string; nombre: string; direccion: string | null; ciudad: string | null
    lat: number | null; lng: number | null; radio_checkin: number | null
  } | null
  cliente_id?: string | null
  tarea: { nombre: string; formulario_id?: string | null } | null
  visita: unknown
}

type Visita = {
  estado?: string
  check_in?: string | null
  check_out?: string | null
  distancia_pdv?: number | null
  motivo_no_visita?: string | null
}

const unaVisita = (v: unknown): Visita | null =>
  ((Array.isArray(v) ? v[0] : v) as Visita | undefined) ?? null

const hhmm = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })

// Minutos entre la hora estimada de la parada y la llegada real.
// Negativo = llego antes. Sirve para el reporte de puntualidad.
function desfase(horaEstimada: string | null, llegada: Date) {
  if (!horaEstimada) return null
  const [h, m] = horaEstimada.split(':').map(Number)
  const prevista = new Date(llegada)
  prevista.setHours(h, m, 0, 0)
  return Math.round((llegada.getTime() - prevista.getTime()) / 60000)
}

type Posicion = { coords: { latitude: number; longitude: number; accuracy: number | null } }

export default function Visita({ parada, onCerrar, onCambio }: {
  parada: Parada
  onCerrar: () => void
  /**
   * volver: si al terminar hay que regresar a la ruta o quedarse aqui.
   * apuntes: la cola completa tal como quedo. La ruta la necesita para
   * recordar lo que el promotor acaba de hacer ANTES de que algo
   * pueda sincronizarla y vaciarla.
   */
  onCambio: (volver: boolean, apuntes: Record<string, Record<string, unknown>>) => void
}) {
  const visita = unaVisita(parada.visita)
  const estado: string = visita?.estado ?? 'programada'
  const pdv = parada.pdv

  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState('')
  const [medicion, setMedicion] = useState<{ metros: number; margen: number } | null>(null)
  const [midiendo, setMidiendo] = useState(false)
  const [confirmar, setConfirmar] = useState<null | { metros: number; pos: Posicion }>(null)
  const [noRealizada, setNoRealizada] = useState(false)
  /** Ya se midio y toca la foto. Ver el comentario de PasoFoto. */
  const [fotoPendiente, setFotoPendiente] = useState<null | { pos: Posicion; metros: number | null }>(null)
  const [enFormulario, setEnFormulario] = useState(false)
  const [faltan, setFaltan] = useState<number | null>(null)
  const [motivo, setMotivo] = useState('')

  // Al abrir, medir a que distancia esta: es lo primero que uno quiere
  // saber al llegar, y evita descubrir el problema hasta despues de
  // picarle al boton.
  const medir = useCallback(async () => {
    if (!pdv?.lat || !pdv?.lng) return
    setMidiendo(true)
    try {
      const pos = await Location.getCurrentPositionAsync(
        { accuracy: Location.Accuracy.High })
      setMedicion({
        metros: metrosEntre(pos.coords.latitude, pos.coords.longitude,
                            pdv.lat as number, pdv.lng as number),
        margen: Math.round(pos.coords.accuracy ?? 0),
      })
    } catch { /* sin señal de GPS todavia */ }
    finally { setMidiendo(false) }
  }, [pdv?.lat, pdv?.lng])

  useEffect(() => {
    if (estado !== 'programada') return
    let vivo = true
    void (async () => { if (vivo) await medir() })()
    return () => { vivo = false }
  }, [estado, medir])

  const formularioId = parada.tarea?.formulario_id ?? null

  // Cuantas obligatorias faltan. Se recalcula al volver del
  // formulario, que es cuando pudo haber cambiado.
  useEffect(() => {
    if (!formularioId || enFormulario) return
    let vivo = true
    ;(async () => {
      const datos = await formularioGuardado(formularioId)
      const previas = await respuestasGuardadas(parada.id)
      // Las fotos se cuentan aparte: no viven en respuestas. Sin esto
      // la pantalla decia "faltan 8" mientras el formulario decia
      // "completo", y la visita no se dejaba cerrar.
      const fotos = await fotosDe(parada.id)
      if (!vivo || !datos) { if (vivo) setFaltan(null); return }
      const r: Record<string, Valor> = {}
      Object.entries(previas).forEach(([k, v]) => { r[k] = v.valor as Valor })
      const porPregunta: Record<string, number> = {}
      fotos.forEach(f => {
        if (f.pregunta_id) porPregunta[f.pregunta_id] = (porPregunta[f.pregunta_id] ?? 0) + 1
      })
      setFaltan(faltantes(datos.preguntas, r,
                          datos.skus.map(k => k.id), porPregunta).length)
    })()
    return () => { vivo = false }
  }, [formularioId, enFormulario, parada.id])

  async function tomarPosicion(): Promise<Posicion | null> {
    const permiso = await Location.requestForegroundPermissionsAsync()
    if (!permiso.granted) {
      setError('Sin permiso de ubicación no se puede registrar la llegada. '
        + 'Actívalo para este sitio desde el candado de la barra de direcciones, '
        + 'o en los ajustes del navegador.')
      return null
    }
    try {
      return await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
    } catch {
      setError('No se pudo leer el GPS. Sal un momento a donde haya cielo abierto '
        + 'e inténtalo otra vez.')
      return null
    }
  }

  async function intentarLlegada() {
    setError('')
    setTrabajando(true)
    const pos = await tomarPosicion()
    setTrabajando(false)
    if (!pos) return

    if (pdv?.lat && pdv?.lng) {
      const m = metrosEntre(pos.coords.latitude, pos.coords.longitude,
                            pdv.lat as number, pdv.lng as number)
      const margen = Math.round(pos.coords.accuracy ?? 0)
      setMedicion({ metros: m, margen })

      const zona = zonaDeCheckin(m, margen, pdv.radio_checkin ?? 0)
      if (zona === 'bloqueado') {
        // El intento deja huella. Sin esto, "fue y el GPS no lo dejo"
        // se ve en la oficina igual que "nunca fue", y son cosas muy
        // distintas: una es un radio mal capturado, la otra es un
        // promotor que no trabajo. Se guardan la distancia y las
        // coordenadas, pero NO la hora de llegada: no llego.
        await apuntar(parada.id, {
          distancia_pdv: m,
          check_in_lat: pos.coords.latitude,
          check_in_lng: pos.coords.longitude,
          check_in_precision: pos.coords.accuracy ?? null,
          ubicacion_simulada: null,
        })
        sincronizar().catch(() => {})
        return                                      // la pantalla lo explica
      }
      if (zona === 'cerca') { setConfirmar({ metros: m, pos }); return }
      return pedirFoto(pos, m)
    }
    // Tienda sin coordenadas: no hay contra que medir.
    return pedirFoto(pos, null)
  }

  /**
   * Llegar pide foto. Es la constancia de que estuvo parado frente al
   * anaquel: las coordenadas dicen donde estaba el telefono, la foto
   * dice que estaba trabajando.
   *
   * POR QUE ES UN PASO APARTE Y NO PASA SOLO
   *
   * Antes la camara se abria sola en cuanto el GPS contestaba. En
   * iPhone eso NO FUNCIONA: abrir la camara desde codigo solo se
   * permite en el mismo instante en que el dedo toco algo, y ahi ya
   * se habia esperado al GPS. Safari ignoraba la orden en silencio
   * —sin abrir nada y sin dar error— y la pantalla se quedaba girando
   * para siempre. Se vio en campo, en video.
   *
   * Asi que se parte en dos: primero mide, y despues sale un boton
   * que ES el campo de archivo. El dedo lo toca y la camara abre
   * sola, sin nada que ignorar.
   */
  async function pedirFoto(pos: Posicion, metros: number | null) {
    setConfirmar(null)
    setError('')

    // Sin cliente no se puede armar la ruta dentro del bucket. No
    // deberia pasar —toda parada trae el suyo— pero si pasara, es
    // mejor dejarlo trabajar que trabarle la visita por una foto.
    if (!parada.cliente_id || await hayFotoDeLlegada(parada.id)) {
      return completarLlegada(pos, metros)
    }
    setFotoPendiente({ pos, metros })
  }

  /** Lo que corre cuando el promotor ya eligio la foto. */
  async function conLaFoto(archivo: File) {
    const pendiente = fotoPendiente
    if (!pendiente) return
    setTrabajando(true)
    const r = await guardarFoto(archivo, {
      tipo: 'inicio_visita',
      itinerarioId: parada.id,
      clienteId: parada.cliente_id as string,
      lat: pendiente.pos.coords.latitude,
      lng: pendiente.pos.coords.longitude,
    })
    if (!r.ok) {
      setTrabajando(false)
      setError(r.error || 'No se pudo guardar la foto. Inténtalo otra vez.')
      return
    }
    setFotoPendiente(null)
    await completarLlegada(pendiente.pos, pendiente.metros)
  }

  /**
   * Se exige que la foto quede GUARDADA en el telefono, no que haya
   * subido. Adentro de una tienda casi nunca hay señal, y condicionar
   * el inicio de la visita a que suba dejaria al promotor parado en
   * la puerta sin poder hacer nada. La foto sale sola despues.
   */
  async function completarLlegada(pos: Posicion, metros: number | null) {
    const ahora = new Date()
    await guardar({
      estado: 'en_curso',
      check_in: ahora.toISOString(),
      check_in_lat: pos.coords.latitude,
      check_in_lng: pos.coords.longitude,
      check_in_precision: pos.coords.accuracy ?? null,
      ubicacion_simulada: null,
      distancia_pdv: metros,
      minutos_desfase: desfase(parada.hora_estimada, ahora),
    })
  }

  // Todo se escribe primero en el telefono y se manda despues. Al reves
  // —mandar primero y esperar— el promotor se queda mirando una rueda
  // girar adentro de una tienda sin señal, con el gerente esperandolo.
  async function guardar(campos: Record<string, unknown>, volver = false) {
    setTrabajando(true)
    // La cola que devuelve apuntar se le entrega a la ruta ANTES de
    // sincronizar. Si se dejara para despues, una sincronizacion
    // rapida podria vaciarla primero y la ruta no se enteraria nunca
    // de lo que el promotor hizo.
    const cola = await apuntar(parada.id, campos) as
      Record<string, Record<string, unknown>>
    setTrabajando(false)
    onCambio(volver, cola)
    sincronizar().catch(() => {})   // sin esperar: si hay red, sale sola
  }

  async function terminar() {
    setError('')
    await guardar({ estado: 'completada', check_out: new Date().toISOString() }, true)
    // Las fotos ya entregadas sueltan su espacio. Las que todavia no
    // salen se quedan: la visita esta cerrada aqui, pero la evidencia
    // sigue debiendose.
    olvidarFotosDe(parada.id).catch(() => {})
  }

  async function marcarNoRealizada() {
    if (motivo.trim().length < 4) {
      setError('Escribe por qué no se pudo hacer. Lo lee tu supervisor.')
      return
    }
    setError('')
    setNoRealizada(false)
    await guardar({
      estado: 'no_realizada',
      motivo_no_visita: motivo.trim(),
      check_out: new Date().toISOString(),
    }, true)
  }

  // Las tres zonas, calculadas en un solo lugar.
  const radio = pdv?.radio_checkin ?? 0
  const limite = radio + TOLERANCIA_M
  const zona = medicion ? zonaDeCheckin(medicion.metros, medicion.margen, radio) : null
  const dentro = zona === 'dentro'
  const cerca = zona === 'cerca'
  const bloqueado = zona === 'bloqueado'

  if (enFormulario && formularioId && parada.cliente_id) {
    return (
      <Formulario
        itinerarioId={parada.id}
        formularioId={formularioId}
        clienteId={parada.cliente_id}
        onCerrar={() => setEnFormulario(false)}
      />
    )
  }

  const claseMedida = 'medida'
    + (dentro ? ' ok' : '') + (cerca ? ' lejos' : '') + (bloqueado ? ' mala' : '')

  return (
    <div className="pantalla">
      <header className="cabecera">
        <button type="button" className="enlace volver" onClick={onCerrar}>
          <span aria-hidden="true">‹</span> Ruta
        </button>
      </header>

      <div className="cuerpo">
        <p className="pdv-codigo cifras">{pdv?.codigo}</p>
        <h1 className="pdv-nombre">{pdv?.nombre}</h1>
        {!!pdv?.direccion && (
          <p className="pdv-direccion">
            {pdv.direccion}{pdv.ciudad ? ' · ' + pdv.ciudad : ''}
          </p>
        )}
        {!!parada.tarea?.nombre && <p className="pdv-tarea">{parada.tarea.nombre}</p>}

        {error !== '' && <div className="aviso" role="status">{error}</div>}

        {estado === 'programada' && fotoPendiente && (
          <PasoFoto metros={fotoPendiente.metros} trabajando={trabajando}
                    onArchivo={a => { void conLaFoto(a) }}
                    onCancelar={() => { setFotoPendiente(null); setError('') }} />
        )}

        {estado === 'programada' && !fotoPendiente && (
          <>
            <div className={claseMedida}>
              {midiendo ? (
                <p className="medida-texto">Midiendo qué tan lejos estás…</p>
              ) : medicion == null ? (
                <p className="medida-texto">
                  {pdv?.lat
                    ? 'Todavía sin señal de GPS. Puedes registrar la llegada de todos modos.'
                    : 'Esta tienda no tiene coordenadas, así que no se puede medir la distancia.'}
                </p>
              ) : (
                <>
                  <p className="metros cifras">{medicion.metros} m</p>
                  <p className="medida-texto">
                    {dentro
                      ? `Estás dentro del radio de la tienda (${radio} m).`
                      : bloqueado
                        ? `Estás demasiado lejos para registrar. El límite son ${limite} m `
                          + 'desde el centro de la tienda.'
                        : `La tienda está a ${radio} m a la redonda. Estás apenas fuera.`}
                  </p>
                  {medicion.margen > 0 && (
                    <p className="margen-texto">
                      El GPS reporta un margen de ±{medicion.margen} m
                      {bloqueado ? ', y aun así te deja fuera.' : '.'}
                    </p>
                  )}
                </>
              )}
            </div>

            {bloqueado && (
              <div className="pendiente">
                <h2 className="pendiente-titulo">Acércate a la tienda</h2>
                <p className="pendiente-texto">
                  Si ya estás adentro, espera unos segundos y vuelve a medir: bajo
                  techo el GPS tarda en acomodarse. Si de plano no te ubica, marca
                  la visita como no realizada y dilo ahí.
                </p>
                <p className="pendiente-texto">
                  Tu intento ya quedó anotado con la distancia, así que en la
                  oficina no se va a ver como si no hubieras venido.
                </p>
              </div>
            )}

            <Boton texto={bloqueado ? 'VOLVER A MEDIR' : 'REGISTRAR LLEGADA'}
                   onPress={intentarLlegada} ocupado={trabajando} />
            <button type="button" className="enlace"
                    onClick={() => { setError(''); setMotivo(''); setNoRealizada(true) }}>
              No se pudo hacer esta visita
            </button>
          </>
        )}

        {estado === 'en_curso' && (
          <>
            <div className="medida ok">
              <p className="metros cifras">EN CURSO</p>
              <p className="medida-texto">
                Llegada registrada a las {visita?.check_in ? hhmm(visita.check_in) : '—'}
                {visita?.distancia_pdv != null
                  && ` · a ${Math.round(visita.distancia_pdv)} m de la tienda`}.
              </p>
            </div>

            {formularioId ? (
              <button type="button" className="tarjeta-form"
                      onClick={() => setEnFormulario(true)}>
                <span className="tarjeta-form-cuerpo">
                  <span className="tarjeta-form-titulo">
                    {parada.tarea?.nombre ?? 'Formulario'}
                  </span>
                  <span className="tarjeta-form-texto">
                    {faltan == null ? 'Tócalo para capturar.'
                      : faltan === 0 ? 'Todas las obligatorias contestadas.'
                      : `Faltan ${faltan} pregunta${faltan === 1 ? '' : 's'} `
                        + `obligatoria${faltan === 1 ? '' : 's'}.`}
                  </span>
                </span>
                <span className="tarjeta-form-flecha" aria-hidden="true">›</span>
              </button>
            ) : (
              <div className="pendiente">
                <h2 className="pendiente-titulo">Esta visita no trae formulario</h2>
                <p className="pendiente-texto">
                  La tarea que le asignaron no tiene uno. Puedes cerrarla igual.
                </p>
              </div>
            )}

            {faltan != null && faltan > 0 && (
              <p className="candado">
                Para terminar la visita hay que contestar lo obligatorio.
              </p>
            )}

            <Boton texto="TERMINAR VISITA" onPress={terminar} ocupado={trabajando}
                   apagado={faltan != null && faltan > 0} />
            <button type="button" className="enlace"
                    onClick={() => { setError(''); setMotivo(''); setNoRealizada(true) }}>
              Marcarla como no realizada
            </button>
          </>
        )}

        {(estado === 'completada' || estado === 'no_realizada') && (
          <div className={'medida ' + (estado === 'completada' ? 'ok' : 'mala')}>
            <p className="metros cifras">
              {estado === 'completada' ? 'COMPLETADA' : 'NO REALIZADA'}
            </p>
            <p className="medida-texto">
              {visita?.check_in && `Llegada ${hhmm(visita.check_in)}. `}
              {visita?.check_out && `Cierre ${hhmm(visita.check_out)}.`}
            </p>
            {!!visita?.motivo_no_visita && (
              <p className="medida-texto">«{visita.motivo_no_visita}»</p>
            )}
          </div>
        )}
      </div>

      {/* Lejos de la tienda: se avisa, no se bloquea. */}
      {confirmar && (
        <Dialogo titulo="Estás lejos de la tienda"
                 onCerrar={() => setConfirmar(null)}
                 acciones={[
                   { texto: 'ESPERAR', onPress: () => setConfirmar(null) },
                   { texto: 'REGISTRAR', principal: true,
                     onPress: () => { void pedirFoto(confirmar.pos, confirmar.metros) } },
                 ]}>
          <p className="ayuda">
            El GPS te pone a <strong>{confirmar.metros} m</strong> de {pdv?.nombre},
            y el radio de la tienda es de {radio} m.
          </p>
          <p className="ayuda">
            Puedes registrar la llegada igual: queda anotada la distancia y tu
            supervisor la verá marcada como fuera de radio. Si acabas de entrar,
            espera unos segundos a que el GPS se acomode.
          </p>
        </Dialogo>
      )}

      {noRealizada && (
        <Dialogo titulo="¿Por qué no se pudo?"
                 onCerrar={() => setNoRealizada(false)}
                 acciones={[
                   { texto: 'CANCELAR', onPress: () => setNoRealizada(false) },
                   { texto: 'GUARDAR', principal: true,
                     onPress: () => { void marcarNoRealizada() } },
                 ]}>
          <p className="ayuda">
            Lo lee tu supervisor. Entre más claro, menos te van a preguntar.
          </p>
          <label className="etiqueta" htmlFor="motivo-no-visita">Motivo</label>
          <textarea id="motivo-no-visita" className="campo-texto area" value={motivo}
                    onChange={e => setMotivo(e.target.value)} rows={3}
                    placeholder="La tienda estaba cerrada por inventario" />
          {error !== '' && <p className="aviso-texto" role="status">{error}</p>}
        </Dialogo>
      )}
    </div>
  )
}

/**
 * El paso de la foto de llegada.
 *
 * El boton ES el campo de archivo, envuelto en una etiqueta. No hay
 * ningun click programado: el dedo toca la etiqueta, el navegador
 * abre la camara. Esa es toda la gracia, y es la diferencia entre que
 * funcione en iPhone y que se quede girando.
 *
 * capture="environment" pide la camara de atras, que es con la que se
 * fotografia un anaquel. accept de imagen deja ademas elegir una de
 * la galeria: no se quita a proposito, porque un telefono con la
 * camara ocupada o con un permiso raro dejaria al promotor sin
 * ninguna forma de empezar su visita.
 */
function PasoFoto({ metros, trabajando, onArchivo, onCancelar }: {
  metros: number | null
  trabajando: boolean
  onArchivo: (a: File) => void
  onCancelar: () => void
}) {
  return (
    <>
      <div className="medida ok">
        <p className="metros cifras">LISTO</p>
        <p className="medida-texto">
          {metros != null
            ? `Quedaste a ${metros} m de la tienda. `
            : ''}
          Falta la foto de llegada y la visita empieza.
        </p>
      </div>

      <div className="pendiente">
        <h2 className="pendiente-titulo">Toma la foto de llegada</h2>
        <p className="pendiente-texto">
          Una foto del anaquel o de la entrada. Es la constancia de que
          estuviste aquí: las coordenadas dicen dónde estaba el teléfono,
          la foto dice que estabas trabajando.
        </p>
        <p className="pendiente-texto">
          Se guarda en el teléfono aunque no haya señal. Sale sola cuando
          la haya.
        </p>
      </div>

      <label className={'btn grande etiqueta-camara' + (trabajando ? ' ocupado' : '')}>
        {trabajando ? <span className="cargando" aria-hidden="true" /> : 'TOMAR LA FOTO'}
        <input type="file" accept="image/*" capture="environment"
               className="oculto-visualmente" disabled={trabajando}
               onChange={e => {
                 const a = e.target.files?.[0]
                 // Se limpia para que tomar otra con el mismo nombre
                 // vuelva a disparar el cambio.
                 e.target.value = ''
                 if (a) onArchivo(a)
               }} />
      </label>

      <button type="button" className="enlace" onClick={onCancelar} disabled={trabajando}>
        Volver a medir
      </button>
    </>
  )
}

function Boton({ texto, onPress, ocupado, apagado }: {
  texto: string
  onPress: () => void | Promise<void>
  ocupado?: boolean
  apagado?: boolean
}) {
  return (
    <button type="button" className="btn grande" onClick={() => { void onPress() }}
            disabled={ocupado || apagado} aria-busy={!!ocupado}>
      {ocupado ? <span className="cargando" aria-hidden="true" /> : texto}
    </button>
  )
}

import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './compartido/supabase'
import { useJornada } from './compartido/jornada'
import { fechaLocal } from './compartido/horario'
import {
  guardarRuta, rutaGuardada, sincronizar, nombreGuardado, guardarNombre,
} from './compartido/sinSenal'
import BarraJornada from './BarraJornada'
import Dialogo from './Dialogo'
import Visita, { type Parada } from './Visita'
import { useActualizacion } from './actualizacion'

// =====================================================================
// El itinerario del dia
//
// Lo primero que abre el promotor. Se pinta de inmediato con lo que
// quedo guardado del dia y despues se refresca contra el servidor: en
// el pasillo de una tienda, sin señal, una pantalla vacia significaria
// que no sabe a donde ir.
// =====================================================================

const unaVisita = (v: unknown) =>
  (Array.isArray(v) ? v[0] : v) as { estado?: string } | undefined

function fechaLarga() {
  const t = new Date().toLocaleDateString('es-MX',
    { weekday: 'long', day: 'numeric', month: 'long' })
  return t.charAt(0).toUpperCase() + t.slice(1)
}

const ESTADOS: Record<string, { txt: string; clase: string }> = {
  completada:  { txt: 'COMPLETADA', clase: 'ok' },
  en_curso:    { txt: 'EN CURSO',   clase: 'curso' },
  no_realizada:{ txt: 'NO SE HIZO', clase: 'no' },
}

export default function Itinerario() {
  const [paradas, setParadas] = useState<Parada[]>([])
  const [nombre, setNombre] = useState('')
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [saliendo, setSaliendo] = useState(false)
  const [tocada, setTocada] = useState<Parada | null>(null)
  const [refrescando, setRefrescando] = useState(false)

  const dia = useJornada()
  const nueva = useActualizacion()

  const cargar = useCallback(async () => {
    const hoy = fechaLocal()

    // Primero lo guardado, para que haya algo en pantalla ya.
    const [guardadas, nom] = await Promise.all([rutaGuardada(hoy), nombreGuardado()])
    if (guardadas?.paradas?.length) {
      setParadas(guardadas.paradas as Parada[])
      setCargando(false)
    }
    if (nom) setNombre(nom)

    const { data: s } = await supabase.auth.getSession()
    const uid = s.session?.user?.id ?? null

    const [perfil, resp] = await Promise.all([
      uid
        ? supabase.from('usuario').select('nombre').eq('id', uid).maybeSingle()
        : Promise.resolve({ data: null as { nombre: string } | null }),
      // El aislamiento lo hace la base: esta consulta no filtra por
      // usuario, las politicas de seguridad solo devuelven su ruta.
      supabase.from('itinerario')
        .select(`id,hora_estimada,cliente_id,
                 pdv:pdv_id(codigo,nombre,direccion,ciudad,lat,lng,radio_checkin),
                 tarea:tarea_id(nombre,formulario_id),
                 visita(id,estado,check_in,check_out,distancia_pdv,motivo_no_visita)`)
        .eq('fecha_programada', hoy)
        .order('hora_estimada'),
    ])

    if (perfil.data?.nombre) {
      setNombre(perfil.data.nombre)
      void guardarNombre(perfil.data.nombre)
    }

    const { data, error: err } = resp
    if (err || !data) {
      if (!guardadas?.paradas?.length) {
        setError('No se pudo bajar tu ruta. Revisa que tengas señal; '
          + 'si ya la habías abierto hoy, aparecerá sola al volver la conexión.')
      }
      setCargando(false)
      return
    }

    setParadas(data as unknown as Parada[])
    void guardarRuta(hoy, data)
    setError('')
    setCargando(false)
    sincronizar().catch(() => {})
  }, [])

  useEffect(() => { cargar() }, [cargar])

  // -------------------------------------------------------------------
  // Actualizar a mano
  //
  // Agregada a la pantalla de inicio, la aplicacion corre sin barra de
  // direcciones: no hay como recargar. Antes la unica salida era
  // cerrarla de la lista de aplicaciones y volver a abrirla, y eso
  // hacia falta de verdad, porque el promotor puede tener la misma
  // sesion abierta en el navegador y aqui.
  // -------------------------------------------------------------------
  const actualizar = useCallback(async () => {
    if (refrescando) return
    setRefrescando(true)
    // De paso se pregunta si hay version nueva de la aplicacion: el
    // promotor que le pica a actualizar quiere todo al dia, no solo
    // los datos.
    try { await Promise.all([cargar(), dia.recargar(), nueva.buscar()]) }
    finally { setRefrescando(false) }
  }, [cargar, dia, nueva, refrescando])

  // Volver a la aplicacion vale como actualizar: la ruta tambien pudo
  // cambiar mientras no la miraba. El estado de la jornada se relee
  // solo, desde su propio modulo.
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === 'visible') cargar()
    }
    document.addEventListener('visibilitychange', alVolver)
    return () => document.removeEventListener('visibilitychange', alVolver)
  }, [cargar])

  // La hora de la primera parada: contra ella se mide el limite del
  // check-in de seguridad.
  const primeraVisita = useMemo(() => {
    const horas = paradas
      .map(p => p.hora_estimada)
      .filter((h): h is string => !!h)
      .sort()
    return horas[0] ? horas[0].slice(0, 5) : null
  }, [paradas])

  const hechas = paradas.filter(p => {
    const e = unaVisita(p.visita)?.estado
    return e === 'completada' || e === 'no_realizada'
  }).length

  // La visita ocupa la pantalla entera, no un dialogo: lleva formulario,
  // fotos y firma adentro, y meterle eso a una ventanita encima de la
  // ruta deja al promotor capturando en un hueco de 300 px.
  if (tocada) {
    const viva = paradas.find(p => p.id === tocada.id) ?? tocada
    return (
      <Visita parada={viva}
              onCerrar={() => setTocada(null)}
              onCambio={volver => {
                // Al cambiar de estado se relee la ruta: la tarjeta de
                // la parada tiene que reflejarlo cuando regrese.
                void cargar()
                if (volver) setTocada(null)
              }} />
    )
  }

  return (
    <div className="pantalla ancha">
      <header className="cabecera">
        <div>
          <h1 className="saludo">{nombre ? `Hola, ${nombre.split(' ')[0]}` : 'Hola'}</h1>
          <p className="fecha">{fechaLarga()}</p>
        </div>
        <div className="acciones-cabecera">
          <button type="button" className="icono-btn" onClick={actualizar}
                  disabled={refrescando}
                  aria-label={refrescando ? 'Actualizando' : 'Actualizar'}>
            <IcoRecargar girando={refrescando} />
          </button>
          <button type="button" className="enlace salir"
                  onClick={() => setSaliendo(true)}>
            Salir
          </button>
        </div>
      </header>

      <BarraJornada dia={dia} primeraVisita={primeraVisita} />

      <div className="tope-ruta">
        <h2 className="titulo-seccion">Tu ruta de hoy</h2>
        <span className="cifras conteo">{hechas} de {paradas.length}</span>
      </div>

      {error !== '' && <div className="aviso" role="alert">{error}</div>}

      {cargando && paradas.length === 0 && (
        <div className="centrado" style={{ padding: 30 }}>
          <span className="cargando" role="status" aria-label="Cargando tu ruta" />
        </div>
      )}

      {!cargando && paradas.length === 0 && error === '' && (
        <div className="caja">
          <p className="ayuda">
            Hoy no tienes visitas programadas. Si crees que es un error,
            háblalo con tu supervisor.
          </p>
        </div>
      )}

      <ol className="paradas">
        {paradas.map((p, i) => {
          const e = unaVisita(p.visita)?.estado
          const marca = e ? ESTADOS[e] : null
          const hora = p.hora_estimada?.slice(0, 5) ?? '—'
          return (
            <li key={p.id}>
              <button type="button" className={'parada' + (marca ? ' ' + marca.clase : '')}
                      onClick={() => setTocada(p)}
                      aria-label={`Parada ${i + 1}, ${hora}, `
                        + `${p.pdv?.nombre ?? 'sin nombre'}`
                        + (marca ? `, ${marca.txt.toLowerCase()}` : '')}>
                <span className="parada-hora cifras">{hora}</span>
                <span className="parada-cuerpo">
                  <b>{p.pdv?.nombre ?? 'Punto de venta'}</b>
                  <small>
                    {p.pdv?.direccion ?? ''}{p.pdv?.ciudad ? `, ${p.pdv.ciudad}` : ''}
                  </small>
                  {p.tarea?.nombre && <small className="tarea">{p.tarea.nombre}</small>}
                </span>
                {marca && <span className={'marca ' + marca.clase}>{marca.txt}</span>}
              </button>
            </li>
          )
        })}
      </ol>

      {saliendo && (
        <Dialogo titulo="¿Cerrar sesión?" onCerrar={() => setSaliendo(false)}
                 acciones={[
                   { texto: 'No, quedarme', onPress: () => setSaliendo(false) },
                   { texto: 'Cerrar sesión', principal: true,
                     onPress: () => supabase.auth.signOut() },
                 ]}>
          <p className="ayuda">
            Lo que tengas sin enviar se queda guardado en este teléfono y sale
            solo cuando vuelvas a entrar.
          </p>
        </Dialogo>
      )}

    </div>
  )
}

/** Flecha circular. Icono de verdad y no un emoji, que cada telefono
 *  dibuja distinto y los lectores de pantalla leen en voz alta. */
function IcoRecargar({ girando }: { girando: boolean }) {
  return (
    <svg className={'ico' + (girando ? ' girando' : '')} viewBox="0 0 24 24"
         width="22" height="22" fill="none" stroke="currentColor"
         strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
         aria-hidden="true" focusable="false">
      <path d="M20 11A8 8 0 0 0 6.3 6.3L3 9" />
      <path d="M4 13a8 8 0 0 0 13.7 4.7L21 15" />
      <polyline points="3 4 3 9 8 9" />
      <polyline points="21 20 21 15 16 15" />
    </svg>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useSesion, puede } from '../lib/sesion'
import HorarioSemanal, { SEMANA_VACIA, CORTO, minutosEntre, type Dia }
  from '../componentes/HorarioSemanal'

// =====================================================================
// Horarios
//
// El horario de cada promotor vivia escondido dentro de la pantalla de
// Usuarios, que exige 'gestionar_usuarios'. Un supervisor no tiene ese
// permiso —ni deberia: no le toca dar de alta gente ni cambiar
// perfiles— asi que no podia ni ver los horarios de su propia gente.
//
// Y desde la migracion 022 el horario dejo de ser un dato
// administrativo: decide a que hora puede cerrar su jornada el
// promotor. Uno sin poner no es papeleo pendiente, es alguien que no
// puede terminar su dia. Eso tiene que estar al alcance de quien arma
// las rutas, no detras de la pantalla de administracion de cuentas.
// =====================================================================

type Promotor = {
  id: string; nombre: string; codigo: string | null; activo: boolean
  region: { nombre: string } | null
}

type Fila = {
  usuario_id: string; dia_semana: number
  entrada: string; salida: string; minutos_comida: number
}

const hhmm = (t: string) => t.slice(0, 5)

/** "L a V, 9:00–18:00" o "Horario variable" si no todos son iguales. */
function resumen(dias: Dia[], comida: number): string {
  const trabaja = dias.map((d, i) => ({ ...d, i })).filter(d => d.trabaja)
  if (trabaja.length === 0) return 'Sin horario'

  const mismos = trabaja.every(d =>
    d.entrada === trabaja[0].entrada && d.salida === trabaja[0].salida)
  const etiquetas = trabaja.map(d => CORTO[d.i]).join(', ')
  const horas = trabaja.reduce((n, d) => n + minutosEntre(d.entrada, d.salida), 0) - comida * trabaja.length

  return mismos
    ? `${etiquetas} · ${trabaja[0].entrada}–${trabaja[0].salida}` +
      `  (${Math.round(horas / 60)} h efectivas a la semana)`
    : `${etiquetas} · horario variable`
}

export default function Horarios() {
  const { perfil } = useSesion()
  const editable = puede(perfil, 'gestionar_itinerarios') || puede(perfil, 'admin')

  const [promotores, setPromotores] = useState<Promotor[]>([])
  const [filas, setFilas] = useState<Record<string, Fila[]>>({})
  const [orgId, setOrgId] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [aviso, setAviso] = useState('')
  const [listo, setListo] = useState('')

  // A quien se le esta editando el horario, con su borrador.
  const [editando, setEditando] = useState<Promotor | null>(null)
  const [semana, setSemana] = useState<Dia[]>(SEMANA_VACIA())
  const [comida, setComida] = useState(60)
  const [guardando, setGuardando] = useState(false)

  const cargar = useCallback(async () => {
    setCargando(true); setAviso('')

    const [{ data: us, error: eu }, { data: hs }] = await Promise.all([
      supabase.from('usuario')
        .select('id,nombre,codigo,activo,region:region_id(nombre)')
        .eq('es_promotor', true).order('nombre'),
      supabase.from('horario_promotor')
        .select('usuario_id,dia_semana,entrada,salida,minutos_comida'),
    ])

    if (eu) setAviso('No se pudieron cargar los promotores. ' + eu.message)
    setPromotores(((us as any) ?? []) as Promotor[])

    const porUsuario: Record<string, Fila[]> = {}
    ;((hs ?? []) as Fila[]).forEach(h => { (porUsuario[h.usuario_id] ??= []).push(h) })
    setFilas(porUsuario)

    const { data: s } = await supabase.auth.getSession()
    if (s.session?.user?.id) {
      const { data: mio } = await supabase.from('usuario')
        .select('organizacion_id').eq('id', s.session.user.id).maybeSingle()
      if (mio?.organizacion_id) setOrgId(mio.organizacion_id)
    }

    setCargando(false)
  }, [])

  useEffect(() => { cargar() }, [cargar])

  /** Arma el borrador de la semana a partir de lo que hay guardado. */
  function abrir(p: Promotor) {
    const suyas = filas[p.id] ?? []
    const dias = SEMANA_VACIA()
    suyas.forEach(f => {
      dias[f.dia_semana] = {
        trabaja: true, entrada: hhmm(f.entrada), salida: hhmm(f.salida),
      }
    })
    setSemana(dias)
    setComida(suyas[0]?.minutos_comida ?? 60)
    setEditando(p)
    setAviso(''); setListo('')
  }

  /**
   * Se borra la semana entera y se vuelve a escribir. Es mas simple y
   * mas seguro que ir fila por fila: un dia que dejo de trabajarse
   * tiene que desaparecer, y con un upsert se quedaria ahi.
   */
  async function guardar() {
    if (!editando || !orgId) return
    const malos = semana.filter(d => d.trabaja && minutosEntre(d.entrada, d.salida) <= 0)
    if (malos.length > 0) {
      setAviso('Hay días donde la salida no es posterior a la entrada.')
      return
    }

    setGuardando(true); setAviso('')
    const { error: eBorrar } = await supabase.from('horario_promotor')
      .delete().eq('usuario_id', editando.id)
    if (eBorrar) {
      setGuardando(false)
      setAviso('No se pudo guardar. ' + eBorrar.message)
      return
    }

    const nuevas = semana.flatMap((d, i) => d.trabaja ? [{
      organizacion_id: orgId,
      usuario_id: editando.id,
      dia_semana: i,
      entrada: d.entrada,
      salida: d.salida,
      minutos_comida: comida,
    }] : [])

    if (nuevas.length > 0) {
      const { error } = await supabase.from('horario_promotor').insert(nuevas)
      if (error) {
        setGuardando(false)
        setAviso('No se pudo guardar. ' + error.message)
        return
      }
    }

    setGuardando(false)
    setListo(`Horario de ${editando.nombre} guardado.`)
    setEditando(null)
    cargar()
  }

  const dibujo = (p: Promotor) => {
    const suyas = filas[p.id] ?? []
    const dias = SEMANA_VACIA()
    suyas.forEach(f => {
      dias[f.dia_semana] = { trabaja: true, entrada: hhmm(f.entrada), salida: hhmm(f.salida) }
    })
    return resumen(dias, suyas[0]?.minutos_comida ?? 0)
  }

  const sinHorario = promotores.filter(p => p.activo && (filas[p.id] ?? []).length === 0)

  return (
    <>
      <div className="tope">
        <div>
          <h2 className="disp">Horarios</h2>
          <p className="sub">
            {cargando ? 'Cargando…'
              : `${promotores.length} promotor${promotores.length === 1 ? '' : 'es'} en campo`}
          </p>
        </div>
      </div>

      {aviso !== '' && <div className="aviso error">{aviso}</div>}
      {listo !== '' && <div className="aviso ok">{listo}</div>}

      {!editable && (
        <div className="aviso ojo">
          Puedes consultar los horarios, pero no cambiarlos. Para eso hace falta
          el permiso de gestionar itinerarios.
        </div>
      )}

      {sinHorario.length > 0 && (
        <div className="aviso ojo">
          {sinHorario.length === 1
            ? `${sinHorario[0].nombre} no tiene horario asignado. Sin él no se le mide el cumplimiento y puede cerrar su jornada a cualquier hora.`
            : `${sinHorario.length} promotores no tienen horario asignado. Sin él no se les mide el cumplimiento y pueden cerrar su jornada a cualquier hora.`}
        </div>
      )}

      <div className="tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Promotor</th>
              <th scope="col">Región</th>
              <th scope="col">Horario</th>
              <th scope="col"><span className="oculto">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {promotores.map(p => (
              <tr key={p.id}>
                <td>
                  <b>{p.nombre}</b>
                  {!p.activo && <><br /><small>Inactivo</small></>}
                </td>
                <td>{p.region?.nombre ?? '—'}</td>
                <td>{dibujo(p)}</td>
                <td>
                  <button type="button" className="btn sec"
                          style={{ minHeight: 38, fontSize: 13 }}
                          onClick={() => abrir(p)}>
                    {editable ? 'Editar horario' : 'Ver horario'}
                  </button>
                </td>
              </tr>
            ))}
            {!cargando && promotores.length === 0 && (
              <tr><td colSpan={4}>
                Todavía no hay promotores de campo dados de alta.
              </td></tr>
            )}
          </tbody>
        </table>
      </div>

      {editando && (
        <>
          <div className="velo" onClick={() => setEditando(null)} />
          <div className="panel" role="dialog" aria-modal="true"
               aria-label={`Horario de ${editando.nombre}`}>
            <h3>Horario de {editando.nombre}</h3>

            <p className="nota-panel" style={{ marginTop: 0 }}>
              Lo ve en su teléfono al hacer el check-in, y es contra esto que se
              mide su cumplimiento. También decide a qué hora puede cerrar su
              jornada: antes de su salida necesita que alguien se lo autorice.
            </p>

            <HorarioSemanal dias={semana} comida={comida}
                            onDias={setSemana} onComida={setComida} />

            {editable ? (
              <div className="dos" style={{ marginTop: 10 }}>
                <button type="button" className="btn sec"
                        onClick={() => setEditando(null)}>Cancelar</button>
                <button type="button" className="btn" disabled={guardando}
                        onClick={guardar}>
                  {guardando ? 'Guardando…' : 'Guardar horario'}
                </button>
              </div>
            ) : (
              <div className="dos" style={{ marginTop: 10 }}>
                <button type="button" className="btn sec"
                        onClick={() => setEditando(null)}>Cerrar</button>
              </div>
            )}
          </div>
        </>
      )}
    </>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  bajarFormulario, formularioGuardado, apuntarRespuestas, respuestasGuardadas,
  apuntarVentas, ventasGuardadas,
  sincronizar, type FormularioGuardado, type Sku,
} from './compartido/sinSenal'
import {
  seMuestra, pendientes as faltantes, soportada, piezasDe,
  type Pregunta, type Respuestas, type Valor, type TicketLocal,
} from './compartido/reglasFormulario'
import {
  guardarFoto, fotosDe, descartarFoto, imagenDe, type FotoPendiente,
} from './compartido/fotos'
import Firma from './Firma'
import LectorCodigo from './LectorCodigo'
import Dialogo from './Dialogo'

// =====================================================================
// La captura del formulario, version navegador
//
// Se guarda en cada cambio, no al final: una auditoria son veinticinco
// preguntas y si la pagina se recarga a la veinte, el promotor no las
// vuelve a teclear. Lo guardado vive en el telefono —IndexedDB— y sale
// solo cuando hay red.
//
// Las preguntas se agrupan por bloque —llegada, disponibilidad,
// precio…— porque veinticinco seguidas sin separacion son un muro, y
// porque el promotor recorre la tienda por zonas, no por numero de
// pregunta.
//
// Las reglas de que se muestra y que falta salen de
// compartido/reglasFormulario.ts, el mismo archivo que usa la
// aplicacion nativa. Aqui solo esta la pantalla.
// =====================================================================

/** Lo que se espera a que el promotor deje de teclear antes de mandar. */
const ESPERA_ENVIO_MS = 1500

type Props = {
  itinerarioId: string
  formularioId: string
  clienteId: string
  onCerrar: () => void
}

export default function Formulario({ itinerarioId, formularioId, clienteId, onCerrar }: Props) {
  const [datos, setDatos] = useState<FormularioGuardado | null>(null)
  const [respuestas, setRespuestas] = useState<Respuestas>({})
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [desactivado, setDesactivado] = useState(false)
  // Las fotos no viven en respuestas: son archivos con su propia cola.
  const [tickets, setTickets] = useState<TicketLocal[]>([])
  const [fotos, setFotos] = useState<FotoPendiente[]>([])
  const [tomando, setTomando] = useState(false)
  const [porQuitar, setPorQuitar] = useState<FotoPendiente | null>(null)
  const [avisoFoto, setAvisoFoto] = useState('')

  useEffect(() => {
    let vivo = true
    ;(async () => {
      // Lo guardado primero: es instantaneo y funciona sin red. La
      // bajada refresca despues, por si la oficina movio el formulario.
      const guardado = await formularioGuardado(formularioId)
      if (vivo && guardado) setDatos(guardado)

      const yaTomadas = await fotosDe(itinerarioId)
      if (vivo) setFotos(yaTomadas)

      const ventasPrevias = await ventasGuardadas(itinerarioId)
      const previas = await respuestasGuardadas(itinerarioId)
      if (vivo) {
        setTickets(ventasPrevias)
        const r: Respuestas = {}
        Object.entries(previas).forEach(([k, v]) => { r[k] = v.valor as Valor })
        setRespuestas(r)
      }

      const r = await bajarFormulario(formularioId, clienteId)
        .catch((e: { message?: string }) =>
          ({ datos: null, error: String(e?.message ?? e), desactivado: false }))
      if (!vivo) return

      // La oficina lo saco de circulacion mientras el promotor
      // trabajaba. No se le cobra a el: se le dice y puede cerrar su
      // visita sin llenarlo.
      if (r.desactivado) {
        setDatos(null)
        setDesactivado(true)
        setCargando(false)
        return
      }

      if (r.datos) setDatos(r.datos)
      if (!guardado && !r.datos) {
        // El mensaje del servidor va tal cual: un "no se pudo" a secas
        // obliga a adivinar, y adivinar cuesta un viaje a la tienda.
        setError('No se pudo cargar el formulario y no hay una copia en el '
          + 'teléfono. Busca señal y vuelve a entrar.'
          + (r.error ? ` El servidor dice: ${r.error}` : ''))
      }
      setCargando(false)
    })()
    return () => { vivo = false }
  }, [formularioId, clienteId, itinerarioId])

  const preguntas = datos?.preguntas ?? []
  const skus = useMemo(() => datos?.skus ?? [], [datos])
  const idsSku = useMemo(() => skus.map(s => s.id), [skus])
  // Cuantas evidencias hay por pregunta: es lo que decide si una
  // pregunta de foto ya quedo cubierta.
  const porPregunta = useMemo(() => {
    const m: Record<string, number> = {}
    fotos.forEach(f2 => {
      if (f2.pregunta_id) m[f2.pregunta_id] = (m[f2.pregunta_id] ?? 0) + 1
    })
    return m
  }, [fotos])
  const faltan = faltantes(preguntas, respuestas, idsSku, porPregunta, tickets.length)

  async function capturar(p: Pregunta, archivo: File) {
    if (tomando) return
    setTomando(true)
    const r = await guardarFoto(archivo, {
      tipo: 'pregunta', itinerarioId, preguntaId: p.id, clienteId,
    })
    setTomando(false)
    if (r.ok) {
      setFotos(await fotosDe(itinerarioId))
      // La foto si sale de inmediato: pesa, y mientras mas pronto
      // empiece, mas probable es que termine antes de salir de la
      // tienda.
      sincronizar().catch(() => {})
      return
    }
    if (!r.cancelada) setAvisoFoto(r.error)
  }

  // Los tickets no viven en respuestas sino aparte, porque asi los
  // guarda la base: cuelgan de la visita, no de la pregunta. La
  // pregunta solo decide si la pantalla aparece.
  function guardarTickets(nuevos: TicketLocal[]) {
    setTickets(nuevos)
    apuntarVentas(itinerarioId, nuevos).then(mandarPronto).catch(() => {})
  }

  async function fotoDeTicket(ventaLocal: string, archivo: File) {
    if (tomando) return
    setTomando(true)
    const r = await guardarFoto(archivo, {
      tipo: 'venta', itinerarioId, clienteId, ventaLocal,
    })
    setTomando(false)
    if (r.ok) {
      setFotos(await fotosDe(itinerarioId))
      sincronizar().catch(() => {})
      return
    }
    if (!r.cancelada) setAvisoFoto(r.error)
  }

  async function quitarYa(foto: FotoPendiente) {
    setPorQuitar(null)
    await descartarFoto(foto.id)
    setFotos(await fotosDe(itinerarioId))
  }

  // Guardar en el telefono va en cada cambio: es instantaneo y es lo
  // que protege al promotor si la pagina se recarga. Mandar al
  // servidor no: escribir "Okey" son cuatro teclas y eran cuatro
  // viajes a la red, con la pantalla peleandose con ellos.
  const porMandar = useRef<ReturnType<typeof setTimeout> | null>(null)
  function mandarPronto() {
    if (porMandar.current) clearTimeout(porMandar.current)
    porMandar.current = setTimeout(() => {
      porMandar.current = null
      sincronizar().catch(() => {})
    }, ESPERA_ENVIO_MS)
  }
  // Al salir del formulario se manda lo que quedara en el aire.
  useEffect(() => () => {
    if (porMandar.current) {
      clearTimeout(porMandar.current)
      sincronizar().catch(() => {})
    }
  }, [])

  function responder(p: Pregunta, valor: Valor) {
    setRespuestas(r => ({ ...r, [p.id]: valor }))
    apuntarRespuestas(itinerarioId, { [p.id]: { tipo: p.tipo, valor } })
      .then(mandarPronto)
      .catch(() => {})
  }

  // Agrupadas por bloque, conservando el orden de captura.
  const bloques = useMemo(() => {
    const out: { nombre: string; preguntas: Pregunta[] }[] = []
    preguntas.forEach(p => {
      const nombre = String(
        (p.config as Record<string, unknown> | null)?.bloque ?? 'Preguntas')
      const ultimo = out[out.length - 1]
      if (ultimo && ultimo.nombre === nombre) ultimo.preguntas.push(p)
      else out.push({ nombre, preguntas: [p] })
    })
    return out
  }, [preguntas])

  if (cargando) {
    return (
      <div className="pantalla centrado">
        <span className="cargando grande" aria-hidden="true" />
        <p className="ayuda">Abriendo el formulario…</p>
      </div>
    )
  }

  return (
    <div className="pantalla">
      <header className="cabecera">
        <button type="button" className="enlace volver" onClick={onCerrar}>
          <span aria-hidden="true">‹</span> Visita
        </button>
        <span className={'cuenta-faltan' + (faltan.length === 0 ? ' listo' : '')}>
          {faltan.length === 0
            ? 'Completo'
            : `Faltan ${faltan.length} obligatoria${faltan.length === 1 ? '' : 's'}`}
        </span>
      </header>

      <div className="cuerpo">
        {desactivado && (
          <div className="aviso" role="status">
            La oficina dio de baja este formulario, así que ya no hay que
            llenarlo. Vuelve a la visita y ciérrala normal.
          </div>
        )}

        {error !== '' && <div className="aviso" role="status">{error}</div>}

        {bloques.map(b => {
          const visibles = b.preguntas.filter(p => seMuestra(p, respuestas))
          if (visibles.length === 0) return null
          return (
            <section key={b.nombre + b.preguntas[0].id} className="bloque">
              <h2 className="bloque-titulo">{b.nombre.toUpperCase()}</h2>
              {visibles.map(p => (
                <Campo key={p.id} pregunta={p} valor={respuestas[p.id]} skus={skus}
                       falta={faltan.some(x => x.id === p.id)}
                       fotos={fotos.filter(x => x.pregunta_id === p.id)}
                       tomando={tomando}
                       tickets={tickets}
                       fotosVenta={fotos}
                       onTickets={guardarTickets}
                       onFotoTicket={(local, a) => { void fotoDeTicket(local, a) }}
                       onFoto={a => { void capturar(p, a) }}
                       onQuitarFoto={setPorQuitar}
                       onCambio={v => responder(p, v)} />
              ))}
            </section>
          )
        })}

        <p className="nota">
          Lo que capturas se guarda en el teléfono conforme lo escribes, aunque
          no haya señal. Sale solo cuando la haya.
        </p>
      </div>

      {porQuitar && (
        <Dialogo titulo="Quitar esta foto"
                 onCerrar={() => setPorQuitar(null)}
                 acciones={[
                   { texto: 'CONSERVARLA', onPress: () => setPorQuitar(null) },
                   { texto: 'QUITARLA', principal: true,
                     onPress: () => { void quitarYa(porQuitar) } },
                 ]}>
          <p className="ayuda">¿Seguro? No se puede recuperar.</p>
        </Dialogo>
      )}

      {avisoFoto !== '' && (
        <Dialogo titulo="No se pudo tomar la foto"
                 onCerrar={() => setAvisoFoto('')}
                 acciones={[{ texto: 'ENTENDIDO', principal: true,
                              onPress: () => setAvisoFoto('') }]}>
          <p className="ayuda">{avisoFoto}</p>
        </Dialogo>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------

/** La miniatura. La imagen vive en IndexedDB, asi que hay que pedirla. */
function Miniatura({ foto }: { foto: FotoPendiente }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    imagenDe(foto).then(d => { if (vivo) setSrc(d) }).catch(() => {})
    return () => { vivo = false }
  }, [foto])
  // alt vacio a proposito: el pie de abajo ya dice lo que es, y un
  // lector de pantalla leyendo "foto tomada" dos veces estorba.
  return src
    ? <img className="tira-imagen" src={src} alt="" />
    : <span className="tira-imagen vacia" aria-hidden="true" />
}

/**
 * Las fotos de una pregunta. Se ven en miniatura porque el promotor
 * tiene que poder notar que salio movida o que agarro el anaquel
 * equivocado: una lista de "foto 1, foto 2" no sirve para eso.
 *
 * La marca de "en el teléfono" es a proposito. Mientras la foto no
 * haya salido, el promotor debe saberlo; terminar la jornada creyendo
 * que todo se entrego es el error que no se puede deshacer.
 *
 * Para quitarla hay un boton y no una pulsacion larga: en el navegador
 * la pulsacion larga es el menu de "guardar imagen" del propio
 * telefono, y pelearse con el solo logra que a veces no funcione
 * ninguno de los dos.
 *
 * Y el boton de tomar ES el campo de archivo, igual que en la foto de
 * llegada. Aqui el toque y la camara estaban pegados, asi que
 * funcionaba, pero bastaba con meter un await antes para romperlo en
 * iPhone sin que nada avisara —fue exactamente lo que paso en la
 * pantalla de llegada—. Asi ya no se puede romper.
 */
function Fotos({ fotos, tomando, onFoto, onQuitar }: {
  fotos: FotoPendiente[]
  tomando: boolean
  onFoto: (archivo: File) => void
  onQuitar: (f: FotoPendiente) => void
}) {
  return (
    <div>
      {fotos.length > 0 && (
        <ul className="tiras">
          {fotos.map(f2 => (
            <li key={f2.id} className="tira">
              <Miniatura foto={f2} />
              <span className="tira-pie">
                {f2.subida ? 'Entregada' : 'En el teléfono'}
              </span>
              {!f2.subida && (
                <button type="button" className="tira-quitar"
                        onClick={() => onQuitar(f2)}
                        aria-label="Quitar esta foto">
                  <span aria-hidden="true">×</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <label className={'btn camara etiqueta-camara' + (tomando ? ' ocupado' : '')}>
        {tomando ? 'Guardando la foto…' : fotos.length ? 'TOMAR OTRA' : 'TOMAR FOTO'}
        <input type="file" accept="image/*" capture="environment"
               className="oculto-visualmente" disabled={tomando}
               onChange={e => {
                 const a = e.target.files?.[0]
                 e.target.value = ''
                 if (a) onFoto(a)
               }} />
      </label>
    </div>
  )
}

// ---------------------------------------------------------------------

function Campo({ pregunta, valor, skus, falta, fotos, tomando,
                 tickets, fotosVenta, onTickets, onFotoTicket,
                 onFoto, onQuitarFoto, onCambio }: {
  pregunta: Pregunta
  valor: Valor | undefined
  skus: Sku[]
  falta: boolean
  fotos: FotoPendiente[]
  tomando: boolean
  tickets: TicketLocal[]
  fotosVenta: FotoPendiente[]
  onTickets: (t: TicketLocal[]) => void
  onFotoTicket: (ventaLocal: string, archivo: File) => void
  onFoto: (archivo: File) => void
  onQuitarFoto: (f: FotoPendiente) => void
  onCambio: (v: Valor) => void
}) {
  const p = pregunta
  const id = 'p-' + p.id
  return (
    <div className={'campo-pregunta' + (falta ? ' falta' : '')}>
      <label className="pregunta" htmlFor={id}>
        {p.texto}
        {p.obligatoria && <span className="obligatoria" aria-label="obligatoria"> *</span>}
      </label>

      {!soportada(p.tipo) ? (
        <p className="sin-soporte">
          Este tipo de pregunta todavía no se captura desde el teléfono.
        </p>
      ) : p.tipo === 'firma' ? (
        <Firma valor={valor} onCambio={v => onCambio(v)} />
      ) : p.tipo === 'codigo_barras' ? (
        <LectorCodigo valor={valor} onCambio={v => onCambio(v)} />
      ) : p.tipo === 'foto' ? (
        <Fotos fotos={fotos} tomando={tomando} onFoto={onFoto} onQuitar={onQuitarFoto} />
      ) : p.tipo === 'booleano' ? (
        <div className="dos-botones" role="radiogroup" aria-labelledby={id}>
          <Opcion texto="SÍ" activo={valor === true} onPress={() => onCambio(true)} />
          <Opcion texto="NO" activo={valor === false} onPress={() => onCambio(false)} />
        </div>
      ) : p.tipo === 'opcion_unica' ? (
        <div className="lista-opciones" role="radiogroup" aria-labelledby={id}>
          {p.opcion_pregunta.map(o => (
            <Opcion key={o.id} texto={o.texto} ancho activo={valor === o.id}
                    onPress={() => onCambio(o.id)} />
          ))}
        </div>
      ) : p.tipo === 'opcion_multiple' ? (
        <div className="lista-opciones" role="group" aria-labelledby={id}>
          {p.opcion_pregunta.map(o => {
            const puestas = Array.isArray(valor) ? valor : []
            const on = puestas.includes(o.id)
            return (
              <Opcion key={o.id} texto={o.texto} ancho activo={on} casilla
                      onPress={() => onCambio(on ? puestas.filter(x => x !== o.id)
                                                 : [...puestas, o.id])} />
            )
          })}
        </div>
      ) : p.tipo === 'venta' ? (
        <Ventas tickets={tickets} skus={skus} fotos={fotosVenta} tomando={tomando}
                sinVentas={valor === false}
                onTickets={onTickets} onFotoTicket={onFotoTicket}
                onSinVentas={v => onCambio(v)} />
      ) : p.tipo === 'existencia_sku' || p.tipo === 'precio_sku' ? (
        <PorSku pregunta={p} valor={valor} skus={skus} onCambio={onCambio} />
      ) : p.tipo === 'texto' ? (
        <textarea id={id} className="campo-texto area" rows={3}
                  value={valor == null ? '' : String(valor)}
                  onChange={e => onCambio(e.target.value)} />
      ) : p.tipo === 'fecha' ? (
        // El selector de fecha del navegador: el promotor ya lo conoce
        // y no hay que teclear aaaa-mm-dd a mano.
        <input id={id} className="campo-texto cifras" type="date"
               value={valor == null ? '' : String(valor)}
               onChange={e => onCambio(e.target.value === '' ? null : e.target.value)} />
      ) : p.tipo === 'numero' ? (
        <input id={id} className="campo-texto cifras" type="text" inputMode="decimal"
               value={valor == null ? '' : String(valor)}
               onChange={e => onCambio(e.target.value === '' ? null : e.target.value)} />
      ) : (
        <input id={id} className="campo-texto" type="text"
               value={valor == null ? '' : String(valor)}
               onChange={e => onCambio(e.target.value)} />
      )}
    </div>
  )
}

/** Un uuid para el ticket, hecho aqui porque sin señal no hay servidor. */
function nuevoLocal() {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  return 'tk-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
}

/**
 * La captura de ventas: una lista de tickets, y cada ticket con sus
 * productos y su foto.
 *
 * EL TICKET ES EL OBJETO, NO LA VENTA SUELTA
 * Un cliente que se lleva dos botellas genera un papel, no dos. Si
 * cada producto pidiera su foto, el promotor fotografiaria el mismo
 * ticket dos veces: el doble de fotos, el doble de peso, y ninguna
 * forma de saber si son dos ventas o una capturada dos veces.
 *
 * EL CERO SE DICE
 * Un dia sin ventas es un dato. Si no se pudiera decir "no hubo", un
 * dia flojo y un promotor que nunca abrio esta pantalla se verian
 * igual, y la pregunta no podria ser obligatoria.
 */
function Ventas({ tickets, skus, fotos, tomando, sinVentas,
                  onTickets, onFotoTicket, onSinVentas }: {
  tickets: TicketLocal[]
  skus: Sku[]
  fotos: FotoPendiente[]
  tomando: boolean
  sinVentas: boolean
  onTickets: (t: TicketLocal[]) => void
  onFotoTicket: (ventaLocal: string, archivo: File) => void
  onSinVentas: (v: Valor) => void
}) {
  // El ticket que se esta capturando. Su id_local se genera al abrir
  // el editor y no al guardar, porque la foto se toma con el papel en
  // la mano —antes de guardar— y necesita saber a que ticket cuelga.
  const [borrador, setBorrador] = useState<TicketLocal | null>(null)
  const [cantidades, setCantidades] = useState<Record<string, string>>({})
  const [folio, setFolio] = useState('')

  const nombreSku = (id: string) =>
    skus.find(k => k.id === id)?.nombre ?? 'Producto dado de baja'
  const fotoDe = (local: string) => fotos.find(f => f.venta_local === local)

  if (skus.length === 0) {
    return <p className="sin-soporte">Este cliente todavía no tiene SKUs en el catálogo.</p>
  }

  function abrir() {
    setBorrador({ id_local: nuevoLocal(), folio: null,
                  capturada_en: new Date().toISOString(), renglones: [] })
    setCantidades({})
    setFolio('')
  }

  function guardar() {
    if (!borrador) return
    const renglones = Object.entries(cantidades)
      .map(([sku_id, txt]) => ({ sku_id, cantidad: Number(txt) }))
      .filter(r => Number.isFinite(r.cantidad) && r.cantidad > 0)
    if (renglones.length === 0) return
    onTickets([...tickets, { ...borrador, folio: folio.trim() || null, renglones }])
    // Capturar un ticket contesta la pregunta: ya no es "no hubo".
    onSinVentas(true)
    setBorrador(null)
  }

  const piezasBorrador = Object.values(cantidades)
    .reduce((t, x) => t + (Number(x) || 0), 0)

  return (
    <div className="ventas">
      {tickets.length > 0 && (
        <ul className="tickets">
          {tickets.map((t, i) => {
            const f = fotoDe(t.id_local)
            return (
              <li key={t.id_local} className="ticket">
                <div className="ticket-tope">
                  <span className="ticket-num">Ticket {i + 1}</span>
                  <span className="ticket-piezas cifras">
                    {piezasDe(t)} {piezasDe(t) === 1 ? 'pieza' : 'piezas'}
                  </span>
                  <button type="button" className="ticket-quitar"
                          aria-label={`Quitar el ticket ${i + 1}`}
                          onClick={() => {
                            const quedan = tickets.filter(x => x.id_local !== t.id_local)
                            onTickets(quedan)
                            if (quedan.length === 0) onSinVentas(null)
                          }}>
                    <span aria-hidden="true">×</span>
                  </button>
                </div>

                <ul className="ticket-renglones">
                  {t.renglones.map(r => (
                    <li key={r.sku_id}>
                      <span>{nombreSku(r.sku_id)}</span>
                      <span className="cifras">× {r.cantidad}</span>
                    </li>
                  ))}
                </ul>

                {t.folio && <p className="ticket-folio cifras">Folio {t.folio}</p>}

                {f ? (
                  <p className="ticket-foto-ok">
                    Foto {f.subida ? 'entregada' : 'guardada en el teléfono'}
                  </p>
                ) : (
                  <label className={'btn sec etiqueta-camara ticket-foto' + (tomando ? ' ocupado' : '')}>
                    {tomando ? 'Guardando la foto…' : 'FOTO DEL TICKET'}
                    <input type="file" accept="image/*" capture="environment"
                           className="oculto-visualmente" disabled={tomando}
                           onChange={e => {
                             const a = e.target.files?.[0]
                             e.target.value = ''
                             if (a) onFotoTicket(t.id_local, a)
                           }} />
                  </label>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {borrador ? (
        <div className="ticket-nuevo">
          <h3 className="ticket-nuevo-titulo">Ticket nuevo</h3>

          <label className="ticket-folio-campo">
            <span>Folio del ticket (opcional)</span>
            <input className="campo-texto cifras" type="text" inputMode="numeric"
                   value={folio} onChange={e => setFolio(e.target.value)} />
          </label>

          <ul className="skus">
            {skus.map(k => (
              <li key={k.id} className="sku">
                <div className="sku-nombre">
                  <span className="sku-codigo cifras">{k.codigo}</span>
                  <span className="sku-texto">{k.nombre}</span>
                </div>
                <input className="campo-texto precio cifras" type="text"
                       inputMode="numeric" placeholder="0"
                       aria-label={`Piezas vendidas de ${k.nombre}`}
                       value={cantidades[k.id] ?? ''}
                       onChange={e => setCantidades(c =>
                         ({ ...c, [k.id]: e.target.value }))} />
              </li>
            ))}
          </ul>

          {/* La foto se puede tomar con el ticket todavia en la mano,
              antes de guardarlo: su id ya existe desde que se abrio
              este editor. */}
          {fotoDe(borrador.id_local) ? (
            <p className="ticket-foto-ok">Foto guardada</p>
          ) : (
            <label className={'btn sec etiqueta-camara ticket-foto' + (tomando ? ' ocupado' : '')}>
              {tomando ? 'Guardando la foto…' : 'FOTO DEL TICKET'}
              <input type="file" accept="image/*" capture="environment"
                     className="oculto-visualmente" disabled={tomando}
                     onChange={e => {
                       const a = e.target.files?.[0]
                       e.target.value = ''
                       if (a) onFotoTicket(borrador.id_local, a)
                     }} />
            </label>
          )}

          <div className="ticket-acciones">
            <button type="button" className="btn sec"
                    onClick={() => setBorrador(null)}>CANCELAR</button>
            <button type="button" className="btn" disabled={piezasBorrador <= 0}
                    onClick={guardar}>
              GUARDAR TICKET
            </button>
          </div>
          {piezasBorrador <= 0 && (
            <p className="ayuda">Anota cuántas piezas se vendieron de al menos un producto.</p>
          )}
        </div>
      ) : (
        <button type="button" className="btn bloque" onClick={abrir}>
          {tickets.length ? 'AGREGAR OTRO TICKET' : 'AGREGAR TICKET'}
        </button>
      )}

      {tickets.length === 0 && !borrador && (
        <button type="button"
                className={'btn sec bloque sin-ventas' + (sinVentas ? ' on' : '')}
                aria-pressed={sinVentas}
                onClick={() => onSinVentas(sinVentas ? null : false)}>
          {sinVentas ? 'HOY NO HUBO VENTAS ✓' : 'HOY NO HUBO VENTAS'}
        </button>
      )}
    </div>
  )
}

/** Las preguntas que se contestan SKU por SKU, en una sola pantalla. */
function PorSku({ pregunta, valor, skus, onCambio }: {
  pregunta: Pregunta
  valor: Valor | undefined
  skus: Sku[]
  onCambio: (v: Valor) => void
}) {
  const mapa = (valor ?? {}) as Record<string, number | boolean>
  const poner = (id: string, v: number | boolean | null) => {
    const copia = { ...mapa }
    if (v === null) delete copia[id]
    else copia[id] = v
    onCambio(copia)
  }

  if (skus.length === 0) {
    return <p className="sin-soporte">Este cliente todavía no tiene SKUs en el catálogo.</p>
  }

  return (
    <ul className="skus">
      {skus.map(k => (
        <li key={k.id} className="sku">
          <div className="sku-nombre">
            <span className="sku-codigo cifras">{k.codigo}</span>
            <span className="sku-texto">{k.nombre}</span>
          </div>

          {pregunta.tipo === 'existencia_sku' ? (
            <div className="dos-chicos" role="radiogroup"
                 aria-label={`Existencia de ${k.nombre}`}>
              <Opcion chico texto="HAY" activo={mapa[k.id] === true}
                      onPress={() => poner(k.id, true)} />
              <Opcion chico texto="NO HAY" activo={mapa[k.id] === false}
                      onPress={() => poner(k.id, false)} />
            </div>
          ) : (
            <input className="campo-texto precio cifras" type="text" inputMode="decimal"
                   aria-label={`Precio de ${k.nombre}`}
                   value={mapa[k.id] == null ? '' : String(mapa[k.id])}
                   onChange={e => poner(k.id, e.target.value === ''
                     ? null : Number(e.target.value))}
                   placeholder={k.precio_sugerido != null
                     ? String(k.precio_sugerido) : '0.00'} />
          )}
        </li>
      ))}
    </ul>
  )
}

function Opcion({ texto, activo, onPress, ancho, chico, casilla }: {
  texto: string
  activo: boolean
  onPress: () => void
  ancho?: boolean
  chico?: boolean
  /** De varias: se anuncia como casilla y no como radio. */
  casilla?: boolean
}) {
  return (
    <button type="button"
            className={'opcion' + (ancho ? ' ancha' : '') + (chico ? ' chica' : '')
                       + (activo ? ' on' : '')}
            role={casilla ? 'checkbox' : 'radio'}
            aria-checked={activo}
            onClick={onPress}>
      {texto}
    </button>
  )
}

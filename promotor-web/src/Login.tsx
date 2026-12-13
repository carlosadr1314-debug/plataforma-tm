import { useEffect, useRef, useState, type ReactNode } from 'react'
import AsyncStorage from './almacen'
import { supabase } from './compartido/supabase'
import Teclado from './Teclado'

// =====================================================================
// Entrar
//
// El promotor no entra con correo: entra con el codigo de su empresa,
// su codigo de empleado y un NIP de ocho digitos. El correo existe
// —Supabase lo exige— pero se arma solo:
//
//     <codigo de empleado>@<codigo de empresa>.promotor.local
//
// y nadie lo escribe nunca. Asi el codigo de empleado puede repetirse
// entre empresas sin chocar.
//
// Se pregunta de a un dato por pantalla:
//   · empresa  — una sola vez, al instalar
//   · empleado — una sola vez, la primera mañana
//   · NIP      — lo unico que se teclea de ahi en adelante
//
// Es la misma logica que la nativa, a proposito: un promotor que
// cambia de telefono no tiene que aprender otra cosa.
// =====================================================================

const LARGO_NIP = 8
const MIN_CODIGO = 4
const MAX_CODIGO = 10

const LLAVE_EMPRESA = 'tm.empresa'
const LLAVE_CODIGO = 'tm.codigo'

// Se normaliza al escribir y no al validar: el promotor puede
// teclearlo con mayusculas o con un espacio colado.
const limpiarEmpresa = (t: string) =>
  t.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 30)

type Paso = 'empresa' | 'codigo' | 'nip'

export default function Login() {
  const [paso, setPaso] = useState<Paso>('nip')
  const [abriendo, setAbriendo] = useState(true)

  const [empresa, setEmpresa] = useState('')
  const [empresaEscrita, setEmpresaEscrita] = useState('')
  const [codigo, setCodigo] = useState('')
  const [nip, setNip] = useState('')

  const [error, setError] = useState('')
  const [entrando, setEntrando] = useState(false)

  // Con que se intento la ultima vez, para que el envio automatico no
  // se dispare dos veces con lo mismo.
  //
  // Guarda la identidad COMPLETA y no solo el NIP. Guardando solo el
  // NIP pasaba esto: se equivocaba de empresa, el NIP fallaba, volvia
  // a corregir la empresa y regresaba con los ocho digitos todavia
  // puestos. El envio automatico veia el mismo NIP de antes y no
  // mandaba nada; borrar un digito y volver a escribirlo tampoco
  // servia, porque quedaba igualito. El promotor se quedaba mirando
  // un NIP lleno que no hacia nada.
  const intentado = useRef('')
  const huella = `${empresa}|${codigo}|${nip}`

  useEffect(() => {
    (async () => {
      let emp = '', cod = ''
      try {
        const guardado = await AsyncStorage.multiGet([LLAVE_EMPRESA, LLAVE_CODIGO])
        emp = guardado[0][1] ?? ''
        cod = guardado[1][1] ?? ''
      } catch {
        // Si el almacenamiento falla se pregunta todo otra vez: molesta,
        // pero no deja a nadie fuera.
      }
      setEmpresa(emp)
      setCodigo(cod)
      setPaso(!emp ? 'empresa' : !cod ? 'codigo' : 'nip')
      setAbriendo(false)
    })()
  }, [])

  async function entrar(clave: string) {
    setEntrando(true)
    const { error: err } = await supabase.auth.signInWithPassword({
      email: `${codigo}@${empresa}.promotor.local`,
      password: clave,
    })
    setEntrando(false)
    if (!err) return

    // Supabase responde lo mismo si la cuenta no existe que si el NIP
    // esta mal, y aqui el correo lleva dentro los tres datos. No se
    // puede saber cual fallo, asi que se nombran los tres.
    setError(err.message.toLowerCase().includes('invalid')
      ? 'No se pudo entrar. Revisa tu NIP, y que tu código de empleado '
        + `(${codigo}) y el de tu empresa (${empresa}) sean los correctos.`
      : 'No se pudo entrar. Revisa que tengas señal e inténtalo otra vez.')
  }

  // El NIP se manda solo al llegar a los ocho digitos, como la pantalla
  // de bloqueo del telefono. Si falla, los digitos se quedan puestos:
  // se corrige el ultimo con BORRAR y vuelve a mandarse al completarlo.
  useEffect(() => {
    if (paso !== 'nip' || entrando) return
    if (nip.length !== LARGO_NIP || intentado.current === huella) return
    intentado.current = huella
    entrar(nip)
  }, [nip, paso, entrando, huella])

  function escribir(d: string) {
    setError('')
    if (paso === 'codigo') setCodigo(v => (v.length >= MAX_CODIGO ? v : v + d))
    else setNip(v => (v.length >= LARGO_NIP ? v : v + d))
  }
  function borrar() {
    setError('')
    if (paso === 'codigo') setCodigo(v => v.slice(0, -1))
    else setNip(v => v.slice(0, -1))
  }
  function limpiar() {
    setError('')
    if (paso === 'codigo') setCodigo('')
    else setNip('')
  }

  function irAEmpresa() {
    setEmpresaEscrita(empresa)
    setError('')
    // Se limpia: si va a cambiar de empresa, el NIP que tecleo era
    // para otra cuenta. Dejarlo puesto hace creer que ya esta listo.
    setNip('')
    setPaso('empresa')
  }

  function guardarEmpresa() {
    const limpia = limpiarEmpresa(empresaEscrita)
    if (limpia.length < 3) {
      setError('El código de la empresa tiene al menos tres letras. '
        + 'Si no lo sabes, pídeselo a tu supervisor.')
      return
    }
    setError('')
    setEmpresa(limpia)
    setPaso(codigo.length >= MIN_CODIGO ? 'nip' : 'codigo')
    AsyncStorage.setItem(LLAVE_EMPRESA, limpia).catch(() => {})
  }

  function guardarCodigo() {
    if (codigo.length < MIN_CODIGO) {
      setError(`Tu código de empleado tiene al menos ${MIN_CODIGO} dígitos.`)
      return
    }
    setError('')
    setNip('')
    intentado.current = ''
    setPaso('nip')
    AsyncStorage.setItem(LLAVE_CODIGO, codigo).catch(() => {})
  }

  if (abriendo) {
    return (
      <div className="pantalla centrado">
        <span className="cargando" role="status" aria-label="Abriendo" />
      </div>
    )
  }

  // ---------------------------------------------------------------
  // De que empresa es este telefono
  // ---------------------------------------------------------------
  if (paso === 'empresa') {
    return (
      <div className="pantalla">
        <Encabezado />
        <form className="caja" onSubmit={e => { e.preventDefault(); guardarEmpresa() }}>
          <h1 className="titulo">¿De qué empresa eres?</h1>
          <p className="ayuda">
            Se escribe una sola vez. Es el código corto de tu empresa, no el
            nombre completo.
          </p>

          {error !== '' && <Aviso texto={error} />}

          <label className="etiqueta" htmlFor="empresa">Código de empresa</label>
          <input id="empresa" className="campo-texto" type="text"
                 value={empresaEscrita}
                 onChange={e => setEmpresaEscrita(limpiarEmpresa(e.target.value))}
                 autoCapitalize="none" autoCorrect="off" autoFocus
                 maxLength={30} placeholder="ejemplo" inputMode="text" />

          <button type="submit" className="btn">CONTINUAR</button>

          {empresa !== '' && (
            <button type="button" className="enlace"
                    onClick={() => { setError(''); setPaso('nip') }}>
              Cancelar
            </button>
          )}
        </form>
      </div>
    )
  }

  // ---------------------------------------------------------------
  // Codigo de empleado
  // ---------------------------------------------------------------
  if (paso === 'codigo') {
    return (
      <Marco empresa={empresa} onCambiarEmpresa={irAEmpresa} error={error}
             titulo="Tu código de empleado"
             ayuda="Se guarda en este teléfono y no vuelve a pedirse."
             campo={
               <Casilla etiqueta="Código de empleado"
                        lectura={codigo === ''
                          ? 'vacío'
                          : `${codigo.split('').join(' ')}, ${codigo.length} dígitos`}>
                 <span className="linea-valor">
                   <span className={'valor' + (codigo === '' ? ' vacio' : '')}>
                     {codigo === '' ? '––––' : codigo}
                   </span>
                   {/* Cuantos lleva. El codigo lo asigna la oficina y
                       puede ser de cuatro a diez digitos segun la
                       empresa, asi que la aplicacion no puede exigir
                       un largo; lo que si puede es enseñarlo, para que
                       un digito de mas no pase desapercibido. */}
                   {codigo !== '' && (
                     <span className="cuenta-digitos cifras">
                       {codigo.length} {codigo.length === 1 ? 'dígito' : 'dígitos'}
                     </span>
                   )}
                 </span>
               </Casilla>
             }
             onDigito={escribir} onBorrar={borrar} onLimpiar={limpiar}
             pie={
               <button type="button" className="btn" onClick={guardarCodigo}
                       disabled={codigo.length < MIN_CODIGO}>
                 SIGUIENTE
               </button>
             } />
    )
  }

  // ---------------------------------------------------------------
  // NIP, lo unico de todos los dias
  // ---------------------------------------------------------------
  return (
    <Marco empresa={empresa} onCambiarEmpresa={irAEmpresa} error={error}
           titulo="Tu NIP"
           codigo={codigo}
           onCambiarCodigo={() => {
             setError(''); setNip(''); intentado.current = ''; setPaso('codigo')
           }}
           campo={
             <Casilla etiqueta="NIP" lectura={`${nip.length} de ${LARGO_NIP} dígitos`}>
               <div className="puntos">
                 {Array.from({ length: LARGO_NIP }).map((_, i) => (
                   <span key={i} className={'punto' + (i < nip.length ? ' lleno' : '')} />
                 ))}
               </div>
             </Casilla>
           }
           onDigito={escribir} onBorrar={borrar} onLimpiar={limpiar}
           pie={entrando
             ? <div style={{ textAlign: 'center', padding: 10 }}>
                 <span className="cargando" role="status" aria-label="Entrando" />
               </div>
             : null} />
  )
}

// ---------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------

const Encabezado = () => (
  <>
    <div className="marca">PLATAFORMA TM</div>
    <div className="sub-marca">Aplicación del promotor</div>
  </>
)

const Aviso = ({ texto }: { texto: string }) => (
  <div className="aviso" role="alert">{texto}</div>
)

function Casilla({ etiqueta, lectura, children }: {
  etiqueta: string; lectura: string; children: ReactNode
}) {
  return (
    <div className="casilla">
      <span className="etiqueta">{etiqueta}</span>
      {/* Lo que ve el ojo son puntos o dígitos sueltos; esto es lo que
          lee en voz alta un lector de pantalla. */}
      <span aria-live="polite" className="oculto-visual">{lectura}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  )
}

function Marco({ empresa, onCambiarEmpresa, error, titulo, ayuda, codigo,
                 onCambiarCodigo, campo, onDigito, onBorrar, onLimpiar, pie }: {
  empresa: string
  onCambiarEmpresa: () => void
  error: string
  titulo: string
  ayuda?: string
  codigo?: string
  onCambiarCodigo?: () => void
  campo: ReactNode
  onDigito: (d: string) => void
  onBorrar: () => void
  onLimpiar: () => void
  pie: ReactNode
}) {
  return (
    <div className="pantalla">
      <Encabezado />
      <div className="caja">
        <h1 className="titulo">{titulo}</h1>
        {ayuda && <p className="ayuda">{ayuda}</p>}
        {error !== '' && <Aviso texto={error} />}
        {campo}
        <Teclado onDigito={onDigito} onBorrar={onBorrar} onLimpiar={onLimpiar} />
        {pie}
      </div>
      <div className="pie-caja">
        <span>Empresa: <b>{empresa}</b>{codigo ? <> · Empleado: <b>{codigo}</b></> : null}</span>
        <div style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
          <button type="button" className="enlace" onClick={onCambiarEmpresa}>
            Cambiar empresa
          </button>
          {onCambiarCodigo && (
            <button type="button" className="enlace" onClick={onCambiarCodigo}>
              Cambiar empleado
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

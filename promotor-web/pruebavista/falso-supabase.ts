// Un servidor de mentiras, lo mas chico posible: solo lo que las
// pantallas le piden. Devuelve SIEMPRE la ruta como el servidor la
// veria, o sea con la visita sin empezar. Esa es justo la gracia de
// la prueba: comprobar que lo que el promotor hizo sin señal se pinta
// encima aunque el servidor siga diciendo que no paso nada.

export const faltanLlaves = false

// El servidor de mentiras aprende: cuando la cola sincroniza, le
// aplica los apuntes a su ruta, igual que el de verdad. Sin eso la
// prueba estaria fingiendo un servidor que olvida, que no existe.
export function elServidorSeEntera(apuntes: Record<string, Record<string, unknown>>) {
  for (const p of RUTA) {
    const a = apuntes[p.id]
    if (a) (p as { visita: unknown }).visita = [{ ...(Array.isArray(p.visita) ? p.visita[0] : {}), ...a }]
  }
}

const RUTA = [{
  id: 'i1', hora_estimada: '13:45', cliente_id: 'c1',
  pdv: {
    codigo: 'PDV-001', nombre: 'Punto de prueba', direccion: 'Ecatepec',
    ciudad: 'Edomex', lat: 19.3, lng: -99.13, radio_checkin: 150,
  },
  tarea: { nombre: 'tarea de actividad', formulario_id: 'f1' },
  visita: null,
}]

type Resp = { data: unknown; error: null }

function consulta(tabla: string) {
  const fin = (): Promise<Resp> => Promise.resolve(
    tabla === 'itinerario' ? { data: RUTA, error: null } : { data: null, error: null })
  const enlazable: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order', 'gte', 'lte', 'in', 'is', 'limit']) {
    enlazable[m] = () => enlazable
  }
  enlazable.maybeSingle = fin
  enlazable.single = fin
  enlazable.then = (ok: (r: Resp) => void, mal?: (e: unknown) => void) =>
    fin().then(ok, mal)
  return enlazable
}

export const supabase = {
  from: (tabla: string) => consulta(tabla),
  auth: {
    getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => ({ error: null }),
  },
  rpc: async () => ({ data: null, error: null }),
  storage: { from: () => ({ upload: async () => ({ error: null }) }) },
}

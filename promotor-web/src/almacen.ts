// =====================================================================
// Almacen local
//
// Hace de AsyncStorage para que los modulos compartidos con la
// aplicacion nativa funcionen sin tocarlos. Misma firma, mismas
// promesas, mismo comportamiento: devolver null cuando no hay nada.
//
// Por debajo es IndexedDB y no localStorage, por dos razones que
// importan en campo:
//
//   · localStorage tiene un tope de unos 5 MB. La cola de un promotor
//     que trabajo una mañana sin señal lo rebasa.
//   · localStorage es sincrono y bloquea la pantalla mientras escribe.
//     Guardar una respuesta no deberia congelar la interfaz.
//
// Si IndexedDB no esta disponible —modo privado de algunos
// navegadores— se cae a memoria y la aplicacion sigue andando: se
// pierde lo pendiente al cerrar, pero no se le traba al promotor a
// media visita.
// =====================================================================

const BASE = 'tm'
const TIENDA = 'claves'

let memoria: Map<string, string> | null = null

function abrir(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    if (typeof indexedDB === 'undefined') { resolve(null); return }
    let pedido: IDBOpenDBRequest
    try { pedido = indexedDB.open(BASE, 1) } catch { resolve(null); return }

    pedido.onupgradeneeded = () => {
      const db = pedido.result
      if (!db.objectStoreNames.contains(TIENDA)) db.createObjectStore(TIENDA)
    }
    pedido.onsuccess = () => resolve(pedido.result)
    pedido.onerror = () => resolve(null)
    // Si el navegador deja la peticion colgada —pasa con el
    // almacenamiento bloqueado— no se espera para siempre.
    setTimeout(() => resolve(null), 3000)
  })
}

let db: Promise<IDBDatabase | null> | null = null
const base = () => (db ??= abrir())

function enMemoria(): Map<string, string> {
  return (memoria ??= new Map())
}

async function conTienda<T>(
  modo: IDBTransactionMode,
  fn: (t: IDBObjectStore) => IDBRequest,
): Promise<T | null> {
  const d = await base()
  if (!d) return null
  return new Promise(resolve => {
    try {
      const tx = d.transaction(TIENDA, modo)
      const pedido = fn(tx.objectStore(TIENDA))
      pedido.onsuccess = () => resolve(pedido.result as T)
      pedido.onerror = () => resolve(null)
    } catch { resolve(null) }
  })
}

const AsyncStorage = {
  async getItem(clave: string): Promise<string | null> {
    const d = await base()
    if (!d) return enMemoria().get(clave) ?? null
    const v = await conTienda<string>('readonly', t => t.get(clave))
    return v ?? null
  },

  async setItem(clave: string, valor: string): Promise<void> {
    const d = await base()
    if (!d) { enMemoria().set(clave, valor); return }
    await conTienda('readwrite', t => t.put(valor, clave))
  },

  async removeItem(clave: string): Promise<void> {
    const d = await base()
    if (!d) { enMemoria().delete(clave); return }
    await conTienda('readwrite', t => t.delete(clave))
  },

  /** Devuelve [clave, valor] por cada una, como el original. */
  async multiGet(claves: readonly string[]): Promise<[string, string | null][]> {
    const pares: [string, string | null][] = []
    for (const c of claves) pares.push([c, await AsyncStorage.getItem(c)])
    return pares
  },

  async multiRemove(claves: readonly string[]): Promise<void> {
    for (const c of claves) await AsyncStorage.removeItem(c)
  },
}

export default AsyncStorage

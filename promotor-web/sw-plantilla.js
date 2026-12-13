// =====================================================================
// El service worker
//
// ESTE ARCHIVO ES UNA PLANTILLA. No se publica tal cual: al compilar,
// el complemento de vite.config.ts rellena los tres huecos marcados
// mas abajo —la lista real de archivos, que llevan hash en el nombre;
// una firma de esa lista; y la ruta del indice— y el resultado sale
// como sw.js junto al resto.
//
// POR QUE EXISTE
//
// Adentro de una tienda no hay señal. Sin service worker, abrir la
// aplicacion en ese momento da una pagina en blanco con el dinosaurio
// del navegador: no es que falle una consulta, es que no arranca. Con
// el, la aplicacion abre siempre y lo que no se pueda bajar ya lo
// resuelve sinSenal.ts, que para eso guarda todo en el telefono.
//
// LO DE SUPABASE NUNCA SE GUARDA AQUI
//
// Esta es la regla que no se toca. Guardar respuestas del servidor
// seria enseñarle al promotor un itinerario viejo creyendo que es el
// de hoy, o peor, dejar su sesion en un cache que el navegador puede
// servirle a quien abra el telefono despues. El cache de este archivo
// es SOLO el cascaron: html, javascript, estilos e iconos. Los datos
// viven en IndexedDB, que es de la aplicacion y nadie mas lo sirve.
//
// POR QUE NO SE ACTUALIZA SOLO
//
// Un service worker puede tomar el control de inmediato y recargar la
// pagina. No aqui: recargarle la pantalla a alguien que esta a media
// auditoria, parado frente a un anaquel, es lo ultimo que uno quiere.
// La version nueva se queda esperando y la pantalla avisa; el
// promotor decide cuando. Lo captura no se pierde de todos modos
// —se guarda tecla por tecla— pero perder el lugar en una lista de
// veinticinco preguntas si cuesta.
// =====================================================================

const VERSION = '__VERSION__'
const CACHE = 'tm-concha-' + VERSION
const CONCHA = __CONCHA__
const INDICE = '__INDICE__'

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE)
    // Uno por uno y no con addAll: addAll falla entero si UN archivo
    // no baja, y quedarse sin cascaron por un icono es peor que
    // quedarse sin ese icono.
    await Promise.all(CONCHA.map(async ruta => {
      try { await c.add(new Request(ruta, { cache: 'reload' })) } catch { /* ese no */ }
    }))
  })())
  // A proposito sin skipWaiting: ver arriba.
})

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const viejos = (await caches.keys())
      .filter(k => k.startsWith('tm-concha-') && k !== CACHE)
    await Promise.all(viejos.map(k => caches.delete(k)))
    await self.clients.claim()
  })())
})

// La pantalla pide activar la version nueva cuando el promotor acepta.
self.addEventListener('message', e => {
  if (e.data === 'activar-ya') self.skipWaiting()
})

self.addEventListener('fetch', e => {
  const req = e.request

  // Solo lecturas. Un POST que se repita desde un cache seria un
  // apunte duplicado.
  if (req.method !== 'GET') return

  const url = new URL(req.url)

  // Todo lo de afuera pasa derecho: Supabase, el storage de
  // evidencia, lo que sea. Ni se toca ni se guarda.
  if (url.origin !== self.location.origin) return

  // Navegar —abrir la aplicacion— va por red primero, para que una
  // version nueva se note sin esperar. Si no hay red, el indice del
  // cache, que es lo que hace que abra adentro de la tienda.
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const r = await fetch(req)
        const c = await caches.open(CACHE)
        c.put(INDICE, r.clone())
        return r
      } catch {
        const c = await caches.open(CACHE)
        return (await c.match(INDICE)) ?? Response.error()
      }
    })())
    return
  }

  // Lo demas: cache primero. Los archivos llevan hash en el nombre,
  // asi que uno que ya esta guardado no puede haber cambiado; si
  // cambiara, cambiaria su nombre y seria otra peticion.
  e.respondWith((async () => {
    const c = await caches.open(CACHE)
    const guardado = await c.match(req)
    if (guardado) return guardado
    try {
      const r = await fetch(req)
      // Solo lo que de verdad llego. Guardar un 404 lo volveria
      // permanente hasta la siguiente version.
      if (r.ok && r.status === 200) c.put(req, r.clone())
      return r
    } catch {
      return Response.error()
    }
  })())
})

// Prueba de la logica de trabajar sin señal. Corre con: npm run prueba
// No necesita instalar nada: Node 22 ejecuta TypeScript por si mismo.

import { apuntar, pendientes, sincronizar, guardarRuta, rutaGuardada,
         apuntarRespuestas, respuestasGuardadas, olvidarRespuestas,
         rechazados, apuntarVentas, ventasGuardadas,
         olvidarVentas } from '../src/sinSenal.ts'
import { estado, reiniciar } from './dobles/supabase.mjs'

let ok = 0, mal = 0
function afirmar(que: string, cierto: boolean) {
  if (cierto) { ok++; console.log('  OK   ' + que) }
  else { mal++; console.log('  FALLA ' + que) }
}

;(async () => {
  console.log('--- se funden los cambios de una misma visita ---')
  await apuntar('it-1', { estado: 'en_curso', check_in: 'T1', distancia_pdv: 34 })
  await apuntar('it-1', { estado: 'completada', check_out: 'T2' })
  let p = await pendientes()
  afirmar('queda un solo registro para esa visita', Object.keys(p).length === 1)
  afirmar('conserva la llegada', p['it-1'].check_in === 'T1')
  afirmar('y la distancia medida', p['it-1'].distancia_pdv === 34)
  afirmar('con el estado final', p['it-1'].estado === 'completada')
  afirmar('y el itinerario dentro', p['it-1'].itinerario_id === 'it-1')

  console.log('--- sin red no se pierde nada ---')
  await apuntar('it-2', { estado: 'en_curso', check_in: 'T3' })
  estado.falla = { message: 'Network request failed' }
  let quedan = await sincronizar()
  afirmar('las dos siguen pendientes', quedan === 2)
  afirmar('no se mando nada', estado.enviados.length === 0)

  console.log('--- al volver la red salen solas ---')
  estado.falla = null
  quedan = await sincronizar()
  afirmar('no queda ninguna', quedan === 0)
  afirmar('se mandaron las dos', estado.enviados.length === 2)
  afirmar('con sello de sincronizacion', !!estado.enviados[0].sincronizada_en)
  p = await pendientes()
  afirmar('la lista quedo vacia', Object.keys(p).length === 0)

  console.log('--- lo que el servidor rechaza se aparta, NO se tira ---')
  // Esta prueba antes afirmaba que un error permanente "se suelta".
  // Se soltaba de verdad: borraba el apunte y las respuestas. Un
  // desajuste de esquema se convirtio en perder la llegada y el
  // formulario de un promotor sin que nada avisara. Lo que importa
  // son las DOS cosas: que la cola no se atore, y que lo capturado
  // siga existiendo.
  await apuntar('it-3', { estado: 'en_curso', check_in: 'T9' })
  await apuntarRespuestas('it-3', { 'q-1': { tipo: 'texto', valor: 'Okey' } })
  estado.falla = { message: 'null value in column "ubicacion_simulada" violates not-null constraint' }
  quedan = await sincronizar()

  let apartadas = await rechazados()
  afirmar('la cola de pendientes no se atora',
          Object.keys(await pendientes()).length === 0)
  afirmar('pero la visita NO se perdio', !!apartadas['it-3'])
  afirmar('con lo que el promotor capturo', apartadas['it-3'].campos.check_in === 'T9')
  afirmar('y lo que respondio', !!apartadas['it-3'].respuestas?.['q-1'])
  afirmar('guardando lo que dijo el servidor',
          apartadas['it-3'].error.includes('ubicacion_simulada'))
  afirmar('y se cuenta como algo que falta por entregar', quedan === 1)

  console.log('--- y si el defecto se corrige, entra sola ---')
  estado.falla = null
  quedan = await sincronizar()
  apartadas = await rechazados()
  afirmar('ya no queda nada apartado', Object.keys(apartadas).length === 0)
  afirmar('ni pendiente', quedan === 0)
  afirmar('y la visita si llego',
          estado.enviados.some((v: { check_in?: string }) => v.check_in === 'T9'))

  console.log('--- las respuestas del formulario ---')
  estado.falla = null
  estado.respuestas.length = 0
  await apuntarRespuestas('it-9', { p1: { tipo: 'booleano', valor: true } })
  await apuntarRespuestas('it-9', { p2: { tipo: 'numero', valor: 28.5 } })
  let rs = await respuestasGuardadas('it-9')
  afirmar('se funden, no se pisan', Object.keys(rs).length === 2)

  // Sin visita en el servidor no hay donde colgarlas: esperan.
  quedan = await sincronizar()
  afirmar('sin visita, las respuestas esperan', quedan === 1)
  afirmar('y no se mando ninguna', estado.respuestas.length === 0)

  // Con la llegada apuntada, la visita sale primero y las respuestas
  // se cuelgan de su id.
  await apuntar('it-9', { estado: 'en_curso', check_in: 'T9' })
  quedan = await sincronizar()
  afirmar('ya con llegada, todo sale', quedan === 0)
  afirmar('se mandaron las dos respuestas', estado.respuestas.length === 2)
  afirmar('colgadas de la visita correcta',
          estado.respuestas.every(r => r.visita_id === 'v-it-9'))
  afirmar('el booleano en su columna',
          estado.respuestas.find(r => r.pregunta_id === 'p1')?.valor_bool === true)
  afirmar('el numero en la suya',
          estado.respuestas.find(r => r.pregunta_id === 'p2')?.valor_numero === 28.5)

  // Lo que fallo en el telefono de verdad: al sincronizar se vacia la
  // lista de pendientes, y el formulario leia de ahi. El promotor
  // contestaba veinticinco preguntas, se guardaban bien, volvia a
  // entrar y la pantalla estaba en blanco: lo entregado se veia como
  // nunca capturado y la visita no se podia cerrar.
  console.log('--- lo entregado sigue siendo lo contestado ---')
  rs = await respuestasGuardadas('it-9')
  afirmar('despues de mandarlas, el formulario las SIGUE viendo',
          Object.keys(rs).length === 2)
  afirmar('con su valor intacto', rs.p2?.valor === 28.5)
  afirmar('y ya no hay nada pendiente de mandar', (await sincronizar()) === 0)

  await olvidarRespuestas('it-9')
  afirmar('al cerrar la visita si se sueltan',
          Object.keys(await respuestasGuardadas('it-9')).length === 0)

  console.log('--- la visita se cierra DESPUES de entregar lo de adentro ---')
  // El caso real: el promotor trabaja sin señal, llena el formulario,
  // cierra y se va. Si la visita llegara al servidor ya cerrada, el
  // trigger bloquear_visita_cerrada() rechazaria las respuestas que
  // vienen atras y de la visita entera solo quedaria el encabezado.
  // Lo comprobado contra la base: "La visita ya fue cerrada; no
  // admite cambios". Por eso el cierre va al final.
  reiniciar()
  await apuntar('it-20', { estado: 'en_curso', check_in: 'T20' })
  await apuntarRespuestas('it-20', { 'q-9': { tipo: 'texto', valor: 'anaquel lleno' } })
  await apuntar('it-20', { estado: 'completada', check_out: 'T21' })
  quedan = await sincronizar()

  afirmar('no queda nada pendiente', quedan === 0)
  afirmar('el orden fue visita, respuesta y luego cierre',
          estado.orden.join('>') === 'visita>respuesta>cierre')
  afirmar('la visita NO llego cerrada',
          estado.enviados.length === 1 && estado.enviados[0].check_out === undefined)
  afirmar('pero si llego la llegada', estado.enviados[0].check_in === 'T20')
  afirmar('la respuesta se entrego', estado.respuestas.length === 1)
  afirmar('y el cierre llego al final', estado.cierres.length === 1 &&
          estado.cierres[0].check_out === 'T21')
  afirmar('con el estado final', estado.cierres[0].estado === 'completada')

  console.log('--- si la respuesta no entra, la visita NO se da por cerrada ---')
  // Si se cerrara igual, el reintento de manana chocaria contra una
  // visita cerrada y la captura se quedaria afuera para siempre.
  reiniciar()
  await apuntar('it-21', { estado: 'en_curso', check_in: 'T22' })
  await apuntarRespuestas('it-21', { 'q-9': { tipo: 'texto', valor: 'hay faltantes' } })
  await apuntar('it-21', { estado: 'completada', check_out: 'T23' })
  estado.falla = { message: 'Network request failed' }
  await sincronizar()
  afirmar('no se mando ningun cierre', estado.cierres.length === 0)

  estado.falla = null
  quedan = await sincronizar()
  afirmar('al volver la red se entrega y se cierra', quedan === 0)
  afirmar('el cierre si llego, completo', estado.cierres.length === 1 &&
          estado.cierres[0].check_out === 'T23')
  afirmar('y la respuesta tambien', estado.respuestas.length === 1)

  console.log('--- los tickets de venta ---')
  reiniciar()
  const ticket = (local: string, renglones: {sku_id: string, cantidad: number}[]) => ({
    id_local: local, folio: 'F-' + local, capturada_en: 'T30', renglones,
  })
  await apuntar('it-30', { estado: 'en_curso', check_in: 'T30' })
  await apuntarVentas('it-30', [
    ticket('tk-1', [{ sku_id: 'sku-A', cantidad: 2 }, { sku_id: 'sku-B', cantidad: 1 }]),
    ticket('tk-2', [{ sku_id: 'sku-A', cantidad: 5 }]),
  ])
  await apuntar('it-30', { estado: 'completada', check_out: 'T31' })
  quedan = await sincronizar()

  afirmar('no queda nada pendiente', quedan === 0)
  afirmar('los dos tickets salieron en UN viaje', estado.ventas.length === 2)
  afirmar('y sus tres renglones en otro', estado.renglones.length === 3)
  afirmar('el ticket viaja con su id_local, para no duplicarse',
          estado.ventas[0].id_local === 'tk-1')
  afirmar('los renglones cuelgan del ticket que les toca',
          estado.renglones.filter(r => r.venta_id === 'vta-tk-1').length === 2)
  afirmar('con la cantidad capturada',
          estado.renglones.find(r => r.venta_id === 'vta-tk-2')?.cantidad === 5)
  afirmar('el orden fue visita, ventas, renglones y hasta el final el cierre',
          estado.orden.join('>') === 'visita>venta>renglones>cierre')
  afirmar('la visita NO llego cerrada', estado.enviados[0].check_out === undefined)

  console.log('--- y lo capturado se sigue viendo despues de mandarlo ---')
  afirmar('los dos tickets siguen en el telefono',
          (await ventasGuardadas('it-30')).length === 2)
  await olvidarVentas('it-30')
  afirmar('al cerrar la visita si se sueltan',
          (await ventasGuardadas('it-30')).length === 0)

  console.log('--- una venta rechazada se aparta, NO se tira ---')
  reiniciar()
  await apuntar('it-31', { estado: 'en_curso', check_in: 'T32' })
  await apuntarVentas('it-31', [ticket('tk-9', [{ sku_id: 'sku-A', cantidad: 3 }])])
  estado.falla = { message: 'violates foreign key constraint "venta_renglon_sku_id_fkey"' }
  await sincronizar()

  const apartadasV = await rechazados()
  afirmar('queda apartada, no perdida', Object.keys(apartadasV).length === 1)
  afirmar('con los tickets adentro', apartadasV['it-31'].ventas?.length === 1)
  afirmar('y el renglon que capturo el promotor',
          apartadasV['it-31'].ventas?.[0].renglones[0].cantidad === 3)
  afirmar('lo capturado sigue a la vista en el telefono',
          (await ventasGuardadas('it-31')).length === 1)

  console.log('--- y si el defecto se corrige, entran solas ---')
  estado.falla = null
  quedan = await sincronizar()
  afirmar('ya no queda nada apartado', quedan === 0)
  afirmar('el ticket si llego', estado.ventas.length === 1)
  afirmar('con su renglon', estado.renglones.length === 1)

  console.log('--- la ruta guardada es solo la de hoy ---')
  estado.falla = null
  await guardarRuta('2026-11-20', [{ id: 'it-1' }])
  afirmar('se lee la de hoy', (await rutaGuardada('2026-11-20'))?.paradas.length === 1)
  afirmar('la de ayer no se usa', (await rutaGuardada('2026-11-19')) === null)

  console.log(`\n${ok} pasaron, ${mal} fallaron`)
  if (mal) process.exitCode = 1
})()

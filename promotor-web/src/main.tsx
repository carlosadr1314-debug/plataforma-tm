import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import AsyncStorage from './almacen'
import { enHoras, efectivas, fechaLocal } from './compartido/horario'
import { zonaDeCheckin, sigueFuera } from './compartido/radio'
import { porQueFallo } from './compartido/porque'
import { apuntarRespuestas, respuestasGuardadas } from './compartido/sinSenal'
import { cuantasFotosFaltan } from './compartido/fotos'

// Prueba de humo en el navegador de verdad. Comprueba lo que de otro
// modo solo seria una suposicion: que el almacen guarda, que los
// modulos compartidos corren tal cual, y que lo guardado sobrevive a
// recargar la pagina.

type R = { que: string; bien: boolean; detalle?: string }

async function correr(): Promise<R[]> {
  const r: R[] = []
  const di = (que: string, bien: boolean, detalle?: string) => r.push({ que, bien, detalle })

  // --- el almacen ---
  await AsyncStorage.setItem('humo.a', 'uno')
  di('guarda y devuelve', (await AsyncStorage.getItem('humo.a')) === 'uno')
  di('lo que no existe devuelve null', (await AsyncStorage.getItem('humo.noexiste')) === null)
  await AsyncStorage.setItem('humo.b', 'dos')
  const pares = await AsyncStorage.multiGet(['humo.a', 'humo.b', 'humo.z'])
  di('multiGet devuelve pares, con null en lo que falta',
     JSON.stringify(pares) === JSON.stringify([['humo.a','uno'],['humo.b','dos'],['humo.z',null]]))
  await AsyncStorage.removeItem('humo.b')
  di('borra', (await AsyncStorage.getItem('humo.b')) === null)

  // --- sobrevive a recargar? ---
  const antes = await AsyncStorage.getItem('humo.persiste')
  if (antes === null) {
    await AsyncStorage.setItem('humo.persiste', 'sembrado')
    di('persistencia: sembrado, recarga para comprobar', true, 'primera carga')
  } else {
    di('LO GUARDADO SOBREVIVIO A RECARGAR LA PAGINA', antes === 'sembrado')
  }

  // --- logica compartida, tal cual de la app nativa ---
  di('horario: ocho horas efectivas',
     enHoras(efectivas({ fecha:'2026-12-12', entrada:'09:00', salida:'18:00', minutos_comida:60 })) === '8 h')
  di('fecha local coincide con el calendario del equipo',
     fechaLocal(new Date(2026,11,12,19,30)) === '2026-12-12')
  di('radio: 35 m con 10 de margen cae dentro de 50', zonaDeCheckin(35,10,50) === 'dentro')
  di('radio: no se considera salido sin rebasar el colchon',
     sigueFuera(80,0,50,false) === false)
  di('error de red se dice como falta de señal',
     porQueFallo({ message:'Network request failed' },'guardar').includes('señal'))

  // --- la cola de respuestas, con el almacen del navegador ---
  await apuntarRespuestas('it-humo', { p1: { tipo: 'texto', valor: 'x' } })
  const g = await respuestasGuardadas('it-humo')
  di('la cola sin señal guarda respuestas', !!g && (g as Record<string, unknown>).p1 !== undefined)
  di('la cola de fotos responde', typeof (await cuantasFotosFaltan()) === 'number')

  return r
}

function Humo() {
  const [res, setRes] = useState<R[] | null>(null)
  useEffect(() => { correr().then(setRes).catch(e => setRes([{ que:'reventó: '+e, bien:false }])) }, [])
  if (!res) return <p>corriendo…</p>
  const mal = res.filter(x => !x.bien).length
  return (
    <div style={{ font: '15px ui-monospace, monospace', padding: 16, lineHeight: 1.7 }}>
      <h1 id="veredicto">{mal === 0 ? `TODO BIEN (${res.length})` : `FALLARON ${mal}`}</h1>
      {res.map((x, i) => (
        <div key={i}>{x.bien ? '  OK   ' : ' FALLA '} {x.que}{x.detalle ? ` — ${x.detalle}` : ''}</div>
      ))}
    </div>
  )
}

createRoot(document.getElementById('raiz')!).render(<Humo />)

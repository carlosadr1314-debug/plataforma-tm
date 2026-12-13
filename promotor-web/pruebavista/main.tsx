import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { aplicarTema } from '../src/tema'
import Visita, { type Parada } from '../src/Visita'
import Formulario from '../src/Formulario'
import '../src/estilos.css'

aplicarTema()

const parada = (estado: string | null): Parada => ({
  id: 'i1',
  hora_estimada: '15:00',
  cliente_id: 'c1',
  pdv: {
    codigo: 'PDV-0412', nombre: 'Soriana Hiper Miramontes',
    direccion: 'Canal de Miramontes 2400', ciudad: 'Coyoacán',
    lat: 19.3, lng: -99.13, radio_checkin: 120,
  },
  tarea: { nombre: 'Auditoría de anaquel y precios', formulario_id: 'f1' },
  visita: estado ? [{
    estado, check_in: '2026-12-13T15:04:00Z', check_out: '2026-12-13T16:10:00Z',
    distancia_pdv: 34, motivo_no_visita: 'La tienda estaba cerrada por inventario',
  }] : null,
})

function App() {
  const [cual, setCual] = useState('formulario')
  return (
    <>
      <div style={{ display: 'flex', gap: 6, padding: 6, flexWrap: 'wrap' }}>
        {['programada', 'en_curso', 'completada', 'no_realizada', 'formulario'].map(k => (
          <button key={k} id={'ver-' + k} onClick={() => setCual(k)}
                  style={{ fontSize: 11, padding: '4px 6px' }}>{k}</button>
        ))}
      </div>
      {cual === 'formulario'
        ? <Formulario itinerarioId="i1" formularioId="f1" clienteId="c1"
                      onCerrar={() => setCual('en_curso')} />
        : <Visita parada={parada(cual === 'programada' ? null : cual)}
                  onCerrar={() => {}} onCambio={() => {}} />}
    </>
  )
}

createRoot(document.getElementById('raiz')!).render(<App />)

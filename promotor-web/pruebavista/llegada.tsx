import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { aplicarTema } from '../src/tema'
import Visita, { type Parada } from '../src/Visita'
import { apuntados } from './falso-sinSenal'
import '../src/estilos.css'

aplicarTema()

// Esta prueba usa el fotos.ts DE VERDAD: comprime en canvas y guarda
// en IndexedDB igual que en el telefono. Lo unico de mentiras es el
// servidor.
const parada: Parada = {
  id: 'i1', hora_estimada: '15:00', cliente_id: 'c1',
  pdv: {
    codigo: 'PDV-001', nombre: 'Punto de prueba', direccion: null, ciudad: null,
    lat: 19.3, lng: -99.13, radio_checkin: 150,
  },
  tarea: { nombre: 'tarea de actividad', formulario_id: 'f1' },
  visita: null,
}

function App() {
  const [veces, setVeces] = useState(0)
  return (
    <>
      <Visita parada={parada} onCerrar={() => {}}
              onCambio={() => {
                setVeces(v => v + 1)
                const e = document.getElementById('bitacora')!
                e.textContent = 'apuntados: ' + JSON.stringify(apuntados)
              }} />
      <span id="cambios" hidden>{veces}</span>
    </>
  )
}
createRoot(document.getElementById('raiz')!).render(<App />)

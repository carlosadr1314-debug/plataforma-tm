import { createRoot } from 'react-dom/client'
import { aplicarTema } from '../src/tema'
import Itinerario from '../src/Itinerario'
import '../src/estilos.css'

// Itinerario y Visita son los de verdad. fotos.ts tambien. Lo unico
// de mentiras son el servidor y la cola de sinSenal, que aqui guarda
// en memoria en vez de IndexedDB.
aplicarTema()
createRoot(document.getElementById('raiz')!).render(<Itinerario />)

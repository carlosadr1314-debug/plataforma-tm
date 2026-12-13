import { createRoot } from 'react-dom/client'
import { aplicarTema } from './tema'
import { registrarServiceWorker } from './actualizacion'
import App from './App'
import './estilos.css'

// Los colores se escriben como variables de CSS antes de pintar, para
// que no haya un parpadeo con los valores sin aplicar.
aplicarTema()

// El service worker se registra desde aqui y no desde una pantalla:
// la de acceso tambien tiene que abrir sin señal, y esa se pinta
// antes de que exista cualquier otra.
registrarServiceWorker()

createRoot(document.getElementById('raiz')!).render(<App />)

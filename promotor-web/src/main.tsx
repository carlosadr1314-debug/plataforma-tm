import { createRoot } from 'react-dom/client'
import { aplicarTema } from './tema'
import App from './App'
import './estilos.css'

// Los colores se escriben como variables de CSS antes de pintar, para
// que no haya un parpadeo con los valores sin aplicar.
aplicarTema()

createRoot(document.getElementById('raiz')!).render(<App />)

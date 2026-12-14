import { aplicarTema } from '../src/tema'
import '../src/estilos.css'

// Comprueba que en TODOS los botones de cámara lo que queda bajo el
// dedo es el campo de archivo, no la etiqueta. Si fuera la etiqueta,
// dependeríamos de que el navegador reenvíe el toque, que es justo
// donde Safari se pone quisquilloso.
aplicarTema()
const variantes = [
  ['llegada', 'btn grande etiqueta-camara'],
  ['formulario', 'btn camara etiqueta-camara'],
  ['regreso de comida', 'btn etiqueta-camara'],
]
const raiz = document.getElementById('raiz')!
raiz.className = 'pantalla'
raiz.innerHTML = variantes.map(([n, c]) => `
  <label class="${c}" data-n="${n}">TOMAR FOTO
    <input type="file" accept="image/*" capture="environment"
           class="oculto-visualmente">
  </label>`).join('')

const linea: string[] = []
for (const lab of raiz.querySelectorAll<HTMLLabelElement>('label')) {
  const r = lab.getBoundingClientRect()
  const centro = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
  const esquina = document.elementFromPoint(r.left + 6, r.top + 6)
  const inp = lab.querySelector('input')!
  const ri = inp.getBoundingClientRect()
  const cubre = ri.width >= r.width - 4 && ri.height >= r.height - 4
  const bien = centro?.tagName === 'INPUT' && esquina?.tagName === 'INPUT' && cubre
    && r.height >= 44
  linea.push(`${bien ? 'OK ' : 'NO '} ${String(lab.dataset.n).padEnd(20)}`
    + `boton ${Math.round(r.width)}x${Math.round(r.height)}  `
    + `campo ${Math.round(ri.width)}x${Math.round(ri.height)}  `
    + `bajo el dedo: ${centro?.tagName.toLowerCase()}`)
}
linea.push('')
linea.push(linea.some(l => l.startsWith('NO')) ? 'ALGO FALLA' : 'LOS TRES ESTÁN BIEN')
document.getElementById('salida')!.textContent = linea.join('\n')

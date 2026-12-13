import { reducir } from '../src/compartido/fotos'

const linea: string[] = []
const di = (s: string) => { linea.push(s); const e = document.getElementById('salida'); if (e) e.textContent = linea.join('\n') }

function imagenFalsa(w: number, h: number): Promise<Blob> {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const x = c.getContext('2d')!
  // Ruido, para que el JPEG no se comprima a cero y el tamaño sea realista.
  for (let i = 0; i < 400; i++) {
    x.fillStyle = `hsl(${(i * 37) % 360} 70% ${30 + (i % 40)}%)`
    x.fillRect((i * 97) % w, (i * 53) % h, w / 18, h / 18)
  }
  return new Promise(r => c.toBlob(b => r(b!), 'image/png'))
}

function medir(dataUrl: string): Promise<{ w: number; h: number }> {
  return new Promise(ok => {
    const i = new Image()
    i.onload = () => ok({ w: i.naturalWidth, h: i.naturalHeight })
    i.src = dataUrl
  })
}

const casos: [string, number, number, number, number][] = [
  // nombre, ancho, alto, ancho esperado, alto esperado
  ['acostada 3000x1500', 3000, 1500, 1280, 640],
  ['de pie 1500x3000',   1500, 3000, 640, 1280],
  ['cuadrada 2000',      2000, 2000, 1280, 1280],
  ['ya chica 800x600',   800,  600,  800,  600],
]

let fallos = 0
for (const [nombre, w, h, ew, eh] of casos) {
  const blob = await imagenFalsa(w, h)
  const url = await reducir(blob)
  const m = await medir(url)
  const esJpeg = url.startsWith('data:image/jpeg')
  const bytes = Math.floor(url.slice(url.indexOf(',') + 1).length * 3 / 4)
  const bien = m.w === ew && m.h === eh && esJpeg && bytes < 5 * 1024 * 1024
  if (!bien) fallos++
  di(`${bien ? 'OK ' : 'NO '} ${nombre.padEnd(20)} -> ${m.w}x${m.h} jpeg=${esJpeg} ${Math.round(bytes / 1024)} KB`)
}
di(fallos === 0 ? 'TODO BIEN' : `${fallos} FALLARON`)

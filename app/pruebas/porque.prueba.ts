// Prueba de que el mensaje de error distinga la falta de senal de
// todo lo demas. Corre con: npm run prueba

import { porQueFallo, esFalloDeRed } from '../src/porque.ts'

let ok = 0, mal = 0
function afirmar(que: string, cierto: boolean) {
  if (cierto) { ok++; console.log('  OK   ' + que) }
  else { mal++; console.log('  FALLA ' + que) }
}

console.log('--- lo que si es falta de senal ---')
afirmar('el error tipico de React Native',
        esFalloDeRed({ message: 'Network request failed' }))
afirmar('el de fetch',
        esFalloDeRed({ message: 'TypeError: Failed to fetch' }))
afirmar('un tiempo agotado',
        esFalloDeRed({ message: 'Request timed out' }))
afirmar('no importan las mayusculas',
        esFalloDeRed({ message: 'NETWORK ERROR' }))

console.log('--- lo que no lo es ---')
afirmar('un permiso de la base no es falta de senal',
        !esFalloDeRed({ message: 'new row violates row-level security policy',
                        code: '42501' }))
afirmar('una columna nula tampoco',
        !esFalloDeRed({ message: 'null value in column "organizacion_id"',
                        code: '23502' }))
afirmar('sin error no hay fallo de red', !esFalloDeRed(null))

console.log('--- el mensaje que ve el promotor ---')
const red = porQueFallo({ message: 'Network request failed' }, 'hacer el check-in')
afirmar('sin senal se le dice que revise la senal', red.includes('señal'))
afirmar('y se nombra lo que fallo', red.includes('hacer el check-in'))
afirmar('sin senal NO se le ensena el texto tecnico',
        !red.toLowerCase().includes('network'))

const rls = porQueFallo({ message: 'new row violates row-level security policy',
                          code: '42501' }, 'hacer el check-in')
afirmar('un error del servidor se muestra tal cual',
        rls.includes('row-level security'))
afirmar('con su codigo, que es lo que busca soporte', rls.includes('42501'))
afirmar('y NO se le echa la culpa a la senal', !rls.includes('señal'))

const mudo = porQueFallo({}, 'cerrar la jornada')
afirmar('un error sin texto pide que lo reporte', mudo.includes('repórtalo'))
afirmar('y tampoco culpa a la senal', !mudo.includes('señal'))

console.log(`\n${ok} pasaron, ${mal} fallaron`)
if (mal > 0) process.exitCode = 1

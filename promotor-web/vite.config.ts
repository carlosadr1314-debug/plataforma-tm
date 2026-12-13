import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, posix } from 'node:path'

// =====================================================================
// La logica no se copia: se comparte
//
// src/compartido no es una carpeta de verdad. Es un enlace por archivo
// a app/src: horario, radio, reglasFormulario, sinSenal, cola,
// vigilanciaRadio, porque y tema son LOS MISMOS archivos que corren en
// la aplicacion nativa, no una copia. Una copia se habria
// desincronizado a la primera correccion, y entonces el promotor con
// Android y el promotor con iPhone estarian siguiendo reglas distintas
// sin que nadie se diera cuenta.
//
// Al lado de esos enlaces viven supabase.ts y fotos.ts, escritos para
// el navegador. Como estan en la misma carpeta, cuando un modulo
// compartido pide './supabase' encuentra el del navegador por simple
// cercania — sin alias, y viendo lo mismo el empaquetador y tsc.
//
// Lo que si necesita alias son los paquetes, que no son caminos
// relativos: AsyncStorage, el poquito de React Native que usa
// jornada.ts (AppState) y expo-location. Los tres tienen su adaptador
// en src/adaptadores, con la misma firma, y asi jornada.ts —465
// lineas con check-in, comida, cierre y salida anticipada— corre aqui
// sin una sola linea distinta.
// =====================================================================

const aqui = (p: string) => fileURLToPath(new URL(p, import.meta.url))

// =====================================================================
// El service worker, con la lista real de archivos
//
// sw-plantilla.js esta escrito a mano y ahi se explica que hace. Lo
// unico que no puede saber por si solo es COMO se llaman los archivos
// compilados, porque vite les pone un hash en el nombre en cada
// compilada. Este complemento se los escribe adentro.
//
// Se hace asi y no con una libreria de service workers porque son
// cuarenta lineas de lista y un reemplazo de texto, contra una
// dependencia que genera un archivo que nadie en el equipo podria
// leer el dia que algo se cachee mal. Lo que se publica se puede
// abrir y entender.
// =====================================================================
function serviceWorker(): Plugin {
  let base = '/'
  let carpetaPublica = ''
  return {
    name: 'tm-service-worker',
    apply: 'build',
    configResolved(c) {
      base = c.base
      carpetaPublica = c.publicDir
    },
    generateBundle(_opciones, paquete) {
      const conBase = (f: string) => posix.join(base, f)

      // Lo que acaba de compilar vite.
      const compilados = Object.keys(paquete).map(conBase)

      // Y lo que se copia de public/ tal cual, que vite no pone en el
      // paquete. Se lee la carpeta en vez de escribir la lista a mano:
      // una lista a mano se queda sin el icono que alguien agregue.
      const publicos: string[] = []
      const recorrer = (dir: string, prefijo: string) => {
        for (const n of readdirSync(dir)) {
          const completo = join(dir, n)
          if (statSync(completo).isDirectory()) recorrer(completo, prefijo + n + '/')
          else publicos.push(conBase(prefijo + n))
        }
      }
      try { recorrer(carpetaPublica, '') } catch { /* sin carpeta public */ }

      const indice = conBase('index.html')
      const concha = [...new Set([indice, ...compilados, ...publicos])].sort()

      // La version sale de la propia lista: si cambio un solo archivo,
      // cambia el nombre del cache y el viejo se tira.
      const version = createHash('sha256')
        .update(concha.join('|')).digest('hex').slice(0, 12)

      const plantilla = readFileSync(aqui('./sw-plantilla.js'), 'utf8')
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        // replaceAll y no replace: replace cambia solo la primera
        // aparicion, y la primera estaba en el comentario de arriba.
        // La lista entera se metio adentro del comentario y el service
        // worker salio sin lista, callado. Se vio al revisar el
        // compilado, no al compilar.
        source: plantilla
          .replaceAll('__CONCHA__', JSON.stringify(concha, null, 2))
          .replaceAll('__VERSION__', version)
          .replaceAll('__INDICE__', indice),
      })
    },
  }
}

export default defineConfig({
  // Al publicarse cuelga de /plataforma-tm/promotor/, no de la raiz.
  // En desarrollo queda en '/' y no estorba.
  base: process.env.VITE_BASE ?? '/',
  plugins: [react(), serviceWorker()],
  resolve: {
    alias: {
      '@react-native-async-storage/async-storage': aqui('./src/almacen.ts'),
      'react-native': aqui('./src/adaptadores/react-native.ts'),
      'expo-location': aqui('./src/adaptadores/expo-location.ts'),
    },
    // Sin esto el empaquetador seguiria cada enlace hasta app/src, se
    // saldria de este proyecto y se toparia con el tsconfig de Expo.
    preserveSymlinks: true,
  },
})

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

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

export default defineConfig({
  // Al publicarse cuelga de /plataforma-tm/promotor/, no de la raiz.
  // En desarrollo queda en '/' y no estorba.
  base: process.env.VITE_BASE ?? '/',
  plugins: [react()],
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

// =====================================================================
// Banco de vistas
//
//   npm run ver     y abre lo que diga la consola
//
// Levanta la pantalla de la visita y la del formulario SIN servidor y
// SIN sesion: sinSenal y fotos se cambian por dobles con datos de
// mentiras —un formulario con los once tipos de pregunta y tres SKU—
// mientras las pantallas son las de verdad, las mismas que corren en
// produccion.
//
// Para que sirve: revisar como queda el formulario completo sin tener
// que asignarse una visita, darse de alta un cliente y manejar hasta
// una tienda. Tambien deja probar las tres zonas del radio moviendo
// la ubicacion desde las herramientas del navegador.
//
// foto.html prueba aparte la compresion de imagenes: hace imagenes de
// varios tamanos y revisa que salgan a 1280 px de lado largo, en JPEG
// y por debajo del tope de peso.
// =====================================================================

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
const aqui = (p: string) => fileURLToPath(new URL(p, import.meta.url))
export default defineConfig({
  root: __dirname,
  base: './',
  plugins: [react()],
  resolve: {
    alias: [
      // Los dobles: la pantalla es de verdad, lo que hay detras no.
      { find: /^\.\/compartido\/sinSenal$/, replacement: aqui('./falso-sinSenal.ts') },
      { find: /^\.\/compartido\/supabase$/, replacement: aqui('./falso-supabase.ts') },

      { find: 'expo-location', replacement: aqui('../src/adaptadores/expo-location.ts') },
      { find: '@react-native-async-storage/async-storage', replacement: aqui('../src/almacen.ts') },
      { find: 'react-native', replacement: aqui('../src/adaptadores/react-native.ts') },
    ],
    preserveSymlinks: true,
  },
  build: {
    outDir: aqui('./dist'), emptyOutDir: true,
    rollupOptions: { input: [aqui('./index.html'), aqui('./foto.html'), aqui('./llegada.html'), aqui('./ruta.html'), aqui('./vigilante.html'), aqui('./botones.html')] },
  },
})

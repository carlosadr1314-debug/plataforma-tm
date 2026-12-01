import 'react-native-url-polyfill/auto'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { createClient } from '@supabase/supabase-js'

const url = process.env.EXPO_PUBLIC_SUPABASE_URL as string
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string

// Estas dos variables se congelan al compilar. Si no estaban cargadas en
// EAS, el APK se instala igual y antes reventaba al abrir: el promotor
// veia la aplicacion cerrarse sola y no habia forma de que lo reportara.
// Ahora arranca y dice que le falta configuracion, que es un reporte util.
export const faltanLlaves = !url || !key

export const supabase = createClient(
  url || 'https://sin-configurar.supabase.co',
  key || 'sin-configurar',
  {
    auth: {
      // La sesion vive en el telefono: el promotor no vuelve a escribir
      // su contrasena cada manana.
      storage: AsyncStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  },
)

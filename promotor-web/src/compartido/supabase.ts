import AsyncStorage from '@react-native-async-storage/async-storage'
import { createClient } from '@supabase/supabase-js'

// =====================================================================
// El cliente de Supabase, version navegador
//
// Vive aqui, al lado de los modulos compartidos, y no en src/: asi
// cuando horario.ts o cola.ts piden './supabase' encuentran ESTE y no
// el de la aplicacion nativa, sin trucos de configuracion. Lo mismo
// ve el empaquetador y el chequeo de tipos, que es justo lo que se
// quiere: nada que funcione al compilar pero que tsc no revise.
// =====================================================================

const url = import.meta.env.VITE_SUPABASE_URL as string
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string

export const faltanLlaves = !url || !key

export const supabase = createClient(
  url || 'https://sin-configurar.supabase.co',
  key || 'sin-configurar',
  {
    auth: {
      // La sesion va al mismo almacen que todo lo demas. Importa que
      // sea IndexedDB y no localStorage: un promotor que vuelve a
      // abrir la aplicacion en el pasillo de una tienda, sin señal,
      // tiene que seguir dentro.
      storage: AsyncStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  },
)

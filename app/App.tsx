import { useEffect, useState } from 'react'
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { useFonts } from 'expo-font'
import { Archivo_600SemiBold, Archivo_700Bold } from '@expo-google-fonts/archivo'
import { Inter_400Regular, Inter_500Medium, Inter_700Bold } from '@expo-google-fonts/inter'
import type { Session } from '@supabase/supabase-js'
import { supabase, faltanLlaves } from './src/supabase'
import Login from './src/Login'
import Itinerario from './src/Itinerario'
import { c } from './src/tema'

export default function App() {
  const [sesion, setSesion] = useState<Session | null>(null)
  const [revisando, setRevisando] = useState(true)

  const [fuentesListas, errorFuentes] = useFonts({
    Archivo_600SemiBold, Archivo_700Bold,
    Inter_400Regular, Inter_500Medium, Inter_700Bold,
  })

  useEffect(() => {
    if (faltanLlaves) { setRevisando(false); return }
    supabase.auth.getSession().then(({ data }) => {
      setSesion(data.session)
      setRevisando(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSesion(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  // Compilada sin las variables de Supabase. No es algo que el promotor
  // pueda resolver, asi que se le dice a quien si puede.
  if (faltanLlaves) {
    return (
      <SafeAreaProvider>
        <StatusBar style="light" />
        <View style={s.centro}>
          <Text style={s.titulo}>Falta configurar la aplicación</Text>
          <Text style={s.texto}>
            Esta versión se compiló sin la conexión al servidor. No es una
            falla de tu teléfono. Repórtalo a soporte y pide la versión
            corregida.
          </Text>
        </View>
      </SafeAreaProvider>
    )
  }

  // Si la tipografia no carga, la aplicacion sigue siendo usable con la
  // del sistema: no se bloquea al promotor por un asunto estetico.
  const listo = (fuentesListas || errorFuentes != null) && !revisando

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {listo
        ? (sesion ? <Itinerario /> : <Login />)
        : (
          <View style={s.centro}>
            <ActivityIndicator color={c.azul} size="large" />
            <Text style={s.texto}>Abriendo…</Text>
          </View>
        )}
    </SafeAreaProvider>
  )
}

const s = StyleSheet.create({
  centro: { flex: 1, alignItems: 'center', justifyContent: 'center',
    backgroundColor: c.arena, gap: 14 },
  texto: { color: c.tinta2, fontSize: 14, textAlign: 'center',
    paddingHorizontal: 32, lineHeight: 21 },
  titulo: { color: c.tinta, fontSize: 18, fontWeight: '700',
    textAlign: 'center', paddingHorizontal: 32 },
})

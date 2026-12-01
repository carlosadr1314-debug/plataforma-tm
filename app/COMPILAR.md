# Compilar la aplicación del promotor

Expo Go sirve para probar la lógica, pero no para trabajar de verdad.
Tres cosas no funcionan ahí y no se pueden arreglar con código:

- **Los avisos.** Se programan, pero Expo Go no los entrega de forma
  confiable en iOS con la aplicación cerrada. Un promotor no va a
  recibir su recordatorio de las 7 de la mañana.
- **La ubicación en segundo plano.** Hoy el rastreo solo corre con la
  aplicación abierta. Con el teléfono en la bolsa deja de reportar.
- **La velocidad.** Buena parte de la lentitud entre pantallas es el
  *bundle* de desarrollo bajando por la red, no la aplicación.

## Qué hay que hacer, una sola vez

```bash
cd ~/Documents/plataforma-tm/app

# 1. La herramienta
npm install -g eas-cli

# 2. Entrar con tu cuenta de Expo (la crea gratis en expo.dev)
eas login

# 3. Enlazar este proyecto. Esto agrega el projectId al app.json.
#    No lo escribas a mano: lo genera Expo y tiene que ser el suyo.
eas init

# 4. Encender las actualizaciones por aire. Agrega updates.url al
#    app.json, que es lo unico que falta para que funcionen.
eas update:configure
```

Sin el paso 4 la aplicacion compila igual, pero cada corrección vuelve
a costar un APK nuevo. Vale treinta segundos hacerlo ahora.

## Las variables de Supabase: el paso que se olvida

`app/.env` está en `.gitignore`, y con razón. Pero eso significa que
**no se sube a los servidores de Expo**: ahí se compila a partir de lo
que está en git. Sin esas dos variables la compilación termina bien y
el APK abre en una pantalla muerta, porque no sabe a qué Supabase
hablarle.

Se guardan una vez en EAS, que las inyecta al compilar. Esto las lee
de tu propio `.env`, así no hay que copiar y pegar nada:

```bash
cd ~/Documents/plataforma-tm/app
set -a; source .env; set +a

for AMBIENTE in development preview production; do
  eas env:set --name EXPO_PUBLIC_SUPABASE_URL \
    --value "$EXPO_PUBLIC_SUPABASE_URL" \
    --environment $AMBIENTE --visibility plaintext
  eas env:set --name EXPO_PUBLIC_SUPABASE_ANON_KEY \
    --value "$EXPO_PUBLIC_SUPABASE_ANON_KEY" \
    --environment $AMBIENTE --visibility plaintext
done
```

`plaintext` es lo correcto aquí: la llave anónima viaja dentro de cada
APK de todos modos, no es un secreto. Lo que la protege es RLS, no el
esconderla. Lo que **no** debe subirse nunca así es la llave de
servicio (`service_role`), que la aplicación no usa.

Cada perfil de `eas.json` ya dice de qué ambiente toma sus variables:
`desarrollo` → development, `prueba` → preview, `produccion` →
production.

## Las tres variantes

`eas.json` ya trae tres perfiles, cada uno para un momento distinto:

| Perfil | Para qué | Cómo se instala |
|---|---|---|
| `desarrollo` | Reemplaza a Expo Go. Trae el código nativo de verdad pero sigue recargando al guardar. | APK, se instala directo |
| `prueba` | Para que un promotor la use un día completo en campo. | APK, se instala directo |
| `produccion` | Para subir a Google Play. | AAB, se sube a la tienda |

```bash
# Para repartir: se instala y funciona sola, sin la laptop encendida.
eas build --profile prueba --platform android
```

Tarda entre 10 y 25 minutos y corre en los servidores de Expo; puedes
cerrar la terminal. Al final te da un enlace para descargar el APK en
el teléfono.

El perfil `prueba` trae el código empaquetado adentro: se instala y
funciona, sin servidor. Es el que se le pasa a un promotor.

El perfil `desarrollo` es distinto: reemplaza a Expo Go para seguir
programando con módulos nativos, y necesita el servidor prendido.

```bash
eas build --profile desarrollo --platform android   # una vez
npx expo start --dev-client                         # cada sesión
```

## El identificador del paquete

`mx.plataformatm.promotor`, ya puesto en `app.json`. A nombre del
producto y no de una empresa: sobrevive a un cambio de nombre
comercial o a que la plataforma cambie de dueño.

Es permanente **a partir de que se publique en Google Play**: desde
ahí no se puede cambiar sin publicar otra aplicación distinta.
Mientras solo se repartan APKs, cambiarlo no cuesta nada más que
reinstalar.

## Corregir sin volver a compilar

La aplicación trae `expo-updates`. Eso permite mandar una corrección al
teléfono del promotor sin pasarle otro APK: la próxima vez que abra la
aplicación, ya trae el arreglo.

```bash
eas update --branch prueba --message "arreglo del contador de comida"
```

Tarda alrededor de un minuto. No hay que reinstalar nada.

### Qué se puede mandar así y qué no

| Cambio | ¿Basta con `eas update`? |
|---|---|
| Pantallas, textos, validaciones, cálculos | Sí |
| Consultas a Supabase, reglas de negocio | Sí |
| Un icono o una imagen | Sí |
| Agregar un módulo nativo (ubicación en segundo plano, por ejemplo) | No, APK nuevo |
| Cambiar permisos o `app.json` | No, APK nuevo |
| Subir la versión del SDK de Expo | No, APK nuevo |

La regla corta: si tocaste `app.json` o `package.json`, es APK nuevo.
Si solo tocaste código dentro de `src/`, es `eas update`.

No hay que acordarse de distinguirlo, porque la configuración ya lo
resuelve sola. `app.json` usa `runtimeVersion` con política
`fingerprint`: Expo calcula una huella del proyecto nativo, y si
cambió, la actualización simplemente **no le llega** a los APK viejos
en vez de llegarles y tumbarlos. Si mandas un `eas update` y notas que
no aparece en los teléfonos, casi siempre es eso: hacía falta APK.

### La actualización nunca entra a media jornada

Está configurada para bajarse por detrás y aplicarse **en el siguiente
arranque**, nunca mientras el promotor está trabajando. Abrir la
aplicación jamás se queda esperando a la red: si no hay señal, abre con
lo que ya tenía.

### La regla que sí hay que respetar

La aplicación guarda trabajo pendiente en el teléfono: respuestas sin
mandar, fotos en cola, la jornada abierta. Un promotor puede recibir
una actualización **con datos a medio enviar guardados**.

Por eso, en una actualización por aire:

- Agregar campos a lo que se guarda: **bien**.
- Renombrar o quitar campos, o cambiar las llaves `tm.*` de
  AsyncStorage: **no**, sin antes leer lo viejo y convertirlo.

Si no se respeta, el promotor pierde lo que llevaba sin sincronizar y
no hay forma de recuperarlo. Es el único riesgo real de esta función, y
es evitable.

## La ubicación en segundo plano va en la SEGUNDA

Pide el permiso `ACCESS_BACKGROUND_LOCATION`, que dispara una revisión
manual de Google Play. Pero eso **solo aplica al subir a la tienda**:
repartiendo APKs no hay revisión ni trámite.

Se deja para la segunda compilación por otra razón: si la primera
compilación nativa trae ademas una función nueva y algo no funciona,
no hay forma de saber si fallo la compilación o la función. Primero
una compilación conocida y funcionando; después la función, con un
solo cambio que culpar.

## iOS

Compilar para iPhone necesita cuenta de Apple Developer, que cuesta
99 USD al año. Para Android no hace falta nada de eso: Google Play
cobra 25 USD una sola vez, y para repartir APKs de prueba, nada.

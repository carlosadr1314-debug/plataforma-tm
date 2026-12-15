-- =====================================================================
-- 025 — Una visita cerrada ya no se traga lo que llega tarde
--
-- QUE PASABA
-- El trigger bloquear_visita_cerrada() de 002 corre sobre respuesta y
-- sobre evidencia, para insert, update y delete. La idea era buena:
-- una visita terminada no se edita despues.
--
-- Pero el sincronizador manda las cosas en este orden:
--
--   1. la visita   (con su check_out, porque el promotor ya cerro)
--   2. las respuestas
--   3. las fotos   (despues y fuera del candado: la ruta en el bucket
--                   lleva el id de la visita, que hasta el paso 1 existe)
--
-- Asi que la visita llega YA CERRADA y todo lo que viene atras se
-- estrella contra el trigger. Comprobado contra la base:
--
--   visita cerrada, ahora sube lo que capturo adentro...
--   RESULTADO: la respuesta SE RECHAZO -> La visita ya fue cerrada
--   RESULTADO: la foto      SE RECHAZO -> La visita ya fue cerrada
--
-- Con señal no se nota: cada guardado sincroniza al momento y las
-- respuestas entran mientras la visita sigue abierta. SIN SEÑAL se
-- pierde la visita entera. El promotor llena veinticinco preguntas,
-- toma sus fotos, cierra, se va, y cuando vuelve la red solo entra el
-- encabezado. Justo el caso para el que se construyo la aplicacion.
--
-- QUE CAMBIA
-- Se separa entrega tardia de edicion tardia, que no son lo mismo:
--
--   INSERT  ... pasa siempre. Es la PRIMERA entrega de algo que se
--               capturo adentro de la visita. Que el telefono haya
--               tardado dos horas en encontrar red no lo convierte en
--               una alteracion.
--   UPDATE  ... se sigue bloqueando con la visita cerrada. Eso si es
--   DELETE      volver sobre lo ya entregado, que es lo que el trigger
--               existe para impedir.
--
-- Con la visita abierta no cambia nada: las tres operaciones pasan,
-- porque durante la visita el promotor corrige lo que quiera.
--
-- EL OTRO LADO
-- El cliente tambien se arregla, aparte de esto: el sincronizador
-- manda la visita SIN check_out, luego las respuestas, y hasta el
-- final la cierra. Asi el camino normal ni roza este trigger. Esta
-- migracion es la red abajo, para las fotos —que suben en una corrida
-- posterior, cuando la visita ya quedo cerrada de antes— y para
-- cualquier reintento que llegue despues.
--
-- POR QUE NO UNA VENTANA DE GRACIA
-- Se penso en dejar pasar todo durante 72 horas despues del cierre.
-- Se descarto: el numero seria inventado, y una edicion a las 71
-- horas sigue siendo una edicion. La distincion insert/update dice lo
-- que de verdad se quiere decir, sin elegir un plazo al azar.
-- =====================================================================

create or replace function bloquear_visita_cerrada()
returns trigger language plpgsql as $$
declare
  cerrada timestamptz;
begin
  -- Lo que llega por primera vez entra aunque la visita ya este
  -- cerrada. Ver el encabezado: entrega tardia no es edicion tardia.
  if tg_op = 'INSERT' then
    return new;
  end if;

  select v.check_out into cerrada
  from visita v
  where v.id = coalesce(new.visita_id, old.visita_id);

  if cerrada is not null then
    raise exception 'La visita ya fue cerrada; no admite cambios';
  end if;

  return coalesce(new, old);
end;
$$;

comment on function bloquear_visita_cerrada() is
  'Impide editar o borrar lo de una visita cerrada. El insert pasa: '
  'es la primera entrega, y sin señal llega despues del cierre.';

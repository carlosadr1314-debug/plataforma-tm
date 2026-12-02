-- =====================================================================
-- 021 — La jornada olvidada ya no deja al promotor fuera
--
-- QUE PASABA
-- check_in_seguridad buscaba la jornada del dia por (usuario, fecha).
-- Una jornada abierta de un dia ANTERIOR no la encontraba, asi que
-- intentaba insertar la de hoy y chocaba contra jornada_abierta_unica
-- (006), que es parcial sobre las abiertas y no mira la fecha:
--
--   duplicate key value violates unique constraint "jornada_abierta_unica"
--
-- El promotor veia "no se pudo hacer el check-in" y se quedaba
-- bloqueado. No hoy: para siempre. Cada manana el mismo error, hasta
-- que alguien entrara a la base a cerrarle la jornada vieja a mano.
--
-- Y caer ahi es facil: basta con que se le acabe la pila, que pierda
-- el telefono, o que termine su ruta antes de su hora de salida,
-- porque la aplicacion no lo deja cerrar la jornada antes de esa
-- hora. Es decir: lo normal.
--
-- POR QUE NO SE HABIA VISTO
-- Hacia falta que pasara la medianoche con una jornada abierta. En
-- una sesion de pruebas de una tarde eso no ocurre nunca.
--
-- COMO SE ARREGLA
-- Antes de abrir el dia se cierra lo que haya quedado abierto de
-- dias pasados, con la misma regla que ya usaba
-- cerrar_jornadas_olvidadas(): la hora del ultimo punto reportado, o
-- la de inicio si nunca reporto. Esa funcion existe desde 006 pero
-- no la llama nadie — no hay tarea programada — asi que la red de
-- seguridad estaba tendida y desconectada.
--
-- Se hace aqui, y no en una tarea nocturna, porque asi se repara
-- justo cuando estorba y sin depender de infraestructura que hoy no
-- existe. La tarea programada sigue siendo buena idea; esto no la
-- sustituye, pero deja de ser indispensable.
-- =====================================================================

create or replace function check_in_seguridad(
  p_lat double precision default null,
  p_lng double precision default null,
  p_precision double precision default null
)
returns jornada
language plpgsql security invoker
set search_path = public
as $$
declare
  j   jornada;
  hoy date := (now() at time zone 'America/Mexico_City')::date;
begin
  -- Lo de dias pasados se cierra primero, siempre. Va antes del
  -- select de hoy a proposito: si quedo una jornada vieja abierta Y
  -- ya existe la de hoy, igual hay que limpiarla, porque mientras
  -- siga abierta el indice parcial sigue ocupado.
  update jornada j2
     set fin = coalesce(
                 (select max(u.capturada_en) from ubicacion u
                   where u.jornada_id = j2.id),
                 j2.inicio),
         motivo_fin = 'fin_de_dia',
         puntos = (select count(*) from ubicacion u where u.jornada_id = j2.id)
   where j2.usuario_id = auth.uid()
     and j2.fin is null
     and j2.fecha < hoy;

  -- Una comida que quedo corriendo en esa jornada se cierra con
  -- ella. Si no, el reporte de excedentes le cobraria al promotor
  -- todas las horas desde entonces.
  update comida c
     set fin = coalesce(c.inicio + make_interval(mins => c.minutos_asignados),
                        c.inicio)
   where c.usuario_id = auth.uid()
     and c.fin is null
     and c.fecha < hoy;

  select * into j from jornada
   where usuario_id = auth.uid() and fecha = hoy;

  if found then
    -- Ya cerro su dia: se devuelve tal cual. Reabrirla seria borrar la
    -- hora a la que termino.
    if j.fin is not null then
      return j;
    end if;

    -- Abierta pero sin check-in: se completa en vez de abrir otra.
    -- Pasa cuando el telefono reintenta sin señal.
    if j.check_in_seguridad is null then
      update jornada
         set check_in_seguridad = now(),
             seguridad_lat = p_lat, seguridad_lng = p_lng,
             seguridad_precision = p_precision
       where id = j.id
      returning * into j;
    end if;
    return j;
  end if;

  insert into jornada (organizacion_id, usuario_id, fecha,
                       check_in_seguridad, seguridad_lat, seguridad_lng,
                       seguridad_precision)
  values (organizacion_actual(), auth.uid(), hoy,
          now(), p_lat, p_lng, p_precision)
  returning * into j;

  return j;
end;
$$;

comment on function check_in_seguridad(double precision, double precision, double precision) is
  'Abre el dia del promotor dejando constancia de donde estaba. Una por '
  'dia: si ya existe la devuelve como este, cerrada incluida, y nunca '
  'la reabre. Antes de abrir cierra lo que haya quedado abierto de dias '
  'anteriores, que de otro modo lo dejaria bloqueado para siempre.';

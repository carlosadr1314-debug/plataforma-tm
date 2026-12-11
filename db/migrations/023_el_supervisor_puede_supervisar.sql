-- =====================================================================
-- 023 — Que el supervisor pueda supervisar
--
-- QUE PASABA
-- El perfil Supervisor trae ['ver_reportes','gestionar_itinerarios'],
-- no 'admin'. Pero las politicas de 016 y 017 pedian 'admin' para
-- leer la comida, la evidencia que cuelga de la jornada y los
-- horarios. Resultado, comprobado contra la base:
--
--   jornadas .............. 1
--   solicitudes ........... 1   <- las puede resolver
--   comidas (reporte) ..... 0   <- deberia ver 1
--   fotos de la jornada ... 0   <- la foto que debe juzgar
--   horarios .............. 0   <- ni los ve
--
-- O sea: en 022 se le pidio al supervisor que autorizara salidas
-- anticipadas mirando el motivo y la foto, y la foto no la podia ver.
-- La pantalla de Jornadas le salia a medias sin decirle por que.
--
-- LOS HORARIOS
-- Tambien se le abren, y no solo para leer. Desde 022 el horario dejo
-- de ser decorativo: decide si el promotor puede cerrar su jornada.
-- Uno mal puesto, o sin poner, ya no es un detalle administrativo
-- sino una persona que no puede terminar su dia. Y quien sabe el
-- horario de cada quien es el que arma las rutas, no un administrador
-- al que hay que ir a buscar.
--
-- Si alguna empresa prefiere que el horario lo toque solo Recursos
-- Humanos —toca nomina, y es una objecion razonable— se le quita
-- 'gestionar_itinerarios' a ese perfil o se le arma uno propio. Lo
-- que no tiene defensa es el estado de hoy, donde el supervisor
-- tampoco puede VERLOS.
--
-- NO SE TOCA
-- El promotor sigue viendo solo lo suyo, y sigue sin poder escribir
-- su propio horario. Esto solo mueve el piso de 'admin' a
-- 'gestionar_itinerarios' en lo que es trabajo de supervision.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. La comida
-- ---------------------------------------------------------------------

drop policy if exists comida_lectura_oficina on comida;
create policy comida_lectura_oficina on comida
  for select using (
    jornada_id in (select id from jornada
                    where organizacion_id = organizacion_actual()
                      and (puede('admin') or puede('gestionar_itinerarios')))
  );

-- ---------------------------------------------------------------------
-- 2. La evidencia que cuelga de la jornada
--
--    Es la foto del check-in, la del regreso de comer y la que
--    acompaña una solicitud de salida. Las tres son material de
--    supervision: sin ellas la pantalla de Jornadas queda coja.
-- ---------------------------------------------------------------------

drop policy if exists evidencia_jornada_lectura on evidencia;
create policy evidencia_jornada_lectura on evidencia
  for select using (
    jornada_id in (select id from jornada
                    where usuario_id = auth.uid()
                       or (organizacion_id = organizacion_actual()
                           and (puede('admin') or puede('gestionar_itinerarios'))))
  );

-- ---------------------------------------------------------------------
-- 3. Los horarios
-- ---------------------------------------------------------------------

drop policy if exists horario_lectura on horario_promotor;
create policy horario_lectura on horario_promotor
  for select using (
    usuario_id = auth.uid()
    or (organizacion_id = organizacion_actual()
        and (puede('admin') or puede('gestionar_itinerarios')))
  );

-- Escribirlo sigue siendo cosa de la oficina: un promotor que pudiera
-- moverse su propio horario volveria inutil el registro de
-- cumplimiento. Lo que cambia es que "oficina" ya no quiere decir
-- solo el administrador.
drop policy if exists horario_escritura on horario_promotor;
create policy horario_escritura on horario_promotor
  for all using (
    organizacion_id = organizacion_actual()
    and (puede('admin') or puede('gestionar_itinerarios'))
  ) with check (
    organizacion_id = organizacion_actual()
    and (puede('admin') or puede('gestionar_itinerarios'))
  );

comment on table horario_promotor is
  'Horario semanal que le toca cumplir a cada promotor. Un renglon por '
  'dia trabajado; los dias libres no tienen renglon. Lo administra '
  'quien gestiona itinerarios: desde la migracion 022 este horario '
  'decide si el promotor puede cerrar su jornada.';

-- =====================================================================
-- Prueba: una jornada olvidada no debe bloquear al promotor
--
-- Corre esto en el SQL Editor despues de la migracion 021.
--
-- QUE VIGILA
-- Si al promotor se le queda una jornada abierta de un dia anterior
-- —se le acabo la pila, perdio el telefono, o termino antes de su
-- hora de salida y la aplicacion no lo dejo cerrar— el check-in del
-- dia siguiente chocaba contra el indice jornada_abierta_unica y lo
-- dejaba bloqueado. No un dia: todos, hasta que alguien entrara a la
-- base a cerrarsela a mano.
--
-- Es seguro correrlo sobre la base en operacion: todo lo que crea lo
-- borra al final, y no toca ningun dato existente.
-- =====================================================================

create or replace function pg_temp.afirmar(descripcion text, condicion boolean)
returns void language plpgsql as $$
begin
  if condicion then
    raise notice '  OK    %', descripcion;
  else
    raise exception 'FALLA LA PRUEBA: %', descripcion;
  end if;
end $$;

do $$
declare
  v_org    uuid;
  v_ayer   uuid;
  v_hoy    jornada;
  hoy      date := (now() at time zone 'America/Mexico_City')::date;
  v_prom   uuid := 'dddd9999-0000-0000-0000-0000000000b4';
  v_raiz   uuid := 'dddd9999-0000-0000-0000-0000000000b1';
  v_super  uuid := 'dddd9999-0000-0000-0000-00000000000a';
  v_abiertas integer;
  v_comida   comida;
begin
  -- ----------------------------------------------------------------
  -- Montaje
  -- ----------------------------------------------------------------
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password,
                          email_confirmed_at, created_at, updated_at)
  select '00000000-0000-0000-0000-000000000000'::uuid, id, 'authenticated',
         'authenticated', correo, 'x', now(), now(), now()
  from (values (v_super,'prueba.olvido.super@local'),
               (v_raiz, 'prueba.olvido.raiz@local'),
               (v_prom, 'prueba.olvido.prom@local')) t(id, correo);

  insert into plataforma_admin (cuenta_id, nota)
    values (v_super, 'cuenta de prueba');

  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_super), true);
  v_org := crear_organizacion('Prueba Olvido','pruebaolvido', v_raiz,'Raiz Olvido');

  insert into usuario (id, organizacion_id, perfil_id, nombre, es_promotor, codigo)
  select v_prom, v_org, id, 'Promotor Olvidadizo', true, '9901'
    from perfil where organizacion_id = v_org and nombre = 'Promotor';

  -- AYER: abrio jornada, empezo su comida, y nunca cerro ninguna.
  insert into jornada (organizacion_id, usuario_id, fecha, inicio,
                       check_in_seguridad)
  values (v_org, v_prom, hoy - 1, now() - interval '26 hours',
          now() - interval '26 hours')
  returning id into v_ayer;

  insert into comida (jornada_id, inicio, minutos_asignados)
  values (v_ayer, now() - interval '24 hours', 60);

  -- ----------------------------------------------------------------
  -- HOY: el promotor llega y hace su check-in
  -- ----------------------------------------------------------------
  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_prom), true);

  v_hoy := check_in_seguridad(19.4326, -99.1332, 12.0);

  perform pg_temp.afirmar('el check-in de hoy se completa', v_hoy.id is not null);
  perform pg_temp.afirmar('y queda con la fecha de hoy', v_hoy.fecha = hoy);
  perform pg_temp.afirmar('con su hora de check-in', v_hoy.check_in_seguridad is not null);
  perform pg_temp.afirmar('y abierta, lista para trabajar', v_hoy.fin is null);

  -- ----------------------------------------------------------------
  -- La de ayer no se borra ni se reabre: se cierra como corresponde
  -- ----------------------------------------------------------------
  select count(*) into v_abiertas from jornada
   where usuario_id = v_prom and fin is null;
  perform pg_temp.afirmar('le queda una sola jornada abierta, la de hoy',
                          v_abiertas = 1);

  perform pg_temp.afirmar('la de ayer sigue existiendo, no se borro',
    exists (select 1 from jornada where id = v_ayer));
  perform pg_temp.afirmar('la de ayer quedo cerrada',
    (select fin from jornada where id = v_ayer) is not null);
  perform pg_temp.afirmar('con motivo de corte automatico, no "manual"',
    (select motivo_fin from jornada where id = v_ayer) = 'fin_de_dia');
  perform pg_temp.afirmar('su hora de cierre no se inventa posterior a hoy',
    (select fin from jornada where id = v_ayer) <= now());
  perform pg_temp.afirmar('ni anterior a su propio inicio',
    (select fin >= inicio from jornada where id = v_ayer));

  -- ----------------------------------------------------------------
  -- La comida colgada tambien se cierra: si no, el reporte de
  -- excedentes le cobraria todas las horas desde ayer.
  -- ----------------------------------------------------------------
  select * into v_comida from comida where jornada_id = v_ayer;
  perform pg_temp.afirmar('la comida de ayer quedo cerrada',
                          v_comida.fin is not null);
  perform pg_temp.afirmar('y no se le cobran horas de excedente',
    extract(epoch from (v_comida.fin - v_comida.inicio))/60
      <= v_comida.minutos_asignados + 1);

  -- ----------------------------------------------------------------
  -- Repetir el check-in no abre otra ni rompe nada
  -- ----------------------------------------------------------------
  v_hoy := check_in_seguridad(19.4326, -99.1332, 12.0);
  select count(*) into v_abiertas from jornada
   where usuario_id = v_prom and fecha = hoy;
  perform pg_temp.afirmar('tocar dos veces no abre una segunda jornada',
                          v_abiertas = 1);

  -- ----------------------------------------------------------------
  -- Y manana, con la de hoy cerrada, todo sigue normal
  -- ----------------------------------------------------------------
  update jornada set fin = now(), motivo_fin = 'manual' where id = v_hoy.id;
  perform pg_temp.afirmar('cerrada la de hoy, no quedan abiertas',
    (select count(*) from jornada where usuario_id = v_prom and fin is null) = 0);

  raise notice '--- limpieza ---';
  -- Se borra la organizacion y lo demas cae con ella. El disparador
  -- que protege al admin raiz solo deja borrarlo si es el mismo que
  -- esta actuando, asi que la limpieza se hace en su nombre.
  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_raiz), true);
  delete from organizacion where id = v_org;
  delete from plataforma_admin where cuenta_id = v_super;
  delete from auth.users where email like 'prueba.olvido.%@local';

  raise notice '';
  raise notice 'TODO BIEN: la jornada olvidada ya no bloquea al promotor.';
end $$;

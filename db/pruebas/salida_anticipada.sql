-- =====================================================================
-- Prueba: la salida anticipada necesita que el supervisor la autorice
--
-- Corre esto en el SQL Editor despues de la migracion 022.
--
-- QUE VIGILA
-- Que el candado viva en la base y no solo en la aplicacion. Antes de
-- su hora de salida el promotor no cierra su jornada; con una
-- solicitud aprobada si; con una rechazada no. Y que un promotor no
-- pueda aprobarse a si mismo.
--
-- Es seguro correrlo sobre la base en operacion: todo lo que crea lo
-- borra al final, y no toca ningun dato existente.
-- =====================================================================

create or replace function pg_temp.afirmar(descripcion text, condicion boolean)
returns void language plpgsql as $$
begin
  if condicion then raise notice '  OK    %', descripcion;
  else raise exception 'FALLA LA PRUEBA: %', descripcion;
  end if;
end $$;

do $$
declare
  v_org    uuid;
  v_sol    solicitud_salida;
  v_j      jornada;
  hoy      date := (now() at time zone 'America/Mexico_City')::date;
  v_prom   uuid := 'cccc7777-0000-0000-0000-0000000000b4';
  v_otro   uuid := 'cccc7777-0000-0000-0000-0000000000b5';
  v_super  uuid := 'cccc7777-0000-0000-0000-0000000000b3';
  v_raiz   uuid := 'cccc7777-0000-0000-0000-0000000000b1';
  v_admin  uuid := 'cccc7777-0000-0000-0000-00000000000a';
  v_perf_s uuid;
  v_perf_p uuid;
  tronó    boolean;
  n        integer;
  v_pasada time;
begin
  -- ----------------------------------------------------------------
  -- Montaje: una empresa, un supervisor, dos promotores
  -- ----------------------------------------------------------------
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password,
                          email_confirmed_at, created_at, updated_at)
  select '00000000-0000-0000-0000-000000000000'::uuid, id, 'authenticated',
         'authenticated', correo, 'x', now(), now(), now()
  from (values (v_admin,'prueba.salida.admin@local'),
               (v_raiz, 'prueba.salida.raiz@local'),
               (v_super,'prueba.salida.super@local'),
               (v_prom, 'prueba.salida.prom@local'),
               (v_otro, 'prueba.salida.otro@local')) t(id, correo);

  insert into plataforma_admin (cuenta_id, nota) values (v_admin, 'cuenta de prueba');

  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_admin), true);
  v_org := crear_organizacion('Prueba Salida','pruebasalida', v_raiz, 'Raiz Salida');

  select id into v_perf_s from perfil
   where organizacion_id = v_org and nombre = 'Supervisor';
  select id into v_perf_p from perfil
   where organizacion_id = v_org and nombre = 'Promotor';

  insert into usuario (id, organizacion_id, perfil_id, nombre, codigo)
  values (v_super, v_org, v_perf_s, 'Supervisora', '7701');
  insert into usuario (id, organizacion_id, perfil_id, nombre, es_promotor, codigo)
  values (v_prom, v_org, v_perf_p, 'Promotor Uno', true, '7702'),
         (v_otro, v_org, v_perf_p, 'Promotor Dos', true, '7703');

  -- Horario de hoy: sale a las 23:59, asi que a cualquier hora que se
  -- corra la prueba el promotor esta "antes de su salida".
  insert into horario_promotor (organizacion_id, usuario_id, dia_semana,
                                entrada, salida, minutos_comida)
  values (v_org, v_prom, extract(dow from hoy)::smallint, '00:01', '23:59', 60);

  -- ----------------------------------------------------------------
  -- El promotor abre su dia
  -- ----------------------------------------------------------------
  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_prom), true);
  v_j := check_in_seguridad(19.4, -99.1, 10.0);
  perform pg_temp.afirmar('el promotor abre su jornada', v_j.id is not null);

  -- ----------------------------------------------------------------
  -- Sin autorizacion no se cierra: ESTE es el candado
  -- ----------------------------------------------------------------
  tronó := false;
  begin
    perform cerrar_jornada('manual');
  exception when sqlstate 'TM409' then tronó := true;
  end;
  perform pg_temp.afirmar('antes de su hora NO puede cerrar', tronó);
  perform pg_temp.afirmar('y su jornada sigue abierta',
    (select fin from jornada where id = v_j.id) is null);

  -- ----------------------------------------------------------------
  -- Pide permiso
  -- ----------------------------------------------------------------
  tronó := false;
  begin
    perform pedir_salida_anticipada('no');
  exception when check_violation then tronó := true;
  end;
  perform pg_temp.afirmar('un motivo de dos letras no se acepta', tronó);

  v_sol := pedir_salida_anticipada('Se enfermó mi hija y tengo que ir por ella a la escuela');
  perform pg_temp.afirmar('la solicitud se crea', v_sol.id is not null);
  perform pg_temp.afirmar('y nace pendiente', v_sol.estado = 'pendiente');
  perform pg_temp.afirmar('con los datos copiados de la jornada',
    v_sol.usuario_id = v_prom and v_sol.organizacion_id = v_org and v_sol.fecha = hoy);

  -- Tocar dos veces no llena la bandeja del supervisor.
  v_sol := pedir_salida_anticipada('Otro motivo distinto del primero');
  select count(*) into n from solicitud_salida where jornada_id = v_j.id;
  perform pg_temp.afirmar('pedir dos veces no crea dos solicitudes', n = 1);

  -- Pendiente no alcanza: tiene que estar aprobada.
  tronó := false;
  begin
    perform cerrar_jornada('manual');
  exception when sqlstate 'TM409' then tronó := true;
  end;
  perform pg_temp.afirmar('con la solicitud PENDIENTE sigue sin poder cerrar', tronó);

  -- ----------------------------------------------------------------
  -- Un promotor no se autoriza a si mismo, ni a su compañero
  -- ----------------------------------------------------------------
  tronó := false;
  begin
    perform resolver_salida_anticipada(v_sol.id, true, null);
  exception when sqlstate 'TM403' then tronó := true;
  end;
  perform pg_temp.afirmar('el promotor NO puede aprobarse solo', tronó);

  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_otro), true);
  tronó := false;
  begin
    perform resolver_salida_anticipada(v_sol.id, true, null);
  exception when sqlstate 'TM403' then tronó := true;
  end;
  perform pg_temp.afirmar('ni su compañero promotor', tronó);

  -- ----------------------------------------------------------------
  -- El supervisor rechaza primero
  -- ----------------------------------------------------------------
  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_super), true);
  v_sol := resolver_salida_anticipada(v_sol.id, false, 'Hoy no hay quien cubra tu ruta');
  perform pg_temp.afirmar('el supervisor si puede resolver', v_sol.estado = 'rechazada');
  perform pg_temp.afirmar('queda firmada por quien decidio', v_sol.resuelta_por = v_super);
  perform pg_temp.afirmar('con su hora', v_sol.resuelta_en is not null);
  perform pg_temp.afirmar('y con su comentario',
    v_sol.comentario = 'Hoy no hay quien cubra tu ruta');

  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_prom), true);
  tronó := false;
  begin
    perform cerrar_jornada('manual');
  exception when sqlstate 'TM409' then tronó := true;
  end;
  perform pg_temp.afirmar('rechazada, tampoco puede cerrar', tronó);

  -- ----------------------------------------------------------------
  -- Vuelve a pedir y ahora si se la aprueban
  -- ----------------------------------------------------------------
  v_sol := pedir_salida_anticipada('Insisto: nadie mas puede recoger a mi hija');
  perform pg_temp.afirmar('tras un rechazo si puede volver a pedir',
                          v_sol.estado = 'pendiente');
  select count(*) into n from solicitud_salida where jornada_id = v_j.id;
  perform pg_temp.afirmar('y quedan las dos en el historial, no se pisan', n = 2);

  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_super), true);
  v_sol := resolver_salida_anticipada(v_sol.id, true, null);
  perform pg_temp.afirmar('aprobada', v_sol.estado = 'aprobada');

  -- Dos supervisores en la misma pantalla: gana el primero.
  v_sol := resolver_salida_anticipada(v_sol.id, false, 'me arrepenti');
  perform pg_temp.afirmar('resolverla otra vez no pisa la decision',
                          v_sol.estado = 'aprobada');

  -- ----------------------------------------------------------------
  -- Ahora si cierra
  -- ----------------------------------------------------------------
  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_prom), true);
  v_j := cerrar_jornada('manual');
  perform pg_temp.afirmar('con la aprobacion ya cierra', v_j.fin is not null);

  -- ----------------------------------------------------------------
  -- El compañero no se cuelga de la autorizacion ajena
  -- ----------------------------------------------------------------
  insert into horario_promotor (organizacion_id, usuario_id, dia_semana,
                                entrada, salida, minutos_comida)
  values (v_org, v_otro, extract(dow from hoy)::smallint, '00:01', '23:59', 60);
  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_otro), true);
  perform check_in_seguridad(19.4, -99.1, 10.0);
  tronó := false;
  begin
    perform cerrar_jornada('manual');
  exception when sqlstate 'TM409' then tronó := true;
  end;
  perform pg_temp.afirmar('la aprobacion de uno no le sirve al otro', tronó);

  -- ----------------------------------------------------------------
  -- Y el camino normal: pasada su hora cierra sin pedirle nada a nadie
  -- ----------------------------------------------------------------
  if (now() at time zone 'America/Mexico_City')::time >= time '00:02' then
    v_pasada := ((now() at time zone 'America/Mexico_City') - interval '1 minute')::time;
    update horario_promotor set entrada = time '00:00', salida = v_pasada
     where usuario_id = v_otro;
    v_j := cerrar_jornada('manual');
    perform pg_temp.afirmar('pasada su hora de salida cierra sin autorizacion',
                            v_j.fin is not null);
    -- Se reabre para la ultima prueba.
    update jornada set fin = null, motivo_fin = null where id = v_j.id;
  else
    raise notice '  (saltada la de "pasada su hora": son pasadas las 12 de la noche)';
  end if;

  -- ----------------------------------------------------------------
  -- Sin horario configurado no hay hora que cumplir
  -- ----------------------------------------------------------------
  delete from horario_promotor where usuario_id = v_otro;
  v_j := cerrar_jornada('manual');
  perform pg_temp.afirmar('sin horario, cierra sin pedir permiso',
                          v_j.fin is not null);

  raise notice '--- limpieza ---';
  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_raiz), true);
  delete from organizacion where id = v_org;
  delete from plataforma_admin where cuenta_id = v_admin;
  delete from auth.users where email like 'prueba.salida.%@local';

  raise notice '';
  raise notice 'TODO BIEN: sin autorizacion del supervisor no hay salida anticipada.';
end $$;

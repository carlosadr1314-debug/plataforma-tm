-- =====================================================================
-- Prueba: el supervisor puede ver lo que tiene que supervisar
--
-- Corre esto en el SQL Editor despues de la migracion 023.
--
-- QUE VIGILA
-- El perfil Supervisor no trae 'admin'. Antes de la 023 las politicas
-- de comida, evidencia de jornada y horarios pedian justamente eso,
-- asi que la pantalla de Jornadas le salia a medias: veia la
-- solicitud de salida anticipada que tenia que resolver, pero no la
-- foto con la que el promotor la justificaba.
--
-- Tambien vigila lo de siempre: que abrirle la puerta al supervisor
-- no se la abra al promotor ni a otra empresa.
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
  v_org   uuid; v_j jornada; v_ps uuid; v_pp uuid;
  v_org2  uuid; v_ps2 uuid;
  hoy     date := (now() at time zone 'America/Mexico_City')::date;
  v_adm   uuid := 'bbbb5555-0000-0000-0000-00000000000a';
  v_raiz  uuid := 'bbbb5555-0000-0000-0000-0000000000b1';
  v_sup   uuid := 'bbbb5555-0000-0000-0000-0000000000b3';
  v_pro   uuid := 'bbbb5555-0000-0000-0000-0000000000b4';
  v_otro  uuid := 'bbbb5555-0000-0000-0000-0000000000b5';
  v_raiz2 uuid := 'bbbb5555-0000-0000-0000-0000000000c1';
  v_sup2  uuid := 'bbbb5555-0000-0000-0000-0000000000c3';
  n int; tronó boolean;
begin
  -- ----------------------------------------------------------------
  -- Montaje: dos empresas. En la primera, una supervisora y dos
  -- promotores; en la segunda, otra supervisora que no debe ver nada
  -- de la primera.
  -- ----------------------------------------------------------------
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password,
                          email_confirmed_at, created_at, updated_at)
  select '00000000-0000-0000-0000-000000000000'::uuid, id, 'authenticated',
         'authenticated', correo, 'x', now(), now(), now()
  from (values (v_adm,'prueba.sup.adm@local'),
               (v_raiz,'prueba.sup.raiz@local'),
               (v_sup,'prueba.sup.sup@local'),
               (v_pro,'prueba.sup.pro@local'),
               (v_otro,'prueba.sup.otro@local'),
               (v_raiz2,'prueba.sup.raiz2@local'),
               (v_sup2,'prueba.sup.sup2@local')) t(id, correo);
  insert into plataforma_admin (cuenta_id, nota) values (v_adm, 'cuenta de prueba');

  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_adm), true);
  v_org  := crear_organizacion('Prueba Sup A','pruebasupa', v_raiz, 'Raiz A');
  v_org2 := crear_organizacion('Prueba Sup B','pruebasupb', v_raiz2, 'Raiz B');

  select id into v_ps from perfil where organizacion_id=v_org and nombre='Supervisor';
  select id into v_pp from perfil where organizacion_id=v_org and nombre='Promotor';
  select id into v_ps2 from perfil where organizacion_id=v_org2 and nombre='Supervisor';

  insert into usuario (id,organizacion_id,perfil_id,nombre,codigo)
    values (v_sup, v_org, v_ps, 'Supervisora A','8801'),
           (v_sup2, v_org2, v_ps2,'Supervisora B','8901');
  insert into usuario (id,organizacion_id,perfil_id,nombre,es_promotor,codigo)
    values (v_pro, v_org, v_pp, 'Promotor Uno', true,'8802'),
           (v_otro,v_org, v_pp, 'Promotor Dos', true,'8803');

  insert into horario_promotor (organizacion_id,usuario_id,dia_semana,entrada,salida,minutos_comida)
  values (v_org, v_pro, extract(dow from hoy)::smallint, '00:01','23:59',60);

  -- El promotor trabaja: abre jornada, come, deja foto y pide salir.
  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_pro), true);
  v_j := check_in_seguridad(19.4,-99.1,10.0);
  insert into comida (jornada_id, minutos_asignados) values (v_j.id, 60);
  insert into evidencia (jornada_id, tipo, storage_path)
    values (v_j.id,'salida_anticipada', v_org||'/jornada/'||v_j.id||'/x.jpg');
  perform pedir_salida_anticipada('Tengo que ir por mi hija a la escuela');

  -- ----------------------------------------------------------------
  -- La supervisora: lo que necesita para decidir
  -- ----------------------------------------------------------------
  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_sup), true);
  set local role authenticated;

  select count(*) into n from solicitud_salida;
  perform pg_temp.afirmar('ve la solicitud que debe resolver', n = 1);

  select count(*) into n from evidencia where jornada_id = v_j.id;
  perform pg_temp.afirmar('Y VE LA FOTO con la que el promotor la justifica', n = 1);

  select count(*) into n from comida_reporte;
  perform pg_temp.afirmar('ve el reporte de comida', n = 1);

  select count(*) into n from horario_promotor;
  perform pg_temp.afirmar('ve los horarios de su gente', n = 1);

  -- Y los puede administrar: desde la 022 el horario decide si el
  -- promotor puede cerrar su dia.
  insert into horario_promotor (organizacion_id,usuario_id,dia_semana,entrada,salida,minutos_comida)
  values (v_org, v_otro, extract(dow from hoy)::smallint, '09:00','18:00',60);
  perform pg_temp.afirmar('puede asignar un horario nuevo',
    (select count(*) from horario_promotor where usuario_id = v_otro) = 1);

  update horario_promotor set salida = '17:00' where usuario_id = v_otro;
  perform pg_temp.afirmar('y corregir uno que ya existia',
    (select salida from horario_promotor where usuario_id = v_otro) = time '17:00');

  reset role;

  -- ----------------------------------------------------------------
  -- Esto NO le abre la puerta al promotor
  -- ----------------------------------------------------------------
  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_pro), true);
  set local role authenticated;

  select count(*) into n from horario_promotor;
  perform pg_temp.afirmar('el promotor sigue viendo solo SU horario', n = 1);

  tronó := false;
  begin
    update horario_promotor set salida = '13:00' where usuario_id = v_pro;
    if not found then tronó := true; end if;
  exception when others then tronó := true;
  end;
  perform pg_temp.afirmar('y NO puede moverse su propio horario', tronó);
  perform pg_temp.afirmar('que sigue como lo dejo la oficina',
    (select salida from horario_promotor where usuario_id = v_pro) = time '23:59');

  select count(*) into n from comida_reporte;
  perform pg_temp.afirmar('el promotor ve solo su comida', n = 1);
  reset role;

  -- ----------------------------------------------------------------
  -- Ni a la supervisora de la otra empresa
  -- ----------------------------------------------------------------
  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_sup2), true);
  set local role authenticated;

  select count(*) into n from horario_promotor;
  perform pg_temp.afirmar('la supervisora de OTRA empresa no ve estos horarios', n = 0);
  select count(*) into n from comida_reporte;
  perform pg_temp.afirmar('ni estas comidas', n = 0);
  select count(*) into n from evidencia where jornada_id = v_j.id;
  perform pg_temp.afirmar('ni estas fotos', n = 0);
  select count(*) into n from solicitud_salida;
  perform pg_temp.afirmar('ni estas solicitudes', n = 0);
  reset role;

  raise notice '--- limpieza ---';
  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_raiz), true);
  delete from organizacion where id = v_org;
  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', v_raiz2), true);
  delete from organizacion where id = v_org2;
  delete from plataforma_admin where cuenta_id = v_adm;
  delete from auth.users where email like 'prueba.sup.%@local';

  raise notice '';
  raise notice 'TODO BIEN: el supervisor ve y administra lo suyo, y nada ajeno.';
end $$;

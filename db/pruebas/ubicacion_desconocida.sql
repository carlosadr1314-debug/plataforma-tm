-- =====================================================================
-- Prueba: "no se sabe" cabe en la columna
--
-- Corre esto en el SQL Editor después de la migración 024.
--
-- QUÉ VIGILA
-- Que una visita y un punto de ubicación capturados desde el navegador
-- —donde no hay forma de saber si la ubicación está simulada— se
-- puedan guardar con ubicacion_simulada en nulo.
--
-- Antes de la 024 la columna era obligatoria y la base rechazaba la
-- visita entera. El sincronizador tomaba ese rechazo como permanente y
-- borraba el apunte con todo y respuestas: el promotor perdía su
-- llegada y su formulario sin que nada avisara.
--
-- También vigila que los otros dos estados sigan funcionando, porque
-- la aplicación nativa sí los distingue y no debe perderlos.
--
-- Es seguro correrlo sobre la base en operación: todo lo que crea lo
-- borra al final.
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
  v_org  uuid; v_itin uuid; v_jor uuid;
  v_adm  uuid := 'dddd0240-0000-0000-0000-00000000000a';
  v_raiz uuid := 'dddd0240-0000-0000-0000-0000000000b1';
  v_pro  uuid := 'dddd0240-0000-0000-0000-0000000000b4';
  v_cli  uuid := 'dddd0241-0000-0000-0000-00000000000b';
  v_pdv  uuid := 'dddd0242-0000-0000-0000-00000000000b';
  hoy    date := (now() at time zone 'America/Mexico_City')::date;
  v      boolean;
  tronó  boolean;
begin
  raise notice '--- preparando ---';

  insert into auth.users (instance_id, id, aud, role, email,
                          encrypted_password, email_confirmed_at,
                          created_at, updated_at)
  select '00000000-0000-0000-0000-000000000000'::uuid, id,
         'authenticated', 'authenticated', correo, 'x', now(), now(), now()
  from (values
    (v_adm,  'prueba024.super@local'),
    (v_raiz, 'prueba024.raiz@local'),
    (v_pro,  'prueba024.prom@local')
  ) as t(id, correo);

  insert into plataforma_admin (cuenta_id, nota)
  values (v_adm, 'cuenta de prueba 024');

  perform set_config('request.jwt.claims',
    '{"sub":"dddd0240-0000-0000-0000-00000000000a","role":"authenticated"}', true);

  v_org := crear_organizacion('Prueba 024', 'prueba024', v_raiz, 'Raiz 024');

  insert into usuario (id, organizacion_id, perfil_id, nombre, es_promotor, codigo)
  select v_pro, v_org, id, 'Promotor 024', true, '2024'
    from perfil where organizacion_id = v_org and nombre = 'Promotor';

  insert into cliente (id, organizacion_id, nombre)
       values (v_cli, v_org, 'Marca 024');
  insert into usuario_cliente (usuario_id, cliente_id) values (v_pro, v_cli);

  insert into pdv (id, organizacion_id, codigo, nombre, lat, lng, radio_checkin)
       values (v_pdv, v_org, 'PDV-024', 'Tienda 024', 19.3, -99.13, 150);

  insert into itinerario (cliente_id, usuario_id, pdv_id, fecha_programada)
       values (v_cli, v_pro, v_pdv, hoy) returning id into v_itin;

  raise notice '--- la visita desde el navegador ---';

  -- Esto es exactamente lo que manda promotor-web: no sabe si la
  -- ubicación está simulada, así que no lo afirma.
  insert into visita (itinerario_id, estado, check_in,
                      check_in_lat, check_in_lng, check_in_precision,
                      ubicacion_simulada, distancia_pdv)
       values (v_itin, 'en_curso', now(), 19.3, -99.13, 9, null, 3);

  select ubicacion_simulada into v from visita where itinerario_id = v_itin;
  perform pg_temp.afirmar('la visita se guarda con ubicacion_simulada en nulo',
                          v is null);

  raise notice '--- y los dos estados que sí conoce la app nativa ---';

  update visita set ubicacion_simulada = false where itinerario_id = v_itin;
  select ubicacion_simulada into v from visita where itinerario_id = v_itin;
  perform pg_temp.afirmar('false sigue cabiendo: se preguntó y es legítima',
                          v = false);

  update visita set ubicacion_simulada = true where itinerario_id = v_itin;
  select ubicacion_simulada into v from visita where itinerario_id = v_itin;
  perform pg_temp.afirmar('true sigue cabiendo: se preguntó y está simulada',
                          v = true);

  raise notice '--- el rastro de la jornada ---';

  insert into jornada (organizacion_id, usuario_id, fecha, inicio)
       values (v_org, v_pro, hoy, now()) returning id into v_jor;

  insert into ubicacion (jornada_id, usuario_id, organizacion_id, lat, lng,
                         ubicacion_simulada, capturada_en)
       values (v_jor, v_pro, v_org, 19.3, -99.13, null, now());

  select ubicacion_simulada into v from ubicacion
   where jornada_id = v_jor and lat = 19.3;
  perform pg_temp.afirmar('el punto de ubicación también admite nulo', v is null);

  raise notice '--- y lo que NO debe cambiar ---';

  -- Quien no mande la columna se sigue quedando en false, que es lo
  -- que ya hay guardado y lo que escribe el seed.
  insert into ubicacion (jornada_id, usuario_id, organizacion_id, lat, lng,
                         capturada_en)
       values (v_jor, v_pro, v_org, 19.31, -99.13, now() + interval '1 min');
  select ubicacion_simulada into v from ubicacion
   where jornada_id = v_jor and lat = 19.31;
  perform pg_temp.afirmar('si no se manda la columna, sigue entrando false',
                          v = false);

  -- Y la columna sigue siendo booleana: no se abrió a cualquier cosa.
  tronó := false;
  begin
    update visita set ubicacion_simulada = 'quizá' where itinerario_id = v_itin;
  exception when others then tronó := true;
  end;
  perform pg_temp.afirmar('sigue siendo booleana: no acepta cualquier cosa', tronó);

  raise notice '--- limpiando ---';

  -- Se suelta la identidad para limpiar: el disparador que protege al
  -- administrador raiz deja pasar a la llave de servicio —auth.uid()
  -- nulo— justo para tareas de mantenimiento como esta.
  perform set_config('request.jwt.claims', '', true);

  delete from ubicacion  where jornada_id = v_jor;
  delete from jornada    where id = v_jor;
  delete from visita     where itinerario_id = v_itin;
  delete from itinerario where id = v_itin;
  delete from usuario_cliente where cliente_id = v_cli;
  delete from pdv        where id = v_pdv;
  delete from cliente    where id = v_cli;
  -- La organizacion primero: al administrador raiz no se le puede
  -- borrar mientras su empresa exista, y asi se lleva de corbata a
  -- los perfiles y a los usuarios.
  delete from organizacion where id = v_org;
  delete from plataforma_admin where cuenta_id = v_adm;
  delete from auth.users where id in (v_adm, v_raiz, v_pro);

  raise notice '';
  raise notice 'TODAS LAS AFIRMACIONES PASARON';
end $$;

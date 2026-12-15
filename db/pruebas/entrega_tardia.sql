-- =====================================================================
-- Prueba: lo que se capturó adentro entra aunque llegue tarde
--
-- Corre esto en el SQL Editor después de la migración 025.
--
-- QUÉ VIGILA
-- El caso que la aplicación existe para resolver: el promotor hace su
-- visita sin señal. Llena el formulario, toma sus fotos, cierra, se
-- va. Horas después vuelve la red y el teléfono manda todo.
--
-- El sincronizador manda primero la visita —que va con su check_out,
-- porque ya está cerrada— y después las respuestas y las fotos. Antes
-- de la 025 el trigger bloquear_visita_cerrada() rechazaba todo lo
-- que venía atrás, así que de una jornada entera solo llegaba el
-- encabezado. Con señal no se notaba, porque cada guardado
-- sincronizaba al momento con la visita todavía abierta.
--
-- También vigila lo contrario, que es la razón de ser del trigger:
-- volver sobre una visita cerrada para CAMBIAR o BORRAR lo ya
-- entregado se sigue rechazando. Entrega tardía sí; edición tardía
-- no.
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
  v_org  uuid; v_itin uuid; v_vis uuid; v_form uuid;
  v_p1   uuid; v_p2   uuid; v_p3 uuid; v_ev uuid;
  v_adm  uuid := 'dddd0250-0000-0000-0000-00000000000a';
  v_raiz uuid := 'dddd0250-0000-0000-0000-0000000000b1';
  v_pro  uuid := 'dddd0250-0000-0000-0000-0000000000b4';
  v_cli  uuid := 'dddd0251-0000-0000-0000-00000000000b';
  v_pdv  uuid := 'dddd0252-0000-0000-0000-00000000000b';
  hoy    date := (now() at time zone 'America/Mexico_City')::date;
  t      text;
  n      int;
  tronó  boolean;
begin
  raise notice '--- preparando ---';

  insert into auth.users (instance_id, id, aud, role, email,
                          encrypted_password, email_confirmed_at,
                          created_at, updated_at)
  select '00000000-0000-0000-0000-000000000000'::uuid, id,
         'authenticated', 'authenticated', correo, 'x', now(), now(), now()
  from (values
    (v_adm,  'prueba025.super@local'),
    (v_raiz, 'prueba025.raiz@local'),
    (v_pro,  'prueba025.prom@local')
  ) as t(id, correo);

  insert into plataforma_admin (cuenta_id, nota)
  values (v_adm, 'cuenta de prueba 025');

  perform set_config('request.jwt.claims',
    '{"sub":"dddd0250-0000-0000-0000-00000000000a","role":"authenticated"}', true);

  v_org := crear_organizacion('Prueba 025', 'prueba025', v_raiz, 'Raiz 025');

  insert into usuario (id, organizacion_id, perfil_id, nombre, es_promotor, codigo)
  select v_pro, v_org, id, 'Promotor 025', true, '2025'
    from perfil where organizacion_id = v_org and nombre = 'Promotor';

  insert into cliente (id, organizacion_id, nombre)
       values (v_cli, v_org, 'Marca 025');
  insert into usuario_cliente (usuario_id, cliente_id) values (v_pro, v_cli);

  insert into pdv (id, organizacion_id, codigo, nombre, lat, lng, radio_checkin)
       values (v_pdv, v_org, 'PDV-025', 'Tienda 025', 19.3, -99.13, 150);

  insert into formulario (organizacion_id, cliente_id, nombre)
       values (v_org, v_cli, 'Formulario 025') returning id into v_form;
  insert into pregunta (formulario_id, orden, texto, tipo, obligatoria)
       values (v_form, 1, '¿Cómo se ve el anaquel?', 'texto', true)
       returning id into v_p1;
  insert into pregunta (formulario_id, orden, texto, tipo, obligatoria)
       values (v_form, 2, '¿Cuántas cajas hay?', 'numero', true)
       returning id into v_p2;
  insert into pregunta (formulario_id, orden, texto, tipo, obligatoria)
       values (v_form, 3, 'Foto del anaquel', 'foto', true)
       returning id into v_p3;

  insert into itinerario (cliente_id, usuario_id, pdv_id, fecha_programada)
       values (v_cli, v_pro, v_pdv, hoy) returning id into v_itin;

  raise notice '--- con la visita abierta no cambia nada ---';

  insert into visita (itinerario_id, estado, check_in)
       values (v_itin, 'en_curso', now()) returning id into v_vis;

  insert into respuesta (visita_id, pregunta_id, valor_texto)
       values (v_vis, v_p1, 'bien surtido');
  select valor_texto into t from respuesta
   where visita_id = v_vis and pregunta_id = v_p1;
  perform pg_temp.afirmar('visita abierta: la respuesta entra', t = 'bien surtido');

  -- Durante la visita el promotor corrige lo que quiera.
  update respuesta set valor_texto = 'medio vacío'
   where visita_id = v_vis and pregunta_id = v_p1;
  select valor_texto into t from respuesta
   where visita_id = v_vis and pregunta_id = v_p1;
  perform pg_temp.afirmar('visita abierta: la respuesta se corrige', t = 'medio vacío');

  insert into evidencia (visita_id, pregunta_id, storage_path, tipo, tomada_en)
       values (v_vis, v_p3, 'org/cli/vis/abierta.jpg', 'pregunta', now())
       returning id into v_ev;
  perform pg_temp.afirmar('visita abierta: la foto entra', v_ev is not null);

  raise notice '--- el promotor cierra y se va; después vuelve la red ---';

  update visita set estado = 'completada', check_out = now()
   where id = v_vis;

  -- Esto es lo que manda el sincronizador después del cierre: lo que
  -- el promotor capturó adentro y el teléfono traía guardado.
  insert into respuesta (visita_id, pregunta_id, valor_numero)
       values (v_vis, v_p2, 14);
  select valor_numero into n from respuesta
   where visita_id = v_vis and pregunta_id = v_p2;
  perform pg_temp.afirmar('visita cerrada: la respuesta que faltaba SÍ entra', n = 14);

  insert into evidencia (visita_id, pregunta_id, storage_path, tipo, tomada_en)
       values (v_vis, v_p3, 'org/cli/vis/tardia.jpg', 'pregunta', now());
  select count(*) into n from evidencia where visita_id = v_vis;
  perform pg_temp.afirmar('visita cerrada: la foto que faltaba SÍ entra', n = 2);

  raise notice '--- pero volver sobre lo entregado se sigue rechazando ---';

  tronó := false;
  begin
    update respuesta set valor_texto = 'lo pensé mejor'
     where visita_id = v_vis and pregunta_id = v_p1;
  exception when others then tronó := true;
  end;
  perform pg_temp.afirmar('visita cerrada: NO se puede cambiar una respuesta', tronó);

  select valor_texto into t from respuesta
   where visita_id = v_vis and pregunta_id = v_p1;
  perform pg_temp.afirmar('y lo entregado quedó intacto', t = 'medio vacío');

  tronó := false;
  begin
    delete from respuesta where visita_id = v_vis and pregunta_id = v_p1;
  exception when others then tronó := true;
  end;
  perform pg_temp.afirmar('visita cerrada: NO se puede borrar una respuesta', tronó);

  tronó := false;
  begin
    delete from evidencia where id = v_ev;
  exception when others then tronó := true;
  end;
  perform pg_temp.afirmar('visita cerrada: NO se puede borrar una foto', tronó);

  raise notice '--- limpiando ---';

  -- Se suelta la identidad para limpiar: el disparador que protege al
  -- administrador raíz deja pasar a la llave de servicio —auth.uid()
  -- nulo— justo para tareas de mantenimiento como esta.
  perform set_config('request.jwt.claims', '', true);

  -- La visita se reabre para poder recoger: el trigger sigue vivo y
  -- hace bien su trabajo, incluso con nosotros.
  update visita set check_out = null where id = v_vis;
  delete from evidencia  where visita_id = v_vis;
  delete from respuesta  where visita_id = v_vis;
  delete from visita     where id = v_vis;
  delete from itinerario where id = v_itin;
  delete from pregunta   where formulario_id = v_form;
  delete from formulario where id = v_form;
  delete from usuario_cliente where cliente_id = v_cli;
  delete from pdv        where id = v_pdv;
  delete from cliente    where id = v_cli;
  delete from organizacion where id = v_org;
  delete from plataforma_admin where cuenta_id = v_adm;
  delete from auth.users where id in (v_adm, v_raiz, v_pro);

  raise notice '';
  raise notice 'TODAS LAS AFIRMACIONES PASARON';
end $$;

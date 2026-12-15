-- =====================================================================
-- Prueba: activaciones, ventas y su evidencia
--
-- Corre esto en el SQL Editor después de la migración 026.
--
-- QUÉ VIGILA
--  1. Que un ticket con varios productos se capture y se lea completo.
--  2. Que la vista ventas_detalle reproduzca las cifras del control de
--     la activación: unidades por SKU y por promotor.
--  3. Que la vista RESPETE la RLS. Es lo más importante de aquí: una
--     vista sin security_invoker corre con los permisos de quien la
--     creó y se salta el aislamiento, o sea que una empresa vería las
--     ventas de otra. Se comprueba con dos empresas de verdad.
--  4. Que un turno sin promotor asignado se pueda programar —el
--     "Por asignar" del Excel— sin que se le aparezca a nadie.
--  5. Que una venta que llega después del cierre entre, y que volver
--     sobre ella no, igual que la 025.
--  6. Que la foto del ticket cuelgue de la venta, y que el tipo de
--     evidencia 'salida_anticipada' siga siendo válido: la 026
--     reescribe esa lista completa y es fácil borrarlo sin querer.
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
  v_orgA uuid; v_orgB uuid;
  v_act  uuid; v_itinA uuid; v_itinB uuid; v_sin uuid;
  v_visA uuid; v_visB uuid; v_tk uuid; v_tk2 uuid;
  v_prod uuid; v_sub uuid; v_s1 uuid; v_s2 uuid;
  v_cliA uuid := 'cccc0260-0000-0000-0000-00000000000c';
  v_cliB uuid := 'cccc0261-0000-0000-0000-00000000000c';
  v_pdvA uuid := 'cccc0262-0000-0000-0000-00000000000c';
  v_pdvB uuid := 'cccc0263-0000-0000-0000-00000000000c';
  v_adm  uuid := 'cccc0260-0000-0000-0000-00000000000a';
  v_raizA uuid := 'cccc0260-0000-0000-0000-0000000000b1';
  v_proA  uuid := 'cccc0260-0000-0000-0000-0000000000b4';
  v_raizB uuid := 'cccc0261-0000-0000-0000-0000000000b1';
  hoy   date := (now() at time zone 'America/Mexico_City')::date;
  n     int;
  t     text;
  tronó boolean;
begin
  raise notice '--- preparando dos empresas ---';

  insert into auth.users (instance_id, id, aud, role, email,
                          encrypted_password, email_confirmed_at,
                          created_at, updated_at)
  select '00000000-0000-0000-0000-000000000000'::uuid, id,
         'authenticated', 'authenticated', correo, 'x', now(), now(), now()
  from (values
    (v_adm,   'prueba026.super@local'),
    (v_raizA, 'prueba026.raizA@local'),
    (v_proA,  'prueba026.promA@local'),
    (v_raizB, 'prueba026.raizB@local')
  ) as t(id, correo);

  insert into plataforma_admin (cuenta_id, nota)
  values (v_adm, 'cuenta de prueba 026');

  perform set_config('request.jwt.claims',
    '{"sub":"cccc0260-0000-0000-0000-00000000000a","role":"authenticated"}', true);

  v_orgA := crear_organizacion('Agencia A 026', 'prueba026a', v_raizA, 'Raíz A');
  v_orgB := crear_organizacion('Agencia B 026', 'prueba026b', v_raizB, 'Raíz B');

  insert into usuario (id, organizacion_id, perfil_id, nombre, es_promotor, codigo)
  select v_proA, v_orgA, id, 'Santiago 026', true, '2601'
    from perfil where organizacion_id = v_orgA and nombre = 'Promotor';

  insert into cliente (id, organizacion_id, nombre) values (v_cliA, v_orgA, 'Casa Cuervo 026');
  insert into cliente (id, organizacion_id, nombre) values (v_cliB, v_orgB, 'Otra marca 026');
  insert into usuario_cliente (usuario_id, cliente_id) values (v_proA, v_cliA);

  insert into pdv (id, organizacion_id, codigo, nombre, lat, lng, radio_checkin)
       values (v_pdvA, v_orgA, 'POLANCO-026', 'Polanco 026', 19.43, -99.19, 150);
  insert into pdv (id, organizacion_id, codigo, nombre, lat, lng, radio_checkin)
       values (v_pdvB, v_orgB, 'AJENA-026', 'Tienda ajena', 19.3, -99.1, 150);

  insert into producto (cliente_id, nombre) values (v_cliA, 'Reserva de la Familia')
       returning id into v_prod;
  insert into subproducto (producto_id, nombre) values (v_prod, 'Línea')
       returning id into v_sub;
  insert into sku (subproducto_id, codigo, nombre, precio_sugerido)
       values (v_sub, 'RDF-PLAT', 'RDF Platino', 1899.00) returning id into v_s1;
  insert into sku (subproducto_id, codigo, nombre, precio_sugerido)
       values (v_sub, 'DOBEL-DIA', 'Dobel Diamante', 1299.00) returning id into v_s2;

  raise notice '--- la activación ---';

  insert into activacion (organizacion_id, cliente_id, nombre, inicio, fin)
       values (v_orgA, v_cliA, 'Casa Cuervo diciembre', hoy - 10, hoy + 10)
       returning id into v_act;
  insert into activacion_pdv (activacion_id, pdv_id) values (v_act, v_pdvA);

  tronó := false;
  begin
    insert into activacion (organizacion_id, cliente_id, nombre, inicio, fin)
         values (v_orgA, v_cliA, 'Al revés', hoy + 5, hoy - 5);
  exception when others then tronó := true;
  end;
  perform pg_temp.afirmar('una activación no puede terminar antes de empezar', tronó);

  raise notice '--- el turno sin promotor asignado ---';

  insert into itinerario (cliente_id, usuario_id, pdv_id, fecha_programada, activacion_id)
       values (v_cliA, null, v_pdvA, hoy, v_act) returning id into v_sin;
  perform pg_temp.afirmar('se puede programar un turno "por asignar"', v_sin is not null);

  insert into itinerario (cliente_id, usuario_id, pdv_id, fecha_programada,
                          secuencia, activacion_id)
       values (v_cliA, v_proA, v_pdvA, hoy, 2, v_act) returning id into v_itinA;

  select count(*) into n from itinerario
   where activacion_id = v_act;
  perform pg_temp.afirmar('y los dos cuentan como turnos programados', n = 2);

  raise notice '--- un ticket con dos productos ---';

  insert into visita (itinerario_id, estado, check_in)
       values (v_itinA, 'en_curso', now()) returning id into v_visA;

  insert into venta (visita_id, folio, capturada_en)
       values (v_visA, 'A-7337', now()) returning id into v_tk;
  insert into venta_renglon (venta_id, sku_id, cantidad, precio_unitario)
       values (v_tk, v_s1, 2, 1899.00);
  insert into venta_renglon (venta_id, sku_id, cantidad, precio_unitario)
       values (v_tk, v_s2, 1, 1299.00);

  perform pg_temp.afirmar('un ticket, dos renglones',
    (select count(*) from venta_renglon where venta_id = v_tk) = 2);

  tronó := false;
  begin
    insert into venta_renglon (venta_id, sku_id, cantidad)
         values (v_tk, v_s1, 3);
  exception when others then tronó := true;
  end;
  perform pg_temp.afirmar('el mismo SKU no se captura dos veces en un ticket', tronó);

  tronó := false;
  begin
    insert into venta_renglon (venta_id, sku_id, cantidad)
         values (v_tk, v_s1, 0);
  exception when others then tronó := true;
  end;
  perform pg_temp.afirmar('no se vende una cantidad de cero', tronó);

  raise notice '--- la foto del ticket ---';

  insert into evidencia (visita_id, venta_id, storage_path, tipo, tomada_en)
       values (v_visA, v_tk, 'orgA/cliA/visita/ticket.webp', 'venta', now());
  perform pg_temp.afirmar('la foto cuelga de la venta, no solo de la visita',
    (select count(*) from evidencia where venta_id = v_tk) = 1);

  -- La 026 reescribe la lista de tipos completa; este es el que se
  -- agregó en la 022 y es el fácil de perder.
  insert into evidencia (visita_id, storage_path, tipo, tomada_en)
       values (v_visA, 'orgA/cliA/visita/salida.jpg', 'salida_anticipada', now());
  perform pg_temp.afirmar('el tipo salida_anticipada sigue siendo válido',
    (select count(*) from evidencia
      where visita_id = v_visA and tipo = 'salida_anticipada') = 1);

  raise notice '--- lo que dice el reporte ---';

  select sum(cantidad) into n from ventas_detalle where venta_id = v_tk;
  perform pg_temp.afirmar('el total del ticket son 3 piezas', n = 3);

  select importe into n from ventas_detalle
   where venta_id = v_tk and sku_codigo = 'RDF-PLAT';
  perform pg_temp.afirmar('el importe se calcula solo: 2 x 1899', n = 3798);

  select promotor into t from ventas_detalle
   where venta_id = v_tk and sku_codigo = 'RDF-PLAT';
  perform pg_temp.afirmar('trae el promotor que la hizo', t = 'Santiago 026');

  select activacion into t from ventas_detalle
   where venta_id = v_tk and sku_codigo = 'RDF-PLAT';
  perform pg_temp.afirmar('y la activación a la que pertenece',
                          t = 'Casa Cuervo diciembre');

  raise notice '--- la venta que llega tarde (misma regla que la 025) ---';

  update visita set estado = 'completada', check_out = now() where id = v_visA;

  insert into venta (visita_id, folio, capturada_en)
       values (v_visA, 'A-7338', now()) returning id into v_tk2;
  insert into venta_renglon (venta_id, sku_id, cantidad) values (v_tk2, v_s1, 5);
  perform pg_temp.afirmar('visita cerrada: la venta que faltaba SÍ entra',
    (select cantidad from venta_renglon where venta_id = v_tk2) = 5);

  tronó := false;
  begin
    update venta_renglon set cantidad = 99 where venta_id = v_tk2;
  exception when others then tronó := true;
  end;
  perform pg_temp.afirmar('pero ya no se puede corregir lo entregado', tronó);

  tronó := false;
  begin
    update venta set folio = 'otro' where id = v_tk2;
  exception when others then tronó := true;
  end;
  perform pg_temp.afirmar('ni cambiarle el folio al ticket', tronó);

  raise notice '--- el aislamiento, que es lo que no se puede fallar ---';

  perform set_config('request.jwt.claims',
    '{"sub":"cccc0260-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from ventas_detalle;
  perform pg_temp.afirmar('la empresa dueña ve sus 3 renglones de venta', n = 3);
  select count(*) into n from activacion;
  perform pg_temp.afirmar('y su activación', n = 1);
  reset role;

  perform set_config('request.jwt.claims',
    '{"sub":"cccc0261-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from ventas_detalle;
  perform pg_temp.afirmar('la OTRA empresa no ve ni una venta ajena', n = 0);
  select count(*) into n from activacion;
  perform pg_temp.afirmar('ni la activación ajena', n = 0);
  select count(*) into n from venta;
  perform pg_temp.afirmar('ni los tickets', n = 0);
  select count(*) into n from venta_renglon;
  perform pg_temp.afirmar('ni los renglones', n = 0);
  reset role;

  raise notice '--- limpiando ---';

  perform set_config('request.jwt.claims', '', true);

  update visita set check_out = null where id = v_visA;
  delete from evidencia     where visita_id = v_visA;
  delete from venta_renglon where venta_id in (v_tk, v_tk2);
  delete from venta         where visita_id = v_visA;
  delete from visita        where id = v_visA;
  delete from itinerario    where activacion_id = v_act;
  delete from activacion_pdv where activacion_id = v_act;
  delete from activacion    where cliente_id = v_cliA;
  delete from sku           where subproducto_id = v_sub;
  delete from subproducto   where id = v_sub;
  delete from producto      where id = v_prod;
  delete from usuario_cliente where cliente_id = v_cliA;
  delete from pdv           where id in (v_pdvA, v_pdvB);
  delete from cliente       where id in (v_cliA, v_cliB);
  delete from organizacion  where id in (v_orgA, v_orgB);
  delete from plataforma_admin where cuenta_id = v_adm;
  delete from auth.users where id in (v_adm, v_raizA, v_proA, v_raizB);

  raise notice '';
  raise notice 'TODAS LAS AFIRMACIONES PASARON';
end $$;

-- =====================================================================
-- 026 — Activaciones y venta con evidencia
--
-- DE DONDE SALE ESTO
-- De un control real: "CONTROL ACTIVACION CUERVO DIC 2026 - POLANCO Y
-- SANTA FE". Un Excel con seis hojas donde alguien teclea a mano, por
-- dia y por promotor, cuantas botellas de cada modelo se vendieron.
-- 498 botellas, 27 modelos, dos tiendas, 31 dias, diez promotores.
--
-- Dos cosas se aprenden de ese archivo:
--
-- 1. LA UNIDAD DE VERDAD es (dia, promotor, SKU) -> cantidad. No hay
--    precios ni folios. Lo que el cliente quiere ver es el ranking por
--    modelo y por promotor, y el total por tienda.
--
-- 2. NO HAY EVIDENCIA DE NADA. Alguien escribe 195 en una celda y no
--    existe forma de comprobarlo. Esa es justamente la diferencia que
--    esta plataforma puede hacer: la misma cifra, pero con la foto del
--    ticket colgando de ella.
--
-- POR QUE EL TICKET Y NO LA VENTA
-- Lo natural seria una fila por producto vendido. Pero un cliente que
-- se lleva dos botellas genera UN ticket, no dos. Si cada producto
-- pidiera su foto, el promotor fotografiaria el mismo papel dos veces:
-- el doble de fotos, el doble de peso, y ninguna forma de saber si son
-- dos ventas o una capturada dos veces. Por eso el ticket es el
-- objeto —una foto, un folio— y los productos son sus renglones.
--
-- POR QUE NO CABE EN respuesta
-- Se penso en un tipo de pregunta con mapa {sku: cantidad}, como ya lo
-- hacen precio_sku y existencia_sku. Es mas barato y da exactamente
-- las cifras del Excel. Se descarto por dos razones: una lista de
-- tickets dentro de un jsonb convierte "unidades por SKU en
-- noviembre" en una consulta a punta de jsonb_array_elements, y los
-- reportes son el motivo de todo esto; y la foto no tendria a que
-- colgarse, porque evidencia apunta a la visita, no al ticket.
--
-- La pregunta de tipo 'venta' sigue existiendo, pero solo como el
-- interruptor que decide si la pantalla de ventas aparece en ese
-- formulario. Los datos viven en sus propias tablas.
--
-- EL CERO EXPLICITO
-- Un dia sin ventas es un dato, no un formulario sin llenar. Se
-- distinguen con la respuesta de esa pregunta: valor_bool en false es
-- "no hubo ventas" dicho a proposito. Sin eso, 'obligatoria' no
-- podria significar nada en este tipo de pregunta.
--
-- LA FOTO LLEGA DESPUES
-- Las fotos suben en una corrida posterior a la de los datos: la ruta
-- dentro del bucket lleva el id de la visita, que hasta entonces no
-- existe. Asi que el ticket tiene que poder existir sin su foto y que
-- ella se amarre luego. De ahi venta.id_local —generado en el
-- telefono, como ya lo hace visita— y evidencia.venta_id nulable.
--
-- LOS TURNOS SIN PROMOTOR
-- El Excel trae "Por asignar 1" y "Por asignar 2" con turnos
-- programados contra nadie. Con usuario_id obligatorio esos turnos no
-- se pueden registrar, y el denominador de la asistencia sale mal:
-- 159 turnos programados contra los que el sistema sabria contar. Se
-- vuelve nulable. La RLS no se toca: itinerarios_visibles() compara
-- i.usuario_id = auth.uid(), que con nulo da nulo, asi que un turno
-- sin dueño no se le aparece a ningun promotor —solo a la oficina,
-- que es de quien es el problema.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. La activacion
--
-- Agrupa lo que hoy no tiene donde vivir: un rango de fechas, unas
-- tiendas, un recorte del catalogo. Sin esto, "Casa Cuervo, diciembre,
-- Polanco y Santa Fe" hay que rearmarlo a mano cada vez que alguien
-- lo pide.
-- ---------------------------------------------------------------------

create table if not exists activacion (
  id              uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references organizacion(id) on delete cascade,
  cliente_id      uuid not null references cliente(id) on delete cascade,
  nombre          text not null,
  inicio          date not null,
  fin             date not null,
  activa          boolean not null default true,
  creado_en       timestamptz not null default now(),
  constraint activacion_fechas check (fin >= inicio),
  unique (cliente_id, nombre)
);

comment on table activacion is
  'Una campaña con fechas, tiendas y catalogo propios. Agrupa '
  'itinerarios para poder reportarlos juntos.';

-- Las tiendas donde corre.
create table if not exists activacion_pdv (
  activacion_id uuid not null references activacion(id) on delete cascade,
  pdv_id        uuid not null references pdv(id) on delete cascade,
  primary key (activacion_id, pdv_id)
);

-- El recorte del catalogo. Es OPCIONAL: sin renglones aqui, vale todo
-- el catalogo del cliente. Asi una activacion que vende la marca
-- completa no obliga a dar de alta 27 renglones para no decir nada.
create table if not exists activacion_sku (
  activacion_id uuid not null references activacion(id) on delete cascade,
  sku_id        uuid not null references sku(id) on delete cascade,
  primary key (activacion_id, sku_id)
);

comment on table activacion_sku is
  'Recorte opcional del catalogo. Vacio significa todo el del cliente.';


-- ---------------------------------------------------------------------
-- 2. El itinerario se cuelga de la activacion, y admite quedar sin dueño
-- ---------------------------------------------------------------------

alter table itinerario
  add column if not exists activacion_id uuid references activacion(id);

alter table itinerario alter column usuario_id drop not null;

comment on column itinerario.usuario_id is
  'Nulo = turno programado sin promotor asignado todavia. Cuenta '
  'como turno programado y no se le aparece a nadie en la aplicacion.';


-- ---------------------------------------------------------------------
-- 3. El ticket y sus renglones
-- ---------------------------------------------------------------------

create table if not exists venta (
  id            uuid primary key default gen_random_uuid(),
  visita_id     uuid not null references visita(id) on delete cascade,

  -- Igual que visita.id_local: el telefono lo genera sin conexion,
  -- de modo que un reintento no duplica el ticket.
  id_local      uuid unique,

  folio         text,
  capturada_en  timestamptz,
  creada_en     timestamptz not null default now()
);

comment on column venta.folio is
  'El numero impreso en el ticket, si se captura. Sirve para cruzar '
  'contra el punto de venta de la tienda y para cachar duplicados.';

create table if not exists venta_renglon (
  id               uuid primary key default gen_random_uuid(),
  venta_id         uuid not null references venta(id) on delete cascade,
  sku_id           uuid not null references sku(id),
  -- Piezas. Entero a proposito: una activacion vende unidades, y
  -- abrirlo a decimales obligaria a formatear "3.000" en la pantalla
  -- del promotor a cambio de nada. Si algun dia se vende a granel,
  -- es un alter column.
  cantidad         integer not null,
  -- Opcional. El Excel de Cuervo no lleva precios, pero la mayoria de
  -- los clientes quiere pesos y no solo piezas. Se prellena con
  -- sku.precio_sugerido y el promotor lo corrige si no coincide.
  precio_unitario  numeric(12,2),
  constraint venta_renglon_cantidad check (cantidad > 0),
  unique (venta_id, sku_id)
);


-- ---------------------------------------------------------------------
-- 4. La foto del ticket
-- ---------------------------------------------------------------------

alter table evidencia
  add column if not exists venta_id uuid references venta(id) on delete cascade;

comment on column evidencia.venta_id is
  'La foto del ticket. Nulable porque las fotos suben despues que los '
  'datos: el ticket existe primero y ella se amarra cuando llega.';

-- Se reescribe la lista COMPLETA, no solo lo nuevo. Ojo con
-- 'salida_anticipada': lo agrego la 022 y no aparece en el esquema
-- original, asi que copiar la lista de 001 lo habria borrado y
-- roto la foto que el supervisor usa para autorizar salidas.
alter table evidencia drop constraint if exists evidencia_tipo_conocido;
alter table evidencia add constraint evidencia_tipo_conocido
  check (tipo in ('pregunta', 'inicio_visita', 'regreso_comida',
                  'check_in_seguridad', 'salida_anticipada', 'venta'));


-- ---------------------------------------------------------------------
-- 5. El tipo de pregunta
--
-- No se usa en esta misma migracion a proposito: Postgres no deja
-- usar un valor de enum recien agregado dentro de la transaccion que
-- lo agrego.
-- ---------------------------------------------------------------------

alter type tipo_pregunta add value if not exists 'venta';


-- ---------------------------------------------------------------------
-- 6. Indices
-- ---------------------------------------------------------------------

create index if not exists venta_visita_idx        on venta (visita_id);
create index if not exists venta_renglon_venta_idx on venta_renglon (venta_id);
create index if not exists venta_renglon_sku_idx   on venta_renglon (sku_id);
create index if not exists evidencia_venta_idx     on evidencia (venta_id);
create index if not exists itinerario_activacion_idx on itinerario (activacion_id);
create index if not exists activacion_cliente_idx  on activacion (cliente_id);


-- ---------------------------------------------------------------------
-- 7. Quien ve que
--
-- Mismo criterio que el resto del esquema: cada tabla delega en la de
-- arriba en vez de repetir la regla. Si manana cambia quien ve una
-- visita, las ventas cambian solas.
-- ---------------------------------------------------------------------

alter table activacion     enable row level security;
alter table activacion_pdv enable row level security;
alter table activacion_sku enable row level security;
alter table venta          enable row level security;
alter table venta_renglon  enable row level security;

drop policy if exists activacion_lectura   on activacion;
drop policy if exists activacion_escritura on activacion;

create policy activacion_lectura on activacion
  for select using (cliente_id in (select clientes_visibles()));

create policy activacion_escritura on activacion
  for all using (cliente_id in (select clientes_visibles())
                 and puede('gestionar_itinerarios'));

drop policy if exists activacion_pdv_visible on activacion_pdv;
create policy activacion_pdv_visible on activacion_pdv
  for all using (activacion_id in (select id from activacion));

drop policy if exists activacion_sku_visible on activacion_sku;
create policy activacion_sku_visible on activacion_sku
  for all using (activacion_id in (select id from activacion));

drop policy if exists venta_visible on venta;
create policy venta_visible on venta
  for all using (visita_id in (select id from visita));

drop policy if exists venta_renglon_visible on venta_renglon;
create policy venta_renglon_visible on venta_renglon
  for all using (venta_id in (select id from venta));


-- ---------------------------------------------------------------------
-- 8. Una visita cerrada tampoco admite retocar sus ventas
--
-- Mismo criterio que la 025: la entrega tardia pasa —el insert—, y
-- volver sobre lo ya entregado no. El renglon no conoce la visita,
-- asi que la resuelve a traves de su ticket.
-- ---------------------------------------------------------------------

create or replace function bloquear_venta_de_visita_cerrada()
returns trigger language plpgsql as $$
declare
  cerrada timestamptz;
begin
  if tg_op = 'INSERT' then
    return new;
  end if;

  select v.check_out into cerrada
  from venta_renglon r
  join venta t on t.id = r.venta_id
  join visita v on v.id = t.visita_id
  where r.id = coalesce(new.id, old.id);

  if cerrada is not null then
    raise exception 'La visita ya fue cerrada; no admite cambios';
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists tg_venta_visita_cerrada on venta;
create trigger tg_venta_visita_cerrada
  before insert or update or delete on venta
  for each row execute function bloquear_visita_cerrada();

drop trigger if exists tg_venta_renglon_visita_cerrada on venta_renglon;
create trigger tg_venta_renglon_visita_cerrada
  before insert or update or delete on venta_renglon
  for each row execute function bloquear_venta_de_visita_cerrada();


-- ---------------------------------------------------------------------
-- 9. La vista del reporte
--
-- Un renglon por producto vendido, con todo lo que el Excel pone en
-- columnas. De aqui salen el ranking por modelo, el ranking por
-- promotor y el total por tienda sin volver a escribir los joins.
--
-- security_invoker es OBLIGATORIO: sin el, la vista corre con los
-- permisos de quien la creo y se SALTA la RLS, que es lo unico que
-- separa a una empresa de otra en esta base. Seria una fuga de datos
-- entre clientes disfrazada de comodidad.
-- ---------------------------------------------------------------------

drop view if exists ventas_detalle;

create view ventas_detalle
with (security_invoker = true) as
select
  t.id                      as venta_id,
  r.id                      as renglon_id,
  v.id                      as visita_id,
  i.activacion_id,
  a.nombre                  as activacion,
  i.cliente_id,
  i.fecha_programada        as fecha,
  i.pdv_id,
  p.codigo                  as pdv_codigo,
  p.nombre                  as pdv,
  i.usuario_id,
  u.nombre                  as promotor,
  r.sku_id,
  s.codigo                  as sku_codigo,
  s.nombre                  as sku,
  r.cantidad,
  r.precio_unitario,
  case when r.precio_unitario is null then null
       else r.cantidad * r.precio_unitario end as importe,
  t.folio,
  t.capturada_en
from venta_renglon r
join venta      t on t.id = r.venta_id
join visita     v on v.id = t.visita_id
join itinerario i on i.id = v.itinerario_id
join pdv        p on p.id = i.pdv_id
join sku        s on s.id = r.sku_id
left join usuario    u on u.id = i.usuario_id
left join activacion a on a.id = i.activacion_id;

comment on view ventas_detalle is
  'Un renglon por producto vendido, con tienda, promotor, fecha y '
  'activacion. Respeta la RLS (security_invoker).';

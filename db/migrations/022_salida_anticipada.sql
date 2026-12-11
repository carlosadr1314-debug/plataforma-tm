-- =====================================================================
-- 022 — Salida anticipada, con autorizacion del supervisor
--
-- POR QUE
-- La aplicacion no deja cerrar la jornada antes de la hora de salida, y
-- el aviso le decia al promotor que lo hablara con su supervisor. Pero
-- el supervisor no tenia donde autorizarlo: era un candado sin llave.
--
-- Una regla sin excepcion no se cumple, se rodea. El promotor que de
-- verdad tiene que irse apaga el telefono, y entonces no queda
-- registro de nada: ni de que se fue, ni de por que. Peor que una
-- salida autorizada.
--
-- QUE SE AGREGA
-- El promotor manda una solicitud con su motivo (y foto opcional, que
-- va por la tabla evidencia como todas las demas). El supervisor la
-- aprueba o la rechaza desde el portal. Sin aprobacion no se cierra.
--
-- DONDE VIVE LA REGLA
-- Hasta ahora el bloqueo estaba SOLO en la aplicacion. Eso no es un
-- candado: es un letrero. Aqui se mueve a la base, que es lo unico
-- que un telefono no puede rodear. La aplicacion sigue revisandolo
-- antes de llamar, pero para dar un mensaje decente, no para mandar.
--
-- QUIEN AUTORIZA
-- Quien tenga 'gestionar_itinerarios', que es lo que trae el perfil
-- Supervisor (y el Administrador). Se usa un permiso que ya existe en
-- vez de inventar uno nuevo a proposito: un permiso nuevo habria que
-- sembrarlo en cada perfil, y si la siembra falla en alguna empresa el
-- resultado seria que NADIE puede autorizar y el promotor se queda
-- atrapado — justo la falla que esto viene a evitar. Si mas adelante
-- hace falta separarlo, se separa con calma.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. La solicitud
-- ---------------------------------------------------------------------

create table if not exists solicitud_salida (
  id              uuid primary key default gen_random_uuid(),
  jornada_id      uuid not null references jornada(id) on delete cascade,

  -- Se copian de la jornada con un disparador, no se le piden a quien
  -- inserta: si el telefono los mandara, podria mandarlos mal.
  usuario_id      uuid references usuario(id) on delete cascade,
  organizacion_id uuid references organizacion(id) on delete cascade,
  fecha           date,

  motivo          text not null,
  solicitada_en   timestamptz not null default now(),

  estado          text not null default 'pendiente'
                    check (estado in ('pendiente', 'aprobada', 'rechazada')),
  resuelta_por    uuid references usuario(id),
  resuelta_en     timestamptz,
  comentario      text,

  -- Un motivo de dos letras no es un motivo. Si el supervisor va a
  -- decidir con esto, tiene que poder leerlo.
  constraint solicitud_motivo_con_sustancia
    check (length(btrim(motivo)) >= 10),

  -- Resuelta quiere decir resuelta: con quien y cuando, o nada.
  constraint solicitud_resuelta_completa check (
    (estado = 'pendiente'  and resuelta_por is null and resuelta_en is null) or
    (estado <> 'pendiente' and resuelta_por is not null and resuelta_en is not null)
  )
);

-- Una pendiente a la vez. Si se la rechazan puede volver a pedir, con
-- otro motivo: el indice es parcial justamente para permitir eso.
create unique index if not exists solicitud_pendiente_unica
  on solicitud_salida (jornada_id) where estado = 'pendiente';

create index if not exists solicitud_org_fecha_idx
  on solicitud_salida (organizacion_id, fecha desc);
create index if not exists solicitud_jornada_idx
  on solicitud_salida (jornada_id);

comment on table solicitud_salida is
  'Peticion del promotor para cerrar su jornada antes de su hora de '
  'salida. Sin una aprobada, cerrar_jornada se niega.';

create or replace function solicitud_completar()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  select j.usuario_id, j.organizacion_id, j.fecha
    into new.usuario_id, new.organizacion_id, new.fecha
    from jornada j where j.id = new.jornada_id;
  return new;
end $$;

drop trigger if exists solicitud_completar_tr on solicitud_salida;
create trigger solicitud_completar_tr
  before insert on solicitud_salida
  for each row execute function solicitud_completar();

-- ---------------------------------------------------------------------
-- 2. Quien ve y quien toca
-- ---------------------------------------------------------------------

alter table solicitud_salida enable row level security;

-- El promotor ve y crea las suyas. No las resuelve: el update se lo
-- deja a la oficina, abajo.
drop policy if exists solicitud_propia_lectura on solicitud_salida;
create policy solicitud_propia_lectura on solicitud_salida
  for select using (
    jornada_id in (select id from jornada where usuario_id = auth.uid())
  );

drop policy if exists solicitud_propia_alta on solicitud_salida;
create policy solicitud_propia_alta on solicitud_salida
  for insert with check (
    jornada_id in (select id from jornada where usuario_id = auth.uid())
  );

-- La oficina las lee todas las de su empresa.
drop policy if exists solicitud_lectura_oficina on solicitud_salida;
create policy solicitud_lectura_oficina on solicitud_salida
  for select using (
    organizacion_id = organizacion_actual()
    and (puede('admin') or puede('gestionar_itinerarios'))
  );

-- Y solo quien autoriza puede resolverlas.
drop policy if exists solicitud_resolucion on solicitud_salida;
create policy solicitud_resolucion on solicitud_salida
  for update using (
    organizacion_id = organizacion_actual()
    and puede('gestionar_itinerarios')
  ) with check (
    organizacion_id = organizacion_actual()
    and puede('gestionar_itinerarios')
  );

grant select, insert, update on solicitud_salida to authenticated;
grant all on solicitud_salida to service_role;

-- ---------------------------------------------------------------------
-- 3. Pedirla
-- ---------------------------------------------------------------------

create or replace function pedir_salida_anticipada(p_motivo text)
returns solicitud_salida
language plpgsql security invoker
set search_path = public
as $$
declare
  j jornada;
  s solicitud_salida;
begin
  select * into j from jornada
   where usuario_id = auth.uid() and fin is null;
  if not found then
    raise exception 'No tienes una jornada abierta.' using errcode = 'TM400';
  end if;

  -- Si ya hay una pendiente se devuelve esa en vez de fallar: el
  -- telefono puede reintentar sin señal y tocar dos veces no debe
  -- llenarle la bandeja al supervisor.
  select * into s from solicitud_salida
   where jornada_id = j.id and estado = 'pendiente';
  if found then
    return s;
  end if;

  insert into solicitud_salida (jornada_id, motivo)
  values (j.id, btrim(p_motivo))
  returning * into s;

  return s;
end $$;

comment on function pedir_salida_anticipada(text) is
  'El promotor pide permiso para irse antes. Idempotente mientras haya '
  'una pendiente: tocar dos veces devuelve la misma.';

-- ---------------------------------------------------------------------
-- 4. Resolverla
-- ---------------------------------------------------------------------

create or replace function resolver_salida_anticipada(
  p_id         uuid,
  p_aprobar    boolean,
  p_comentario text default null
)
returns solicitud_salida
language plpgsql security invoker
set search_path = public
as $$
declare s solicitud_salida;
begin
  if not puede('gestionar_itinerarios') then
    raise exception 'No tienes permiso para autorizar salidas.'
      using errcode = 'TM403';
  end if;

  select * into s from solicitud_salida where id = p_id;
  if not found then
    raise exception 'Esa solicitud ya no existe.' using errcode = 'TM404';
  end if;
  if s.estado <> 'pendiente' then
    -- Dos supervisores abriendo la misma pantalla. Se devuelve como
    -- quedo en vez de pisar la decision del primero.
    return s;
  end if;

  update solicitud_salida
     set estado       = case when p_aprobar then 'aprobada' else 'rechazada' end,
         resuelta_por = auth.uid(),
         resuelta_en  = now(),
         comentario   = nullif(btrim(coalesce(p_comentario, '')), '')
   where id = p_id and estado = 'pendiente'
  returning * into s;

  return s;
end $$;

comment on function resolver_salida_anticipada(uuid, boolean, text) is
  'El supervisor aprueba o rechaza. Si ya estaba resuelta la devuelve '
  'tal cual: gana quien decidio primero.';

-- ---------------------------------------------------------------------
-- 5. El candado de verdad
--
--    Hasta aqui la regla vivia en la aplicacion, que es un letrero y
--    no un candado: un telefono con la aplicacion modificada cerraba
--    la jornada cuando quisiera. Ahora lo decide la base.
-- ---------------------------------------------------------------------

create or replace function cerrar_jornada(motivo motivo_fin_jornada default 'manual')
returns jornada
language plpgsql security invoker
set search_path = public
as $$
declare
  j        jornada;
  v_salida time;
  v_ahora  time := (now() at time zone 'America/Mexico_City')::time;
begin
  select * into j from jornada
   where usuario_id = auth.uid() and fin is null;
  if not found then
    return null;
  end if;

  select h.salida into v_salida from mi_horario(j.fecha) h;

  -- Sin horario configurado no hay hora que cumplir, y no se le
  -- inventa una: se le deja cerrar.
  if v_salida is not null
     and v_ahora < v_salida
     and not exists (select 1 from solicitud_salida s
                      where s.jornada_id = j.id and s.estado = 'aprobada')
  then
    raise exception
      'Tu salida es a las %. Para irte antes necesitas que tu supervisor lo autorice.',
      to_char(v_salida, 'HH24:MI')
      using errcode = 'TM409';
  end if;

  update jornada
     set fin        = now(),
         motivo_fin = motivo,
         puntos     = (select count(*) from ubicacion where jornada_id = j.id)
   where id = j.id
  returning * into j;

  return j;
end $$;

comment on function cerrar_jornada(motivo_fin_jornada) is
  'Cierra la jornada del promotor. Antes de su hora de salida solo lo '
  'permite si tiene una solicitud de salida anticipada aprobada.';

-- ---------------------------------------------------------------------
-- 6. La foto que acompaña al motivo
-- ---------------------------------------------------------------------

alter table evidencia drop constraint if exists evidencia_tipo_conocido;
alter table evidencia add constraint evidencia_tipo_conocido
  check (tipo in ('pregunta', 'inicio_visita', 'regreso_comida',
                  'check_in_seguridad', 'salida_anticipada'));

grant execute on function pedir_salida_anticipada(text) to authenticated;
grant execute on function resolver_salida_anticipada(uuid, boolean, text) to authenticated;

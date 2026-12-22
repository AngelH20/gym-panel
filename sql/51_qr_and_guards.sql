-- ============================================================================
-- GIMNASIO - Parche: QR sin cortes en la puerta y tres controles que faltaban
--
-- SIN APLICAR en la base real. Corré esto DESPUÉS de 50_performance_scale.sql.
-- Se puede correr más de una vez: mismas firmas, así que se conservan los
-- permisos que ya tienen las funciones. No borra ni cambia socios ni cobros.
-- Prueba: sql/tests/51_qr_and_guards.sql (solo base de prueba).
-- ============================================================================

begin;

-- 1. El QR anterior sirve durante toda la ventana siguiente. Con 20 segundos,
--    el que escaneaba justo antes del cambio y tardaba en escribir el DNI
--    recibía "Este QR ya no es válido". Una foto dura como mucho 2 minutos.
update settings set value = '59'::jsonb where key = 'qr_grace_seconds';


-- 2. Tope de intentos por conexión: de 12 a 60 cada 2 minutos. Los celulares
--    en el wifi del gimnasio salen todos con la misma IP: a la hora pico, del
--    13.º en adelante quedaban bloqueados.
create or replace function public.check_in_rate_limited(
  p_ip inet,
  p_max_attempts integer default 60,
  p_window_seconds integer default 120
)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_key   inet;
  v_max   integer := p_max_attempts;
  v_count integer;
begin
  if p_ip is null then
    v_key := '0.0.0.0'::inet;
    v_max := greatest(coalesce(p_max_attempts, 60), 60);
  elsif family(p_ip) = 6 then
    v_key := network(set_masklen(p_ip, 64));
  else
    v_key := host(p_ip)::inet;
  end if;

  delete from checkin_attempts
   where attempted_at < now() - interval '1 day';

  delete from checkin_attempts
   where ip = v_key
     and attempted_at < now() - (p_window_seconds || ' seconds')::interval;

  select count(*) into v_count
    from checkin_attempts
   where ip = v_key
     and attempted_at >= now() - (p_window_seconds || ' seconds')::interval;

  if v_count >= v_max then
    return true;
  end if;

  insert into checkin_attempts (ip) values (v_key);
  return false;
end;
$function$;


-- 3. Abrir o reabrir la caja también espera su turno (ver sql/47). Lo único
--    nuevo es lock_cash_day.
create or replace function public.open_cash_register(
  p_starting_cash_cents integer,
  p_notes text default null::text
)
returns cash_openings
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_today date := gym_local_date(now());
  v_row   cash_openings;
begin
  if not is_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  perform lock_cash_day(v_today);

  if exists (select 1 from cash_openings where opening_date = v_today)
     and not exists (select 1 from cash_closings where closing_date = v_today)
  then
    raise exception 'La caja de hoy ya está abierta.';
  end if;

  if exists (select 1 from cash_closings where closing_date = v_today)
     and not is_manager()
  then
    raise exception 'La caja de hoy ya está cerrada. Solo el dueño puede reabrirla.'
      using errcode = '42501';
  end if;

  if p_starting_cash_cents is null or p_starting_cash_cents < 0 then
    raise exception 'El fondo inicial no puede ser negativo.';
  end if;

  delete from cash_closings where closing_date = v_today;
  delete from cash_openings where opening_date = v_today;

  insert into cash_openings (opening_date, opened_by, starting_cash_cents, notes)
  values (v_today, auth.uid(), p_starting_cash_cents, p_notes)
  returning * into v_row;

  return v_row;
end;
$function$;


-- 4. Corregir el vencimiento de un pase viejo (pantalla desactualizada) daba
--    de baja el pase recién cobrado. Ahora avisa y no toca nada.
create or replace function public.set_membership_period_end(p_membership_id uuid, p_period_end date)
returns memberships
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_membership memberships;
  v_new        memberships;
begin
  if not is_manager() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  select * into v_membership from memberships where id = p_membership_id for update;
  if not found then
    raise exception 'El pase indicado no existe';
  end if;

  if v_membership.status = 'cancelled' then
    raise exception 'Ese pase está anulado: no se puede modificar.';
  end if;

  if p_period_end < v_membership.period_start then
    raise exception 'La fecha de vencimiento no puede ser anterior al inicio del pase (%).',
      to_char(v_membership.period_start, 'DD/MM/YYYY');
  end if;

  if v_membership.status <> 'active' and exists (
    select 1 from memberships
     where member_id = v_membership.member_id
       and status = 'active'
  ) then
    raise exception 'El socio ya tiene otro pase vigente. Recargá la página.';
  end if;

  update memberships
     set period_end = p_period_end,
         status = 'active'
   where id = p_membership_id
  returning * into v_new;

  return v_new;
end;
$function$;


-- 5. Un pase pausado que se termina antes devuelve los días de pausa que no
--    usó, igual que resume_membership. Sin esto, al anular la venta nueva el
--    pase viejo volvía con días de más.
create or replace function public.close_pause_when_membership_ends()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
declare
  v_today date := gym_local_date(now());
begin
  if new.paused_until is not null and new.paused_until > v_today then
    new.period_end := greatest(new.period_end - (new.paused_until - v_today), new.period_start);
    new.paused_until := v_today;
  end if;
  return new;
end;
$function$;

commit;

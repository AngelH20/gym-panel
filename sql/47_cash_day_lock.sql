-- ============================================================================
-- GIMNASIO - Parche: cobros y movimientos que podían quedar fuera del cierre
--
-- APLICADO el 2026-12-01. Corré esto DESPUÉS de 46_expired_lists_and_plan_end.sql.
-- Se puede correr más de una vez: "create or replace" con las mismas firmas,
-- así que se conservan los permisos que ya tienen las cinco funciones.
-- Prueba: sql/tests/47_cash_day_lock.sql (solo base de prueba).
--
-- El cierre suma y guarda el total. Si a la vez se guardaba una venta, un
-- gasto, un ingreso o una anulación, el total podía quedar sin ese cambio.
-- También pasaba con dos anulaciones a la vez en una caja cerrada (una volvía
-- a guardar el total viejo), y dos gastos a la vez podían superar el efectivo.
--
-- Ahora todas esas operaciones esperan su turno con un bloqueo por día de
-- caja, hasta que termina la anterior. Un lock de la fila de apertura no
-- alcanza: reabrir la caja la borra y crea otra.
-- Lo único que cambia en cada función es que toma ese bloqueo. Los cierres
-- ya guardados no se tocan.
-- ============================================================================

begin;

-- Interna. Se suelta sola al terminar la transacción. Quien la usa tiene que
-- llamarla antes de leer la caja.
create or replace function lock_cash_day(p_date date)
returns void
language sql
security definer
set search_path = public
as $$
  select pg_advisory_xact_lock(hashtext('caja'), p_date - date '2000-01-01')
$$;

revoke execute on function lock_cash_day(date) from public, anon, authenticated;


-- 1. close_cash_register_for (sql/32): primero el bloqueo, después la suma.
CREATE OR REPLACE FUNCTION public.close_cash_register_for(p_date date, p_counted_cash_cents integer, p_notes text)
 RETURNS cash_closings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_is_today boolean := p_date = gym_local_date(now());
  v_opening  cash_openings;
  v_t        record;
  v_expected integer;
  v_row      cash_closings;
begin
  perform lock_cash_day(p_date);

  if exists (select 1 from cash_closings where closing_date = p_date) then
    if v_is_today then
      raise exception 'La caja de hoy ya está cerrada.';
    end if;
    raise exception 'La caja del % ya está cerrada.', to_char(p_date, 'DD/MM');
  end if;

  select * into v_opening from cash_openings where opening_date = p_date;
  if not found then
    if v_is_today then
      raise exception 'Todavía no abriste la caja hoy.';
    end if;
    raise exception 'La caja del % no se abrió: no hay nada que cerrar.', to_char(p_date, 'DD/MM');
  end if;

  if p_counted_cash_cents is not null and p_counted_cash_cents < 0 then
    raise exception 'El efectivo contado no puede ser negativo.';
  end if;

  select * into v_t from cash_day_totals(p_date);

  v_expected := v_opening.starting_cash_cents + v_t.cash + v_t.income_cash - v_t.expense_cash;

  insert into cash_closings (
    closing_date, closed_by,
    starting_cash_cents, total_cash_cents, total_transfer_cents,
    income_cash_cents, income_transfer_cents, expense_cash_cents, expense_transfer_cents,
    expected_cash_cents, counted_cash_cents, difference_cents,
    payments_count, notes
  )
  values (
    p_date, auth.uid(),
    v_opening.starting_cash_cents, v_t.cash, v_t.transfer,
    v_t.income_cash, v_t.income_transfer, v_t.expense_cash, v_t.expense_transfer,
    v_expected, p_counted_cash_cents, p_counted_cash_cents - v_expected,
    v_t.cnt, p_notes
  )
  returning * into v_row;

  return v_row;
end;
$function$;


-- 2. add_cash_movement (sql/32): antes de ver si la caja está abierta y cuánto
--    efectivo hay.
CREATE OR REPLACE FUNCTION public.add_cash_movement(p_kind text, p_amount_cents integer, p_method payment_method, p_reason text)
 RETURNS cash_movements
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_today  date := gym_local_date(now());
  v_reason text := btrim(coalesce(p_reason, ''));
  v_name   text;
  v_open   cash_openings;
  v_t      record;
  v_row    cash_movements;
begin
  if not is_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  if p_kind is null or p_kind not in ('expense', 'income') then
    raise exception 'Elegí si es un gasto o un ingreso.';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'El monto tiene que ser mayor a cero.';
  end if;
  if p_amount_cents > 1000000000 then
    raise exception 'El monto es demasiado grande. Revisalo.';
  end if;
  if p_method is null then
    raise exception 'Elegí si fue en efectivo o por transferencia.';
  end if;
  if v_reason = '' then
    raise exception 'Escribí el motivo (ej: pago de la limpieza).';
  end if;
  if char_length(v_reason) > 200 then
    raise exception 'El motivo no puede pasar de 200 caracteres.';
  end if;

  perform lock_cash_day(v_today);

  select * into v_open from cash_openings where opening_date = v_today;
  if not found then
    raise exception 'Abrí la caja antes de registrar gastos o ingresos.';
  end if;
  if exists (select 1 from cash_closings where closing_date = v_today) then
    raise exception 'La caja de hoy ya está cerrada. No se pueden registrar más movimientos.';
  end if;

  -- Un gasto en efectivo sale del cajón: no puede ser más de lo que hay.
  if p_kind = 'expense' and p_method = 'cash' then
    select * into v_t from cash_day_totals(v_today);
    if p_amount_cents > v_open.starting_cash_cents + v_t.cash + v_t.income_cash - v_t.expense_cash then
      raise exception 'No hay tanto efectivo en la caja. Revisá el monto o si fue por transferencia.';
    end if;
  end if;

  select coalesce(nullif(btrim(a.full_name), ''), a.email) into v_name
  from admins a
  where a.user_id = auth.uid() or a.email = (auth.jwt() ->> 'email')
  limit 1;

  insert into cash_movements (local_date, kind, amount_cents, method, reason, created_by, created_by_name)
  values (v_today, p_kind, p_amount_cents, p_method, v_reason, auth.uid(), v_name)
  returning * into v_row;

  return v_row;
end;
$function$;


-- 3. void_cash_movement (sql/32): bloquea el día del movimiento.
CREATE OR REPLACE FUNCTION public.void_cash_movement(p_id uuid, p_reason text)
 RETURNS cash_movements
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_mov    cash_movements;
  v_name   text;
begin
  if not is_manager() then
    raise exception 'Solo el dueño puede anular gastos o ingresos.' using errcode = '42501';
  end if;

  if v_reason = '' then
    raise exception 'Escribí el motivo de la anulación.';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'El motivo no puede pasar de 500 caracteres.';
  end if;

  perform lock_cash_day(local_date) from cash_movements where id = p_id;

  select * into v_mov from cash_movements where id = p_id for update;
  if not found then
    raise exception 'El movimiento indicado no existe.';
  end if;
  if v_mov.voided_at is not null then
    raise exception 'Ese movimiento ya estaba anulado.';
  end if;

  select coalesce(nullif(btrim(a.full_name), ''), a.email) into v_name
  from admins a
  where a.user_id = auth.uid() or a.email = (auth.jwt() ->> 'email')
  limit 1;

  update cash_movements
     set voided_at      = now(),
         voided_by      = auth.uid(),
         voided_by_name = v_name,
         void_reason    = v_reason
   where id = p_id
  returning * into v_mov;

  perform recalc_cash_closing(v_mov.local_date);

  return v_mov;
end;
$function$;


-- 4. sell_membership_split (sql/44): antes de ver si la caja está abierta.
CREATE OR REPLACE FUNCTION public.sell_membership_split(p_member_id uuid, p_plan_id uuid, p_cash_cents integer DEFAULT 0, p_transfer_cents integer DEFAULT 0, p_start date DEFAULT NULL::date, p_uses_override integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_today      date := gym_local_date(now());
  v_start      date := coalesce(p_start, gym_local_date(now()));
  v_plan       plans;
  v_member     members;
  v_membership memberships;
  v_cash       integer := coalesce(p_cash_cents, 0);
  v_transfer   integer := coalesce(p_transfer_cents, 0);
  v_ids        uuid[] := '{}';
  v_id         uuid;
begin
  if not is_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if v_cash < 0 or v_transfer < 0 then
    raise exception 'Los montos cobrados no pueden ser negativos.';
  end if;
  if p_start is not null and p_start > v_today then
    raise exception 'El pase no puede arrancar en una fecha futura.';
  end if;
  if membership_end_for_plan(v_start, p_plan_id) < v_today then
    raise exception 'Con esa fecha de pago (%) el pase ya estaría vencido (el %). Revisá la fecha.',
      to_char(v_start, 'DD/MM/YYYY'), to_char(membership_end_for_plan(v_start, p_plan_id), 'DD/MM/YYYY');
  end if;
  if p_uses_override is not null and not is_manager() then
    raise exception 'Solo el dueño puede cambiar la cantidad de entradas de un pase.'
      using errcode = '42501';
  end if;
  if p_uses_override is not null and p_uses_override < 1 then
    raise exception 'El pase tiene que tener al menos una entrada.';
  end if;

  perform lock_cash_day(v_today);

  if not exists (select 1 from cash_openings where opening_date = v_today) then
    raise exception 'Abrí la caja antes de registrar cobros.';
  end if;
  if exists (select 1 from cash_closings where closing_date = v_today) then
    raise exception 'La caja de hoy ya está cerrada. No se pueden registrar más ventas.';
  end if;
  select * into v_plan from plans where id = p_plan_id;
  if not found then
    raise exception 'El plan indicado no existe';
  end if;

  select * into v_member from members where id = p_member_id for update;
  if not found then
    raise exception 'El socio no existe.';
  end if;
  if v_member.archived_at is not null then
    raise exception 'El socio está dado de baja. Reactivalo antes de cobrarle un pase.';
  end if;

  if exists (
    select 1
      from memberships ms
     where ms.member_id    = p_member_id
       and ms.status       = 'active'
       and ms.plan_id      = p_plan_id
       and ms.period_start = v_start
       and gym_local_date(ms.created_at) = v_today
       and exists (select 1 from payments p
                    where p.membership_id = ms.id
                      and p.voided_at is null)
  ) then
    raise exception 'A este socio ya se le cobró hoy el plan "%" con la misma fecha de pago. Para no cobrarlo dos veces, no se registró. Si el cobro anterior estaba mal, anulalo desde Caja y volvé a cobrar.',
      v_plan.name;
  end if;

  select * into v_membership
  from renew_membership(p_member_id, p_plan_id, p_start, p_uses_override);
  if v_cash > 0 then
    insert into payments (member_id, membership_id, plan_id, plan_name, amount_cents, method, local_date, created_by)
    values (p_member_id, v_membership.id, p_plan_id, v_plan.name, v_cash, 'cash', v_today, auth.uid())
    returning id into v_id;
    v_ids := v_ids || v_id;
  end if;
  if v_transfer > 0 then
    insert into payments (member_id, membership_id, plan_id, plan_name, amount_cents, method, local_date, created_by)
    values (p_member_id, v_membership.id, p_plan_id, v_plan.name, v_transfer, 'transfer', v_today, auth.uid())
    returning id into v_id;
    v_ids := v_ids || v_id;
  end if;
  if v_cash = 0 and v_transfer = 0 then
    insert into payments (member_id, membership_id, plan_id, plan_name, amount_cents, method, local_date, created_by)
    values (p_member_id, v_membership.id, p_plan_id, v_plan.name, 0, 'cash', v_today, auth.uid())
    returning id into v_id;
    v_ids := v_ids || v_id;
  end if;
  return jsonb_build_object('membership_id', v_membership.id, 'payment_id', v_ids[1], 'payment_ids', to_jsonb(v_ids));
end;
$function$;


-- 5. void_sale (sql/40): bloquea el día de cada cobro que va a anular.
CREATE OR REPLACE FUNCTION public.void_sale(p_payment_id uuid, p_reason text, p_cancel_membership boolean DEFAULT true)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_payment    payments;
  v_name       text;
  v_dates      date[];
  v_date       date;
  v_count      integer;
  v_today      date := gym_local_date(now());
  v_membership memberships;
  v_previous   uuid;
begin
  if not is_manager() then
    raise exception 'Solo un admin puede anular cobros.' using errcode = '42501';
  end if;

  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Escribí el motivo de la anulación.';
  end if;

  -- En orden de fecha, para que dos anulaciones no se traben entre sí.
  perform lock_cash_day(d.local_date)
    from (select distinct local_date
            from payments
           where id = p_payment_id
              or membership_id = (select membership_id from payments where id = p_payment_id)
           order by local_date) d;

  -- Bloqueo el cobro: dos anulaciones al mismo tiempo no se pisan.
  select * into v_payment from payments where id = p_payment_id for update;
  if not found then
    raise exception 'El cobro indicado no existe.';
  end if;
  if v_payment.voided_at is not null then
    raise exception 'Ese cobro ya estaba anulado.';
  end if;

  select coalesce(nullif(trim(a.full_name), ''), a.email) into v_name
  from admins a
  where a.user_id = auth.uid() or a.email = (auth.jwt() ->> 'email')
  limit 1;

  with voided as (
    update payments
       set voided_at      = now(),
           voided_by      = auth.uid(),
           voided_by_name = v_name,
           void_reason    = trim(p_reason)
     where voided_at is null
       and (id = p_payment_id
            or (v_payment.membership_id is not null
                and membership_id = v_payment.membership_id))
    returning local_date
  )
  select array_agg(distinct local_date), count(*) into v_dates, v_count from voided;

  if coalesce(v_count, 0) = 0 then
    raise exception 'Ese cobro ya estaba anulado.';
  end if;

  foreach v_date in array v_dates loop
    perform recalc_cash_closing(v_date);
  end loop;

  if p_cancel_membership and v_payment.membership_id is not null then
    select * into v_membership from memberships
     where id = v_payment.membership_id
       for update;

    if found and v_membership.status <> 'cancelled' then
      update memberships set status = 'cancelled' where id = v_membership.id;

      -- Era el pase vigente: devolverle el anterior si todavía le sirve.
      if v_membership.status = 'active' then
        select ms.id into v_previous
          from memberships ms
         where ms.member_id = v_membership.member_id
           and ms.id <> v_membership.id
           and ms.status = 'expired'
           and ms.created_at < v_membership.created_at
         order by ms.created_at desc
         limit 1
           for update;

        if v_previous is not null then
          update memberships
             set status = 'active'
           where id = v_previous
             and period_end >= v_today
             and uses_remaining > 0
             and not exists (select 1 from memberships o
                              where o.member_id = v_membership.member_id
                                and o.status = 'active');
        end if;
      end if;
    end if;
  end if;

  return v_count;
end;
$function$;

commit;

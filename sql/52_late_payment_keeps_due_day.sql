-- ============================================================================
-- GIMNASIO - Parche: pagar tarde no corre el día de vencimiento
--
-- APLICADO en la base real el 22/12/2026. Va DESPUÉS de 51_qr_and_guards.sql y
-- ANTES de publicar la app que lo muestra. Se puede correr más de una vez:
-- mismas firmas, así que se conservan los permisos. No cambia ningún pase ya
-- cargado: vale para los cobros nuevos.
-- Prueba: sql/tests/52_late_payment_keeps_due_day.sql (solo base de prueba).
--
-- Antes, cada pase vencía un mes después de la fecha de pago (sql/27): el que
-- vencía el 10 y pagaba el 15 pasaba a vencer el 15 y ganaba 5 días.
-- Ahora mantiene su día:
--   vencía el 10/12, paga el 15/12 -> vence el 10/01
--   vencía el 07/12, paga el 17/12 -> vence el 07/01
--
-- No cambia nada para: el primer pase, el que paga antes de vencer, los planes
-- por día, y el que vuelve con un mes o más de atraso (con su día viejo el
-- pase ya nacería vencido: arranca de nuevo desde la fecha de pago).
-- ============================================================================

begin;

-- Interna. Vencimiento de un pase pagado en p_start por ese socio. El anterior
-- es el último pase sin anular, sin contar los planes por día: comprar un
-- "Día" mientras debe la cuota no le cambia el vencimiento.
-- p_before: mirar solo los pases cargados antes de ese momento (para corregir
-- el plan de un pase que ya existe).
create or replace function membership_renewal_end(
  p_member_id uuid,
  p_start     date,
  p_plan_id   uuid,
  p_before    timestamptz default null
)
returns date
language sql
stable
set search_path = public
as $$
  select case
           when p.period <> 'day'
            and prev.period_end < p_start
            and membership_end_for(prev.period_end) > p_start
           then membership_end_for(prev.period_end)
           else membership_end_for_plan(p_start, p_plan_id)
         end
    from plans p
    left join lateral (
      select ms.period_end
        from memberships ms
        join plans pp on pp.id = ms.plan_id
       where ms.member_id = p_member_id
         and ms.status <> 'cancelled'
         and pp.period <> 'day'
         and (p_before is null or ms.created_at < p_before)
       order by ms.created_at desc
       limit 1
    ) prev on true
   where p.id = p_plan_id
$$;

revoke execute on function membership_renewal_end(uuid, date, uuid, timestamptz)
  from public, anon, authenticated;


-- 1. renew_membership (sql/44): el vencimiento sale de la función nueva.
CREATE OR REPLACE FUNCTION public.renew_membership(p_member_id uuid, p_plan_id uuid, p_start date DEFAULT NULL::date, p_uses_override integer DEFAULT NULL::integer)
 RETURNS memberships
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_plan  plans;
  v_start date;
  v_end   date;
  v_new   memberships;
begin
  if not is_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  select * into v_plan from plans where id = p_plan_id;
  if not found then
    raise exception 'El plan indicado no existe';
  end if;

  v_start := coalesce(p_start, gym_local_date(now()));
  v_end   := membership_renewal_end(p_member_id, v_start, p_plan_id);

  update memberships
     set status = 'expired'
   where member_id = p_member_id
     and status = 'active';

  insert into memberships (
    member_id, plan_id, period_start, period_end,
    uses_total, uses_remaining, status, created_by
  )
  values (
    p_member_id,
    p_plan_id,
    v_start,
    v_end,
    coalesce(p_uses_override, v_plan.uses_per_period),
    coalesce(p_uses_override, v_plan.uses_per_period),
    'active',
    auth.uid()
  )
  returning * into v_new;

  return v_new;
end;
$function$;


-- 2. sell_membership_split (sql/47): el control de "ya estaría vencido" también.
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
  if membership_renewal_end(p_member_id, v_start, p_plan_id) < v_today then
    raise exception 'Con esa fecha de pago (%) el pase ya estaría vencido (el %). Revisá la fecha.',
      to_char(v_start, 'DD/MM/YYYY'), to_char(membership_renewal_end(p_member_id, v_start, p_plan_id), 'DD/MM/YYYY');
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


-- 3. set_membership_plan (sql/46): al corregir el plan se recalcula con la misma
--    regla. También reconoce los pases cargados con la regla anterior.
CREATE OR REPLACE FUNCTION public.set_membership_plan(p_membership_id uuid, p_plan_id uuid, p_uses_override integer DEFAULT NULL::integer)
 RETURNS memberships
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_membership memberships;
  v_plan       plans;
  v_used       integer;
  v_total      integer;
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

  select * into v_plan from plans where id = p_plan_id;
  if not found then
    raise exception 'El plan indicado no existe';
  end if;

  v_used  := v_membership.uses_total - v_membership.uses_remaining;
  v_total := coalesce(p_uses_override, v_plan.uses_per_period);

  if v_total <= 0 then
    raise exception 'El pase tiene que tener al menos una entrada.';
  end if;

  if v_total < v_used then
    raise exception
      'El socio ya usó % entradas de este pase y el plan elegido trae %. Poné a mano una cantidad de entradas de % o más.',
      v_used, v_total, v_used;
  end if;

  update memberships
     set plan_id        = p_plan_id,
         uses_total     = v_total,
         uses_remaining = v_total - v_used,
         -- Otra fecha = hubo una pausa o la corrigieron a mano: se respeta.
         period_end     = case
                            when period_end in (
                                   membership_end_for_plan(period_start, plan_id),
                                   membership_renewal_end(member_id, period_start, plan_id, created_at))
                            then membership_renewal_end(member_id, period_start, p_plan_id, created_at)
                            else period_end
                          end
   where id = p_membership_id
  returning * into v_new;

  return v_new;
end;
$function$;

commit;

-- ============================================================================
-- GIMNASIO - Parche: pagar antes tampoco corre el día de vencimiento
--
-- APLICADO en la base real el 23/12/2026. Va DESPUÉS de
-- 52_late_payment_keeps_due_day.sql y ANTES de publicar la app que lo muestra.
-- Se puede correr más de una vez: misma firma, se conservan los permisos. No
-- cambia ningún pase ya cargado: vale para los cobros nuevos.
-- Prueba: sql/tests/52_late_payment_keeps_due_day.sql (solo base de prueba).
--
-- Con sql/52, el que vencía el 10/01 y pagaba el 08/01 pasaba a vencer el
-- 08/02 y perdía 2 días. Ahora vence el 10/02.
--
-- Arranca un mes desde el pago, como antes, si:
--   - paga con más de 15 días de anticipación, o el mismo día que empezó el
--     pase anterior: es un cambio de plan o un error, no una renovación;
--   - ya no le quedaban entradas (necesita las nuevas ya);
--   - el pase está pausado (su vencimiento todavía no es definitivo).
-- ============================================================================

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
            and membership_end_for(prev.period_end) > p_start
            and (prev.period_end < p_start
                 or (prev.period_end <= p_start + 15
                     and prev.period_start < p_start
                     and prev.uses_remaining > 0
                     and coalesce(prev.paused_until <= gym_local_date(now()), true)))
           then membership_end_for(prev.period_end)
           else membership_end_for_plan(p_start, p_plan_id)
         end
    from plans p
    left join lateral (
      select ms.period_start, ms.period_end, ms.uses_remaining, ms.paused_until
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

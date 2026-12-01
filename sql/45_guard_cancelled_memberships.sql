-- ============================================================================
-- GIMNASIO - Parche: un pase anulado no se puede corregir ni reactivar
--
-- APLICADO el 2026-12-01. Corré esto DESPUÉS de 44_day_plan_same_day.sql.
-- Se puede correr más de una vez: "create or replace" con la misma firma, así
-- que se conservan los permisos que ya tienen las dos funciones.
--
-- El problema: al anular una venta, su pase queda 'cancelled' y puede volver
-- el anterior (sql/40). set_membership_period_end() aceptaba el anulado: lo
-- volvía a activar y vencía el que el socio sí pagó.
--
-- Qué cambia en set_membership_period_end() (versión de sql/18) y
-- set_membership_plan() (versión de sql/19):
--   1) Rechazan los pases 'cancelled'.
--   2) Leen el pase con "for update", para que no lo puedan anular entre el
--      chequeo y el cambio.
-- ============================================================================

begin;

create or replace function set_membership_period_end(
  p_membership_id uuid,
  p_period_end    date
)
returns memberships
language plpgsql
security definer
set search_path = public
as $$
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

  if v_membership.status <> 'active' then
    update memberships
       set status = 'expired'
     where member_id = v_membership.member_id
       and status = 'active'
       and id <> p_membership_id;
  end if;

  update memberships
     set period_end = p_period_end,
         status = 'active'
   where id = p_membership_id
  returning * into v_new;

  return v_new;
end;
$$;

create or replace function set_membership_plan(
  p_membership_id uuid,
  p_plan_id       uuid,
  p_uses_override integer default null
)
returns memberships
language plpgsql
security definer
set search_path = public
as $$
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
         uses_remaining = v_total - v_used
   where id = p_membership_id
  returning * into v_new;

  return v_new;
end;
$$;

commit;

-- ============================================================================
-- Probalo (dentro de begin; ... rollback;, con sesión de dueño):
--   * Anular una venta dando de baja el pase y llamar a las dos funciones con
--     ese pase: "Ese pase está anulado", y el pase recuperado sigue 'active'.
--   * Con un pase 'active' o 'expired': las dos funcionan como antes.
-- ============================================================================

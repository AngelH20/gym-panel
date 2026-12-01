-- ============================================================================
-- GIMNASIO - Parche: vencidos que desaparecían de las listas de cobro, y
-- vencimiento al corregir el plan
--
-- APLICADO el 2026-12-01. Corré esto DESPUÉS de 45_guard_cancelled_memberships.sql.
-- Se puede correr más de una vez: "create or replace" con la misma firma, así
-- que se conservan los permisos que ya tienen las dos funciones.
-- Prueba: sql/tests/46_expired_lists_and_plan_end.sql (solo base de prueba).
--
-- 1) perform_check_in_by_dni() (versión de sql/33): ya no pasa el pase a
--    'expired' al usar la última entrada ni al rechazar uno vencido.
--    member_overview solo mira pases 'active' y calcula ella misma si venció
--    o se agotó: con el cambio de estado, el socio pasaba a "Sin pase" y
--    salía de "Vencidos" justo cuando había que cobrarle. El check-in sigue
--    rechazando los dos casos (EXPIRED y NO_USES_LEFT).
--    Los pases que ya quedaron 'expired' no se tocan.
--    Además, el control de doble cobro (sql/41) ahora también frena vender
--    el mismo plan dos veces en el día si el primero ya se usó. Volver a
--    entrar ese día no descuenta otra entrada.
--
-- 2) set_membership_plan() (versión de sql/45): el vencimiento se recalcula
--    para el plan nuevo si era el que le daba el plan anterior. Antes, un
--    "Día" corregido a mensual vencía igual ese día (desde sql/44).
-- ============================================================================

begin;

create or replace function perform_check_in_by_dni(
  p_dni        text,
  p_source     checkin_source default 'qr'::checkin_source,
  p_user_agent text default null::text,
  p_qr_token   text default null::text,
  p_client_ip  inet default null::inet
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member       members;
  v_membership   memberships;
  v_plan         plans;
  v_today        date;
  v_now          timestamptz := now();
  v_mode         text;
  v_cooldown     integer;
  v_last_at      timestamptz;
  v_checkin_id   uuid;
  v_charged_row  check_ins;
  v_visits       integer;
  v_message      text;
  v_is_birthday  boolean;
  v_paused_until date;
  v_dni          text := regexp_replace(coalesce(p_dni, ''), '\D', '', 'g');
begin
  if check_in_rate_limited(p_client_ip) then
    return jsonb_build_object('ok', false, 'code', 'RATE_LIMITED',
      'message', 'Demasiados intentos seguidos desde este dispositivo. Esperá un minuto y probá de nuevo.');
  end if;

  v_today := gym_local_date(v_now);

  select value #>> '{}' into v_mode from settings where key = 'access_mode';
  if coalesce(v_mode, 'off') <> 'off' and not verify_qr_token(p_qr_token) then
    return jsonb_build_object('ok', false, 'code', 'BAD_QR',
      'message', 'Este QR ya no es válido. Volvé a escanear el que está en el mostrador.');
  end if;

  if v_dni = '' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_DNI',
      'message', 'Ingresá tu DNI para poder entrar.');
  end if;

  select * into v_member from members where dni = v_dni;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'INVALID_DNI',
      'message', 'No encontramos ese DNI. Pasá por el mostrador para que te lo carguen.');
  end if;

  v_is_birthday := v_member.birth_date is not null
    and extract(month from v_member.birth_date) = extract(month from v_today)
    and extract(day from v_member.birth_date) = extract(day from v_today);

  if v_member.status = 'suspended' then
    return jsonb_build_object('ok', false, 'code', 'SUSPENDED',
      'member_name', v_member.full_name,
      'message', 'Tu cuenta está suspendida. Acercate al mostrador.');
  end if;

  -- Pase pausado: no entra, ni siquiera como reingreso del día.
  select ms.paused_until into v_paused_until
  from memberships ms
  where ms.member_id = v_member.id
    and ms.status = 'active'
    and ms.paused_until > v_today
  limit 1;

  if v_paused_until is not null then
    return jsonb_build_object('ok', false, 'code', 'PAUSED',
      'member_name', v_member.full_name, 'photo_url', v_member.photo_url,
      'paused_until', v_paused_until,
      'message', 'Tu pase está pausado hasta el ' || to_char(v_paused_until, 'DD/MM') ||
                 '. Si volviste antes, avisá en el mostrador.');
  end if;

  select * into v_charged_row from check_ins
  where member_id = v_member.id and local_date = v_today and charged limit 1;

  if found then
    select max(checked_in_at) into v_last_at
    from check_ins where member_id = v_member.id and local_date = v_today;

    if v_last_at is not null and v_now - v_last_at < interval '20 seconds' then
      select count(*) into v_visits
      from check_ins where member_id = v_member.id and local_date = v_today;
      return jsonb_build_object('ok', true, 'code', 'ALREADY_CHECKED_IN',
        'member_name', v_member.full_name, 'photo_url', v_member.photo_url,
        'visits_today', v_visits, 'checked_in_at', v_last_at, 'is_birthday', v_is_birthday,
        'message', 'Ya registramos tu entrada. No te descontamos otro uso.');
    end if;

    insert into check_ins (member_id, membership_id, checked_in_at, local_date, source, user_agent, charged)
    values (v_member.id, v_charged_row.membership_id, v_now, v_today, p_source, p_user_agent, false)
    returning id into v_checkin_id;

    select count(*) into v_visits
    from check_ins where member_id = v_member.id and local_date = v_today;

    v_message := 'Bienvenido/a de nuevo, ' || split_part(v_member.full_name, ' ', 1) ||
                 '. Esta es tu entrada n.º ' || v_visits || ' de hoy. No te descontamos otro uso.';
    if v_is_birthday then
      v_message := '🎉 ¡Feliz cumpleaños, ' || split_part(v_member.full_name, ' ', 1) || '! ' || v_message;
    end if;

    return jsonb_build_object('ok', true, 'code', 'ALREADY_CHECKED_IN',
      'member_name', v_member.full_name, 'photo_url', v_member.photo_url,
      'visits_today', v_visits, 'checked_in_at', v_now, 'is_birthday', v_is_birthday,
      'message', v_message);
  end if;

  select * into v_membership from memberships
  where member_id = v_member.id and status = 'active' for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NO_MEMBERSHIP',
      'member_name', v_member.full_name,
      'message', 'No tenés un pase activo. Pasá por el mostrador para activarlo.');
  end if;

  select * into v_plan from plans where id = v_membership.plan_id;

  if v_membership.period_end < v_today then
    return jsonb_build_object('ok', false, 'code', 'EXPIRED',
      'member_name', v_member.full_name, 'period_end', v_membership.period_end,
      'message', 'Tu pase venció el ' || to_char(v_membership.period_end, 'DD/MM/YYYY') ||
                 '. Renovalo en el mostrador.');
  end if;

  if v_membership.uses_remaining <= 0 then
    return jsonb_build_object('ok', false, 'code', 'NO_USES_LEFT',
      'member_name', v_member.full_name,
      'message', 'Ya usaste las ' || v_membership.uses_total ||
                 ' entradas de tu pase. Renovalo para seguir entrenando.');
  end if;

  select coalesce((value #>> '{}')::integer, 0) into v_cooldown
  from settings where key = 'checkin_cooldown_minutes';

  if coalesce(v_cooldown, 0) > 0 then
    select max(checked_in_at) into v_last_at from check_ins
    where member_id = v_member.id
      and checked_in_at > v_now - (v_cooldown || ' minutes')::interval;
    if v_last_at is not null then
      return jsonb_build_object('ok', false, 'code', 'COOLDOWN',
        'member_name', v_member.full_name,
        'message', 'Registramos una entrada tuya hace muy poco. Esperá unos minutos.');
    end if;
  end if;

  insert into check_ins (member_id, membership_id, checked_in_at, local_date, source, user_agent, charged)
  values (v_member.id, v_membership.id, v_now, v_today, p_source, p_user_agent, true)
  returning id into v_checkin_id;

  update memberships set uses_remaining = uses_remaining - 1
   where id = v_membership.id
  returning * into v_membership;

  v_message := coalesce(
    nullif(trim(v_member.welcome_message), ''),
    '¡Bienvenido/a, ' || split_part(v_member.full_name, ' ', 1) ||
      '! Te quedan ' || v_membership.uses_remaining || ' entradas.'
  );
  if v_is_birthday then
    v_message := '🎉 ¡Feliz cumpleaños, ' || split_part(v_member.full_name, ' ', 1) || '! ' || v_message;
  end if;

  return jsonb_build_object('ok', true, 'code', 'CHECKED_IN',
    'check_in_id', v_checkin_id, 'member_name', v_member.full_name,
    'photo_url', v_member.photo_url, 'plan_name', v_plan.name,
    'uses_remaining', v_membership.uses_remaining, 'uses_total', v_membership.uses_total,
    'period_end', v_membership.period_end, 'visits_today', 1,
    'checked_in_at', v_now, 'is_birthday', v_is_birthday, 'message', v_message);

exception
  when unique_violation then
    return jsonb_build_object('ok', true, 'code', 'ALREADY_CHECKED_IN',
      'message', 'Tu entrada de hoy ya estaba registrada. No te descontamos otro uso.');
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
         uses_remaining = v_total - v_used,
         -- Otra fecha = hubo una pausa o la corrigieron a mano: se respeta.
         period_end     = case
                            when period_end = membership_end_for_plan(period_start, plan_id)
                            then membership_end_for_plan(period_start, p_plan_id)
                            else period_end
                          end
   where id = p_membership_id
  returning * into v_new;

  return v_new;
end;
$$;

commit;

-- Prueba de sql/46. SOLO en una base de prueba con todos los scripts aplicados.
-- Corre como postgres y deshace todo (rollback). Si algo falla, da error.

begin;

do $$
declare
  v_today   date := gym_local_date(now());
  v_day     uuid;
  v_month   uuid;
  v_member  uuid;
  v_pass    uuid;
  v_row     memberships;
  v_result  jsonb;
  v_status  text;
begin
  if exists (select 1 from payments) then
    raise exception 'Esta base tiene cobros: corré la prueba solo en una base de prueba.';
  end if;

  -- Sin "sub": auth.uid() queda null y el rol sale del email.
  insert into admins (email, role) values ('prueba46@ejemplo.invalid', 'dueno');
  perform set_config('request.jwt.claims', '{"email":"prueba46@ejemplo.invalid"}', true);
  update settings set value = '"off"'::jsonb where key = 'access_mode';

  insert into plans (name, uses_per_period, period, period_days)
  values ('Prueba día', 1, 'day', 1) returning id into v_day;
  insert into plans (name, uses_per_period, period, period_days)
  values ('Prueba mes', 12, 'month', 30) returning id into v_month;

  -- 1) Última entrada: el socio queda "sin entradas", no "sin pase".
  insert into members (full_name, dni) values ('Prueba Uno', '99000001') returning id into v_member;
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining)
  values (v_member, v_day, v_today, v_today, 1, 1) returning id into v_pass;

  v_result := perform_check_in_by_dni('99000001');
  assert v_result ->> 'code' = 'CHECKED_IN', v_result::text;
  select effective_status into v_status from member_overview where id = v_member;
  assert v_status = 'exhausted', 'última entrada: ' || v_status;

  -- 2) Ese "Día", ya usado, se corrige a mensual: vence en un mes y sirve.
  v_row := set_membership_plan(v_pass, v_month);
  assert v_row.period_end = membership_end_for(v_today), 'día a mes: ' || v_row.period_end;
  assert v_row.uses_remaining = 11, 'entradas: ' || v_row.uses_remaining;
  select effective_status into v_status from member_overview where id = v_member;
  assert v_status = 'active', 'día a mes: ' || v_status;

  -- 3) Y de vuelta a "Día": vence el mismo día.
  v_row := set_membership_plan(v_pass, v_day);
  assert v_row.period_end = v_today, 'mes a día: ' || v_row.period_end;

  -- 4) Intenta entrar con el pase vencido: se rechaza y sigue como "vencido".
  insert into members (full_name, dni) values ('Prueba Dos', '99000002') returning id into v_member;
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining)
  values (v_member, v_month, v_today - 40, v_today - 1, 12, 5);

  v_result := perform_check_in_by_dni('99000002');
  assert v_result ->> 'code' = 'EXPIRED', v_result::text;
  select effective_status into v_status from member_overview where id = v_member;
  assert v_status = 'expired', 'vencido: ' || v_status;

  -- 5) Sin entradas desde otro día: se rechaza y sigue como "sin entradas".
  insert into members (full_name, dni) values ('Prueba Tres', '99000003') returning id into v_member;
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining)
  values (v_member, v_month, v_today - 5, v_today + 20, 12, 0);

  v_result := perform_check_in_by_dni('99000003');
  assert v_result ->> 'code' = 'NO_USES_LEFT', v_result::text;
  select effective_status into v_status from member_overview where id = v_member;
  assert v_status = 'exhausted', 'sin entradas: ' || v_status;

  -- 6) Fecha cambiada por una pausa o a mano: corregir el plan la respeta.
  insert into members (full_name, dni) values ('Prueba Cuatro', '99000004') returning id into v_member;
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining)
  values (v_member, v_month, v_today, membership_end_for(v_today) + 5, 12, 12) returning id into v_pass;

  v_row := set_membership_plan(v_pass, v_day);
  assert v_row.period_end = membership_end_for(v_today) + 5, 'fecha corregida: ' || v_row.period_end;

  raise notice 'sql/46: los 6 casos dieron bien';
end;
$$;

rollback;

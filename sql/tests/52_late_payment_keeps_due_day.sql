-- Prueba de sql/52 y sql/53. SOLO en una base de prueba con todos los scripts aplicados.
-- Corre como postgres y deshace todo (rollback). Si algo falla, da error.

begin;

do $$
declare
  v_today  date := gym_local_date(now());
  v_day    uuid;
  v_month  uuid;
  v_member uuid;
  v_pass   uuid;
  v_sale   jsonb;
  v_end    date;
  v_row    memberships;
begin
  if exists (select 1 from payments) then
    raise exception 'Esta base tiene cobros: corré la prueba solo en una base de prueba.';
  end if;

  insert into admins (email, role) values ('prueba52@ejemplo.invalid', 'dueno');
  perform set_config('request.jwt.claims', '{"email":"prueba52@ejemplo.invalid"}', true);
  insert into cash_openings (opening_date, starting_cash_cents) values (v_today, 0) on conflict do nothing;

  insert into plans (name, uses_per_period, period, period_days)
  values ('Prueba día', 1, 'day', 1) returning id into v_day;
  insert into plans (name, uses_per_period, period, period_days)
  values ('Prueba mes', 12, 'month', 30) returning id into v_month;
  insert into members (full_name, dni) values ('Prueba Tarde', '99000011') returning id into v_member;

  -- 1) Sin pase anterior: un mes desde el pago.
  assert membership_renewal_end(v_member, '2026-12-15', v_month) = '2027-01-15', 'primer pase';

  -- 2) Vencía el 10: cuánto dura según cuándo paga.
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining, created_at)
  values (v_member, v_month, '2026-11-10', '2026-12-10', 12, 3, now() - interval '3 days') returning id into v_pass;
  assert membership_renewal_end(v_member, '2026-12-15', v_month) = '2027-01-10', 'paga el 15';
  assert membership_renewal_end(v_member, '2026-12-10', v_month) = '2027-01-10', 'paga el día que vence';
  assert membership_renewal_end(v_member, '2026-12-08', v_month) = '2027-01-10', 'paga antes';
  assert membership_renewal_end(v_member, '2026-11-25', v_month) = '2027-01-10', 'paga 15 días antes';
  assert membership_renewal_end(v_member, '2026-11-24', v_month) = '2026-12-24', 'paga 16 días antes';
  assert membership_renewal_end(v_member, '2026-12-08', v_day) = '2026-12-08', 'plan por día antes de vencer';
  assert membership_renewal_end(v_member, '2027-01-09', v_month) = '2027-01-10', 'último día de atraso';
  assert membership_renewal_end(v_member, '2027-01-10', v_month) = '2027-02-10', 'un mes de atraso: arranca de nuevo';
  assert membership_renewal_end(v_member, '2026-12-15', v_day) = '2026-12-15', 'plan por día';

  -- 3) Vencía el 7 y pagó el 17.
  update memberships set period_end = '2026-12-07' where id = v_pass;
  assert membership_renewal_end(v_member, '2026-12-17', v_month) = '2027-01-07', 'vencía el 7';

  -- 3b) Paga antes, pero no es una renovación pareja: un mes desde el pago.
  update memberships set period_end = '2026-12-10', uses_remaining = 0 where id = v_pass;
  assert membership_renewal_end(v_member, '2026-12-08', v_month) = '2027-01-08', 'antes y sin entradas';
  assert membership_renewal_end(v_member, '2026-12-15', v_month) = '2027-01-10', 'tarde y sin entradas';
  update memberships set uses_remaining = 3, period_start = '2026-12-08' where id = v_pass;
  assert membership_renewal_end(v_member, '2026-12-08', v_month) = '2027-01-08', 'el día que empezó el anterior';
  update memberships set period_start = '2026-11-10', paused_until = v_today + 5 where id = v_pass;
  assert membership_renewal_end(v_member, '2026-12-08', v_month) = '2027-01-08', 'pausado';
  update memberships set paused_until = null where id = v_pass;

  -- 4) Cobro real con 5 días de atraso, después de comprar un "Día" suelto.
  update memberships set period_start = v_today - 35, period_end = v_today - 5 where id = v_pass;
  perform sell_membership_split(v_member, v_day, 100, 0);
  update memberships set created_at = now() - interval '1 day' where member_id = v_member and plan_id = v_day;
  v_sale := sell_membership_split(v_member, v_month, 100, 0);
  v_pass := (v_sale ->> 'membership_id')::uuid;
  select period_end into v_end from memberships where id = v_pass;
  assert v_end = membership_end_for(v_today - 5), 'cobro atrasado: ' || v_end;

  -- 5) Corregir el plan de ese pase: a "Día" vence hoy y de vuelta a mensual
  --    recupera su día.
  v_row := set_membership_plan(v_pass, v_day);
  assert v_row.period_end = v_today, 'mes a día: ' || v_row.period_end;
  v_row := set_membership_plan(v_pass, v_month);
  assert v_row.period_end = membership_end_for(v_today - 5), 'día a mes: ' || v_row.period_end;

  -- 6) Si se anula ese cobro y se vuelve a cobrar, da lo mismo.
  perform void_sale((v_sale ->> 'payment_id')::uuid, 'Prueba', true);
  v_sale := sell_membership_split(v_member, v_month, 100, 0);
  select period_end into v_end from memberships where id = (v_sale ->> 'membership_id')::uuid;
  assert v_end = membership_end_for(v_today - 5), 'después de anular: ' || v_end;

  -- 6b) Cobro real 5 días antes de vencer, corregir su plan y anularlo.
  insert into members (full_name, dni) values ('Prueba Antes', '99000013') returning id into v_member;
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining, created_at)
  values (v_member, v_month, v_today - 25, v_today + 5, 12, 3, now() - interval '1 day') returning id into v_pass;
  v_sale := sell_membership_split(v_member, v_month, 100, 0);
  select * into v_row from memberships where id = (v_sale ->> 'membership_id')::uuid;
  assert v_row.period_end = membership_end_for(v_today + 5) and v_row.uses_remaining = 12, 'cobro adelantado: ' || v_row.period_end;
  perform set_membership_plan(v_row.id, v_day);
  v_row := set_membership_plan(v_row.id, v_month);
  assert v_row.period_end = membership_end_for(v_today + 5), 'adelantado, día a mes: ' || v_row.period_end;
  perform void_sale((v_sale ->> 'payment_id')::uuid, 'Prueba', true);
  select * into v_row from memberships where id = v_pass;
  assert v_row.status = 'active' and v_row.period_end = v_today + 5, 'anulado: vuelve el pase anterior';

  -- 7) Un pago viejo que ya daría vencido se rechaza, también con el día viejo.
  begin
    insert into members (full_name, dni) values ('Prueba Vieja', '99000012') returning id into v_member;
    insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining)
    values (v_member, v_month, v_today - 65, v_today - 35, 12, 3);
    perform sell_membership_split(v_member, v_month, 100, 0, v_today - 20);
    raise exception 'tenía que rechazarlo';
  exception when others then
    assert sqlerrm like '%ya estaría vencido%', sqlerrm;
  end;

  raise notice 'sql/52 y 53: todos los casos dieron bien';
end;
$$;

rollback;

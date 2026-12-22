-- Prueba de sql/51. SOLO en una base de prueba con todos los scripts aplicados.
-- Corre como postgres y deshace todo (rollback). Si algo falla, da error.

begin;

do $$
declare
  v_today  date := gym_local_date(now());
  v_plan   uuid;
  v_member uuid;
  v_old    uuid;
  v_new    uuid;
  v_sale   uuid;
  v_row    memberships;
  v_error  text;
begin
  if exists (select 1 from payments) then
    raise exception 'Esta base tiene cobros: corré la prueba solo en una base de prueba.';
  end if;

  insert into admins (email, role) values ('prueba51@ejemplo.invalid', 'dueno');
  perform set_config('request.jwt.claims', '{"email":"prueba51@ejemplo.invalid"}', true);

  -- 1) El QR anterior sirve en cualquier segundo; el de dos ventanas atrás, no.
  assert (select value from settings where key = 'qr_grace_seconds') = '59'::jsonb, 'gracia';
  assert verify_qr_token(private.qr_token_for_window(-1)), 'el QR anterior tiene que servir';
  assert not verify_qr_token(private.qr_token_for_window(-2)), 'el de hace dos ventanas no';

  -- 2) 60 intentos desde la misma conexión; el 61.º no.
  for i in 1..60 loop
    assert not check_in_rate_limited('203.0.113.51'), 'bloqueó el intento ' || i;
  end loop;
  assert check_in_rate_limited('203.0.113.51'), 'el intento 61 tenía que quedar bloqueado';
  assert not check_in_rate_limited('203.0.113.52'), 'otra conexión no se bloquea';

  -- 3) Un pase viejo no puede dar de baja al vigente.
  perform open_cash_register(0);
  insert into plans (name, uses_per_period, period, period_days)
  values ('Prueba 51', 12, 'month', 30) returning id into v_plan;
  insert into members (full_name, dni) values ('Prueba 51', '99000051') returning id into v_member;
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining, status)
  values (v_member, v_plan, v_today - 40, v_today - 10, 12, 5, 'expired') returning id into v_old;
  -- created_at a mano: acá adentro now() no avanza y la anulación busca el anterior.
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining, created_at)
  values (v_member, v_plan, v_today, v_today + 20, 12, 12, now() - interval '1 hour') returning id into v_new;

  begin
    perform set_membership_period_end(v_old, v_today + 5);
  exception when raise_exception then
    v_error := sqlerrm;
  end;
  assert v_error like 'El socio ya tiene otro pase vigente%', coalesce(v_error, 'no avisó');
  assert (select status from memberships where id = v_new) = 'active', 'dio de baja el vigente';

  -- 4) Pausado 10 días, se vende otro y se anula: vuelve con su fecha original.
  perform pause_membership(v_new, v_today + 10, null);
  v_sale := (sell_membership_split(v_member, v_plan, 100000, 0) ->> 'payment_id')::uuid;
  perform void_sale(v_sale, 'Prueba', true);
  select * into v_row from memberships where id = v_new;
  assert v_row.status = 'active' and v_row.period_end = v_today + 20,
    'días de más: ' || v_row.status || ' ' || v_row.period_end;

  raise notice 'sql/51: todo dio bien';
end;
$$;

rollback;

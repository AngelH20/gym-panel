-- Datos inventados para la base de prueba local. Los carga npm run db:prueba,
-- después de crear las cuentas: cobra y anula con la de dueño.

begin;

do $$
declare
  v_today  date := gym_local_date(now());
  v_dueno  admins;
  v_dia    uuid;
  v_mes    uuid;
  v_viejo  uuid;
  v_member uuid;
  v_pass   uuid;
  v_sale   jsonb;
begin
  if exists (select 1 from members) then
    raise exception 'Esta base ya tiene socios: los datos de prueba van en una vacía.';
  end if;

  select * into strict v_dueno from admins where email = 'dueno@prueba.local';
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_dueno.user_id, 'email', v_dueno.email)::text, true);

  -- Sin QR, para poder probar el check-in entrando directo a /c.
  update settings set value = '"off"'::jsonb where key = 'access_mode';
  perform open_cash_register(5000000);

  insert into plans (name, uses_per_period, period, period_days, price_cash_cents, price_transfer_cents, sort_order)
  values ('Día', 1, 'day', 1, 500000, 550000, 1) returning id into v_dia;
  insert into plans (name, uses_per_period, period, period_days, price_cash_cents, price_transfer_cents, sort_order)
  values ('Pase 3x semana', 12, 'month', 30, 2600000, 2800000, 2) returning id into v_mes;
  insert into plans (name, uses_per_period, period, period_days, price_cash_cents, is_active, sort_order)
  values ('Plan viejo (no disponible)', 8, 'month', 30, 2000000, false, 9) returning id into v_viejo;

  insert into members (full_name, dni, phone, notes)
  values ('Ana Vigente', '90000001', '11 5555-0101', 'Nota de prueba: lesión de rodilla') returning id into v_member;
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining)
  values (v_member, v_mes, v_today - 10, v_today + 20, 12, 8);

  insert into members (full_name, dni) values ('Beto Última Entrada', '90000002') returning id into v_member;
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining)
  values (v_member, v_mes, v_today - 10, v_today + 20, 12, 1);

  insert into members (full_name, dni) values ('Carla Vencida', '90000003') returning id into v_member;
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining)
  values (v_member, v_mes, v_today - 35, v_today - 5, 12, 4);

  insert into members (full_name, dni) values ('Dani Sin Entradas', '90000004') returning id into v_member;
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining)
  values (v_member, v_mes, v_today - 10, v_today + 20, 12, 0);

  insert into members (full_name, dni, status) values ('Eva Suspendida', '90000005', 'suspended') returning id into v_member;
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining)
  values (v_member, v_mes, v_today - 10, v_today + 20, 12, 8);

  insert into members (full_name, dni) values ('Fede Sin Pase', '90000006');

  insert into members (full_name, dni) values ('Gabi Plan Viejo', '90000007') returning id into v_member;
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining)
  values (v_member, v_viejo, v_today - 35, v_today - 5, 8, 2);

  -- Venta anulada: el "Día" queda anulado y vuelve el pase anterior.
  insert into members (full_name, dni) values ('Hugo Venta Anulada', '90000008') returning id into v_member;
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining, created_at)
  values (v_member, v_mes, v_today - 10, v_today + 20, 12, 6, now() - interval '10 days');
  v_sale := sell_membership_split(v_member, v_dia, 500000, 0);
  perform void_sale((v_sale ->> 'payment_id')::uuid, 'Prueba: venta por error', true);

  insert into members (full_name, dni) values ('Inés Pausada', '90000009') returning id into v_member;
  insert into memberships (member_id, plan_id, period_start, period_end, uses_total, uses_remaining)
  values (v_member, v_mes, v_today - 10, v_today + 20, 12, 7) returning id into v_pass;
  perform pause_membership(v_pass, v_today + 7, 'Prueba: viaje');
end;
$$;

commit;

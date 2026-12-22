-- Prueba de sql/47. SOLO en una base de prueba con todos los scripts aplicados.
-- Corre como postgres y deshace todo (rollback). Si algo falla, da error.
--
-- Con una sola conexión no se puede simular el choque: revisa que cada
-- operación tome el bloqueo del día y que el cierre dé el total correcto.

begin;

-- Cuántos bloqueos de caja de hoy tiene esta conexión.
create function pg_temp.bloqueos() returns bigint language sql as $$
  select count(*) from pg_locks
   where locktype = 'advisory' and pid = pg_backend_pid() and granted
     and classid = (hashtext('caja')::bigint & 4294967295)::oid
     and objid = (gym_local_date(now()) - date '2000-01-01')::oid
     and objsubid = 2
$$;

do $$
declare
  v_plan    uuid;
  v_member  uuid;
  v_sale    uuid;
  v_income  uuid;
  v_op      text;
  v_locks   bigint;
  v_closing cash_closings;
begin
  if exists (select 1 from payments) then
    raise exception 'Esta base tiene cobros: corré la prueba solo en una base de prueba.';
  end if;

  -- Sin "sub": auth.uid() queda null y el rol sale del email.
  insert into admins (email, role) values ('prueba47@ejemplo.invalid', 'dueno');
  perform set_config('request.jwt.claims', '{"email":"prueba47@ejemplo.invalid"}', true);
  -- A mano: open_cash_register dejaría tomado el bloqueo que se cuenta abajo.
  insert into cash_openings (opening_date, starting_cash_cents)
  values (gym_local_date(now()), 1000000);
  insert into plans (name, uses_per_period, period, period_days)
  values ('Prueba 47', 12, 'month', 30) returning id into v_plan;
  insert into members (full_name, dni) values ('Prueba 47', '99000047') returning id into v_member;

  -- Cada operación va en un bloque que se deshace: eso también suelta el
  -- bloqueo, así que el de una no tapa que falte el de la siguiente.
  foreach v_op in array array['abrir', 'venta', 'gasto', 'anular venta', 'anular ingreso', 'cierre'] loop
    begin
      if v_op = 'abrir' then
        delete from cash_openings;
        perform open_cash_register(1000000);
      elsif v_op = 'venta' then
        perform sell_membership_split(v_member, v_plan, 100000, 0);
      elsif v_op = 'gasto' then
        perform add_cash_movement('expense', 100000, 'cash', 'Prueba');
      elsif v_op = 'anular venta' then
        -- Se cargan a mano para que el único bloqueo sea el de la anulación.
        insert into payments (member_id, plan_id, plan_name, amount_cents, method, local_date)
        values (v_member, v_plan, 'Prueba 47', 100000, 'cash', gym_local_date(now())) returning id into v_sale;
        perform void_sale(v_sale, 'Prueba', true);
      elsif v_op = 'anular ingreso' then
        insert into cash_movements (kind, amount_cents, reason)
        values ('income', 100000, 'Prueba') returning id into v_income;
        perform void_cash_movement(v_income, 'Prueba');
      else
        perform close_cash_register(1000000);
      end if;
      v_locks := pg_temp.bloqueos();
      raise exception using errcode = 'P0047';
    exception when sqlstate 'P0047' then
      assert v_locks = 1, v_op || ': no tomó el bloqueo de la caja';
      assert pg_temp.bloqueos() = 0, v_op || ': el bloqueo no se soltó al deshacer';
    end;
  end loop;

  -- Un día completo: 10.000 + 5.000 + 2.000 - 1.000, y después se anula la venta.
  v_sale := (sell_membership_split(v_member, v_plan, 500000, 0) ->> 'payment_id')::uuid;
  perform add_cash_movement('income', 200000, 'cash', 'Prueba');
  perform add_cash_movement('expense', 100000, 'cash', 'Prueba');
  v_closing := close_cash_register(1600000);
  assert v_closing.expected_cash_cents = 1600000 and v_closing.difference_cents = 0, v_closing::text;

  perform void_sale(v_sale, 'Prueba', true);
  select * into v_closing from cash_closings where closing_date = gym_local_date(now());
  assert v_closing.expected_cash_cents = 1100000 and v_closing.payments_count = 0, v_closing::text;

  assert not has_function_privilege('authenticated', 'lock_cash_day(date)', 'execute'),
    'lock_cash_day tiene que ser interna';

  raise notice 'sql/47: todo dio bien';
end;
$$;

rollback;

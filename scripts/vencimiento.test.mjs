// node --test scripts/vencimiento.test.mjs
// La misma regla que sql/tests/52 (con sql/53): lo que muestra la ficha es lo que guarda la base.
import test from "node:test";
import assert from "node:assert/strict";
import { projectedEndForPlan } from "../lib/labels.ts";

const month = { period: "month", period_days: 30 };
const day = { period: "day", period_days: 1 };

for (const [name, start, plan, end, expected, other] of [
  ["vence el 10 y paga el 15", "2026-12-15", month, "2026-12-10", "2027-01-10"],
  ["vence el 7 y paga el 17", "2026-12-17", month, "2026-12-07", "2027-01-07"],
  ["paga el mismo día que vence", "2026-12-10", month, "2026-12-10", "2027-01-10"],
  ["vence el 10 y paga el 8", "2026-12-08", month, "2026-12-10", "2027-01-10"],
  ["paga 15 días antes", "2026-11-25", month, "2026-12-10", "2027-01-10"],
  ["paga 16 días antes: un mes desde el pago", "2026-11-24", month, "2026-12-10", "2026-12-24"],
  ["paga antes sin entradas o pausado", "2026-12-08", month, "2026-12-10", "2027-01-08", { usable: false }],
  ["el mismo día que empezó el anterior", "2026-12-08", month, "2026-12-10", "2027-01-08", { start: "2026-12-08" }],
  ["paga tarde sin entradas: mantiene su día", "2026-12-15", month, "2026-12-10", "2027-01-10", { usable: false }],
  ["un mes justo de atraso: arranca de nuevo", "2027-01-10", month, "2026-12-10", "2027-02-10"],
  ["vence el 31 y el mes siguiente es más corto", "2027-02-05", month, "2027-01-31", "2027-02-28"],
  ["plan por día", "2026-12-15", day, "2026-12-10", "2026-12-15"],
  ["primer pase", "2026-12-15", month, null, "2027-01-15"],
]) {
  const previous = end && { start: "2026-11-10", end, usable: true, ...other };
  test(name, () => assert.equal(projectedEndForPlan(start, plan, previous), expected));
}

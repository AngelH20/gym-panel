// node --test scripts/vencimiento.test.mjs
// La misma regla que sql/tests/52: lo que muestra la ficha es lo que guarda la base.
import test from "node:test";
import assert from "node:assert/strict";
import { projectedEndForPlan } from "../lib/labels.ts";

const month = { period: "month", period_days: 30 };
const day = { period: "day", period_days: 1 };

for (const [name, start, plan, previousEnd, expected] of [
  ["vence el 10 y paga el 15", "2026-12-15", month, "2026-12-10", "2027-01-10"],
  ["vence el 7 y paga el 17", "2026-12-17", month, "2026-12-07", "2027-01-07"],
  ["paga el mismo día que vence", "2026-12-10", month, "2026-12-10", "2027-01-10"],
  ["paga antes: un mes desde el pago", "2026-12-08", month, "2026-12-10", "2027-01-08"],
  ["un mes justo de atraso: arranca de nuevo", "2027-01-10", month, "2026-12-10", "2027-02-10"],
  ["vence el 31 y el mes siguiente es más corto", "2027-02-05", month, "2027-01-31", "2027-02-28"],
  ["plan por día", "2026-12-15", day, "2026-12-10", "2026-12-15"],
  ["primer pase", "2026-12-15", month, null, "2027-01-15"],
]) {
  test(name, () => assert.equal(projectedEndForPlan(start, plan, previousEnd), expected));
}

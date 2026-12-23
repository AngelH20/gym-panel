// node --test scripts/resumen-mes.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { buildMonthSummary, collected, monthLabel, monthsBetween, net, shiftMonth } from "../lib/monthSummary.ts";

test("suma los cierres y la caja abierta, sin contar dos veces un día cerrado", () => {
  const closing = {
    closing_date: "2026-12-01", total_cash_cents: 1000, total_transfer_cents: 500, payments_count: 2,
    income_cash_cents: 100, income_transfer_cents: 10, expense_cash_cents: 300, expense_transfer_cents: 5,
  };
  const { totals, days } = buildMonthSummary(
    [closing],
    ["2026-12-01", "2026-12-02"],
    [
      { local_date: "2026-12-01", method: "cash", amount_cents: 1000 },
      { local_date: "2026-12-02", method: "transfer", amount_cents: 700 },
    ],
    [{ local_date: "2026-12-02", kind: "expense", amount_cents: 50 }]
  );
  assert.deepEqual(totals, { cash: 1000, transfer: 1200, income: 110, expense: 355, count: 3 });
  assert.equal(collected(totals), 2200);
  assert.equal(net(totals), 1955);
  assert.deepEqual(days.map((d) => [d.date, d.closed]), [["2026-12-02", false], ["2026-12-01", true]]);
});

test("cambio de año", () => {
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.deepEqual(monthsBetween("2026-11", "2027-01"), ["2026-11", "2026-12", "2027-01"]);
  assert.deepEqual(monthsBetween("2026-12", "2026-11"), []);
  assert.equal(monthLabel("2026-12"), "diciembre de 2026");
});

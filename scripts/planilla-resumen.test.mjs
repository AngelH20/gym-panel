// node --test scripts/planilla-resumen.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { monthSheetRow } from "../lib/monthSummary.ts";

/** Una hoja de mentira, con lo justo que usa el script. */
function fakeBook() {
  let rows = null;
  const range = (r, c, n, m) => ({
    setNumberFormat() { return this; },
    setFontWeight() { return this; },
    setValues(v) { v.forEach((row, i) => (rows[r - 1 + i] = [...row])); return this; },
    getDisplayValues: () => rows.slice(r - 1, r - 1 + n).map((row) => [String(row[c - 1])]),
    getValue: () => rows[r - 1][c - 1],
  });
  const sheet = { getRange: range, setFrozenRows() {}, getLastRow: () => rows.length };
  return {
    rows: () => rows,
    getSheetByName: () => (rows ? sheet : null),
    insertSheet: () => ((rows = []), sheet),
  };
}

const day = (closed) => ({ date: "x", closed, cash: 0, transfer: 0, income: 0, expense: 0, count: 0 });
const month = (cash, closed) => ({
  totals: { cash, transfer: 50000, income: 1000, expense: 2000, count: 3 },
  days: [day(true), day(closed)],
});

test("agrega un mes una sola vez y corrige el que tenía una caja sin cerrar", () => {
  const book = fakeBook();
  const ctx = vm.createContext({ SpreadsheetApp: { getActive: () => book } });
  vm.runInContext(readFileSync(new URL("./planilla-resumen.gs", import.meta.url), "utf8"), ctx);

  ctx.guardar(monthSheetRow("2026-11", month(100000, false)));
  assert.deepEqual(book.rows()[1], ["2026-11", 1000, 500, 1500, 10, 20, 1490, 3, 2, 1]);
  ctx.guardar(monthSheetRow("2026-11", month(200000, true)));
  assert.equal(book.rows()[1][1], 2000);
  ctx.guardar(monthSheetRow("2026-11", month(999900, true)));
  assert.equal(book.rows()[1][1], 2000);
  ctx.guardar(monthSheetRow("2026-12", month(300000, true)));
  assert.deepEqual(book.rows().map((r) => r[0]), ["Mes", "2026-11", "2026-12"]);
});

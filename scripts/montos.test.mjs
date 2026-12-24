// node --test scripts/montos.test.mjs
// Un monto con el punto de los miles no se puede cobrar mil veces más chico.
import test from "node:test";
import assert from "node:assert/strict";
import { PESOS_PATTERN, cleanPesos } from "../lib/formats.ts";

for (const [typed, expected] of [
  ["26000", "26000"],
  ["26.000", "26000"],
  ["1.234.567", "1234567"],
  ["$ 26.000", "26000"],
  ["", ""],
  // null = el campo queda inválido y no se manda.
  ["26.50", null],
  ["26.0", null],
  ["26.000,50", null],
  ["26,000", null],
  ["-5", null],
  ["1e3", null],
]) {
  test(`"${typed}"`, () => {
    const pesos = cleanPesos(typed);
    if (expected === null) assert.doesNotMatch(pesos, new RegExp(`^${PESOS_PATTERN}$`));
    else assert.equal(pesos, expected);
  });
}

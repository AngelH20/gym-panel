// node --test scripts/reintento-sesion.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { retryFetch } from "../lib/supabase/retryFetch.ts";

const rechazo = { status: 401, headers: { "proxy-status": "PostgREST; error=PGRST303" } };
const futuro = () => Response.json({ code: "PGRST303", message: "JWT issued at future" }, rechazo);

/** Cobra contra un servidor simulado que contesta, en orden, lo que se le pasa. */
async function cobrar(t, respuestas) {
  const pedidos = [];
  const conSignal = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    pedidos.push(`${init.method} ${init.body}`);
    conSignal.push(Boolean(init.signal));
    return respuestas[Math.min(pedidos.length, respuestas.length) - 1]();
  });
  const supabase = createClient("http://prueba.local", "clave", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: retryFetch },
  });
  return { ...(await supabase.rpc("sell", { monto: 1 })), pedidos, conSignal };
}

test("sesión adelantada: repite el mismo pedido y sale bien", async (t) => {
  const r = await cobrar(t, [futuro, () => Response.json("ok")]);
  assert.equal(r.data, "ok");
  assert.deepEqual(r.pedidos, ['POST {"monto":1}', 'POST {"monto":1}']);
  // Sin signal, React devolvería el rechazo guardado en vez de repetir el pedido.
  assert.deepEqual(r.conSignal, [false, true]);
});

test("conteo (HEAD, sin cuerpo): lo reconoce por la cabecera", async (t) => {
  const respuestas = [new Response(null, rechazo), new Response(null)];
  t.mock.method(globalThis, "fetch", async () => respuestas.shift());
  assert.equal((await retryFetch("http://prueba.local", { method: "HEAD" })).status, 200);
});

test("si sigue fallando corta a los 3 intentos y devuelve el error", async (t) => {
  const r = await cobrar(t, [futuro]);
  assert.equal(r.error.code, "PGRST303");
  assert.equal(r.pedidos.length, 3);
});

test("otros errores no se repiten: un cobro no sale dos veces", async (t) => {
  for (const [status, message] of [[401, "Invalid API key"], [400, "Abrí la caja"], [500, "falla"]]) {
    const r = await cobrar(t, [() => Response.json({ message }, { status })]);
    assert.equal(r.error.message, message);
    assert.equal(r.pedidos.length, 1);
    t.mock.restoreAll();
  }
});

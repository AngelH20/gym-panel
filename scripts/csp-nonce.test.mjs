// node --test scripts/csp-nonce.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://prueba.local";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "clave";

registerHooks({
  resolve: (id, ctx, next) => {
    if (id.startsWith("@/")) return next(new URL(`../${id.slice(2)}.ts`, import.meta.url).href, ctx);
    return next(id === "next/server" ? "next/server.js" : id, ctx);
  },
});
const { NextRequest } = await import("next/server.js");
const { updateSession } = await import("../lib/supabase/middleware.ts");

// Next saca el nonce de sus scripts del CSP del request. Si no le llega, el
// navegador los bloquea todos y la pantalla queda en el esqueleto de carga.
for (const path of ["/c", "/login"]) {
  test(`${path}: el request lleva el mismo CSP que la respuesta`, async () => {
    const res = await updateSession(new NextRequest(`http://localhost${path}`));
    const csp = res.headers.get("content-security-policy");
    assert.match(csp, /'nonce-[^']+'/);
    assert.equal(res.headers.get("x-middleware-request-content-security-policy"), csp);
    assert.ok(csp.includes(`'nonce-${res.headers.get("x-middleware-request-x-nonce")}'`));
  });
}

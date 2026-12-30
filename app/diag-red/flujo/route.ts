// Prueba temporal: tres trozos separados por 700 ms, con distintas cabeceras.
export const dynamic = "force-dynamic";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function GET(req: Request) {
  const v = new URL(req.url).searchParams.get("v") ?? "normal";
  const headers: Record<string, string> = {
    "content-type": v === "rsc" ? "text/x-component" : v === "sse" ? "text/event-stream" : "text/html; charset=utf-8",
    "cache-control": v === "notransform" ? "no-store, no-transform" : "no-store",
  };
  if (v === "identity") headers["content-encoding"] = "identity";
  const pad = "<!-- " + "relleno ".repeat(400) + " -->";
  if (v === "junto") {
    await wait(1400);
    return new Response("T1" + pad + "T2" + pad + "T3", { headers });
  }
  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(c) {
      for (let i = 1; i <= 3; i++) {
        c.enqueue(enc.encode("T" + i + pad));
        if (i < 3) await wait(700);
      }
      c.close();
    },
  });
  return new Response(body, { headers });
}

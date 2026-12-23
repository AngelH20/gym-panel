import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayLocal } from "@/lib/labels";
import { fetchFirstMonth, fetchMonthSummary, monthSheetRow, monthsBetween, shiftMonth } from "@/lib/monthSummary";

const sha = (s: string) => createHash("sha256").update(s).digest();

/**
 * Los meses terminados, desde la primera caja, para la planilla de Google (scripts/planilla-resumen.gs).
 *
 * No hay sesión: entra solo quien manda RESUMEN_CLAVE. Devuelve totales, sin
 * datos de socios, y no acepta parámetros.
 */
export async function GET(request: Request) {
  const key = process.env.RESUMEN_CLAVE ?? "";
  const sent = request.headers.get("authorization") ?? "";
  // Sin la variable cargada (o muy corta) queda cerrado.
  if (key.length < 32 || !timingSafeEqual(sha(sent), sha(`Bearer ${key}`))) {
    return new NextResponse("No autorizado", { status: 401 });
  }

  const last = shiftMonth(todayLocal().slice(0, 7), -1);
  try {
    const supabase = createAdminClient();
    const first = await fetchFirstMonth(supabase);
    const rows = await Promise.all(
      monthsBetween(first ?? "9999-12", last).map(async (m) => monthSheetRow(m, await fetchMonthSummary(supabase, m)))
    );
    return NextResponse.json(rows, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[resumen-mes]", e);
    return new NextResponse("No se pudo leer el resumen", { status: 503 });
  }
}

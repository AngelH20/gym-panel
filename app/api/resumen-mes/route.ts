import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayLocal } from "@/lib/labels";
import { fetchMonthSummary, monthSheetRow, shiftMonth } from "@/lib/monthSummary";

const sha = (s: string) => createHash("sha256").update(s).digest();

/**
 * Resumen del mes anterior para la planilla de Google (scripts/planilla-resumen.gs).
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

  const month = shiftMonth(todayLocal().slice(0, 7), -1);
  try {
    const summary = await fetchMonthSummary(createAdminClient(), month);
    return NextResponse.json(monthSheetRow(month, summary), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[resumen-mes]", e);
    return new NextResponse("No se pudo leer el resumen", { status: 503 });
  }
}

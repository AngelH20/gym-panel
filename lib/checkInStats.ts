import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Entradas de un período, ya contadas. */
export type CheckInStats = {
  total: number;
  /** Socios distintos que entraron al menos una vez. */
  uniqueMembers: number;
  /** Primer día con entradas del período ("AAAA-MM-DD"), o null si no hubo. */
  earliest: string | null;
  /** 24 posiciones: entradas por hora (0h..23h, hora de Buenos Aires). */
  byHour: number[];
  /** 7 posiciones: entradas por día de la semana (lunes..domingo). */
  byWeekday: number[];
  /** Entradas por fecha "AAAA-MM-DD" (solo los días que tuvieron). */
  byDay: Record<string, number>;
};

type RpcStats = {
  total: number;
  unique_members: number;
  earliest: string | null;
  by_hour: number[];
  by_weekday: number[];
  by_day: Record<string, number> | null;
};

/**
 * Cuenta las entradas desde `from` (inclusive; null = toda la historia), con
 * checkin_stats (sql/50): Postgres devuelve las cuentas, no las filas. Si
 * falla, da error: contar las filas acá se cortaba en 1000 y daba totales de menos.
 */
export async function fetchCheckInStats(
  supabase: Supabase,
  from: string | null
): Promise<CheckInStats> {
  const { data, error } = await supabase.rpc("checkin_stats", { p_from: from });
  if (error || !data) throw new Error(`Entradas: ${error?.message ?? "sin respuesta"}`);
  const s = data as RpcStats;
  return {
    total: s.total,
    uniqueMembers: s.unique_members,
    earliest: s.earliest,
    byHour: s.by_hour,
    byWeekday: s.by_weekday,
    byDay: s.by_day ?? {},
  };
}

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CashClosing, CashMovement, Payment } from "@/lib/types";

type Supabase = SupabaseClient;

/** Resumen mensual de caja: la suma de los cierres del mes. Los meses van
 *  como "AAAA-MM". */
export type CashSums = {
  cash: number;
  transfer: number;
  income: number;
  expense: number;
  /** Cantidad de cobros. */
  count: number;
};
export type MonthDay = CashSums & { date: string; closed: boolean };
/** `days`: del más reciente al más viejo. */
export type MonthSummary = { totals: CashSums; days: MonthDay[] };

type OpenPayment = Pick<Payment, "local_date" | "method" | "amount_cents">;
type OpenMovement = Pick<CashMovement, "local_date" | "kind" | "amount_cents">;

export const collected = (s: CashSums) => s.cash + s.transfer;
export const net = (s: CashSums) => s.cash + s.transfer + s.income - s.expense;

/** "2026-01" y -1 -> "2025-12". */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** "2026-12" -> "diciembre de 2026". */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1))
  );
}

/**
 * Un día cerrado vale lo que fijó su cierre. Uno todavía abierto (la caja de
 * hoy, o una que quedó sin cerrar) se suma de sus cobros y movimientos
 * vigentes, para que el mes esté siempre al día.
 */
export function buildMonthSummary(
  closings: CashClosing[],
  openDates: string[],
  payments: OpenPayment[],
  movements: OpenMovement[]
): MonthSummary {
  const days = new Map<string, MonthDay>();
  for (const date of openDates) {
    days.set(date, { date, closed: false, cash: 0, transfer: 0, income: 0, expense: 0, count: 0 });
  }
  for (const p of payments) {
    const d = days.get(p.local_date);
    if (!d) continue;
    d[p.method] += p.amount_cents;
    d.count += 1;
  }
  for (const m of movements) {
    const d = days.get(m.local_date);
    if (d) d[m.kind] += m.amount_cents;
  }
  // Después de los abiertos: si un día se cerró entre una consulta y otra, manda el cierre.
  for (const c of closings) {
    days.set(c.closing_date, {
      date: c.closing_date,
      closed: true,
      cash: c.total_cash_cents,
      transfer: c.total_transfer_cents,
      income: (c.income_cash_cents ?? 0) + (c.income_transfer_cents ?? 0),
      expense: (c.expense_cash_cents ?? 0) + (c.expense_transfer_cents ?? 0),
      count: c.payments_count,
    });
  }

  const totals: CashSums = { cash: 0, transfer: 0, income: 0, expense: 0, count: 0 };
  for (const d of days.values()) {
    totals.cash += d.cash;
    totals.transfer += d.transfer;
    totals.income += d.income;
    totals.expense += d.expense;
    totals.count += d.count;
  }
  return { totals, days: [...days.values()].sort((a, b) => b.date.localeCompare(a.date)) };
}

/** Todos los meses desde `from` hasta `to`, los dos incluidos. */
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  for (let m = from; m <= to; m = shiftMonth(m, 1)) months.push(m);
  return months;
}

/** El mes de la primera caja que se abrió o cerró; null si todavía no hay. */
export async function fetchFirstMonth(supabase: Supabase): Promise<string | null> {
  const [opening, closing] = await Promise.all([
    supabase.from("cash_openings").select("date:opening_date").order("opening_date").limit(1),
    supabase.from("cash_closings").select("date:closing_date").order("closing_date").limit(1),
  ]);
  const error = opening.error ?? closing.error;
  if (error) throw new Error(`Resumen del mes: ${error.message}`);
  const dates = [...(opening.data ?? []), ...(closing.data ?? [])].map((r) => r.date as string);
  return dates.sort()[0]?.slice(0, 7) ?? null;
}

/** El mes como fila de la planilla de Google. Montos en pesos. */
export function monthSheetRow(month: string, { totals: t, days }: MonthSummary) {
  const unclosed = days.filter((d) => !d.closed).length;
  const row: [string, string | number][] = [
    ["Mes", month],
    ["Efectivo", t.cash / 100],
    ["Transferencia", t.transfer / 100],
    ["Total cobrado", collected(t) / 100],
    ["Ingresos", t.income / 100],
    ["Gastos", t.expense / 100],
    ["Neto", net(t) / 100],
    ["Cobros", t.count],
    ["Cajas", days.length],
    ["Cajas sin cerrar", unclosed],
  ];
  return { columns: row.map(([name]) => name), values: row.map(([, value]) => value) };
}

/** Supabase devuelve como mucho 1000 filas por consulta. */
const PAGE = 1000;

/** Todas las filas vigentes de esos días, de a páginas. */
async function fetchActive<T>(
  supabase: Supabase,
  table: "payments" | "cash_movements",
  columns: string,
  dates: string[]
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .in("local_date", dates)
      .is("voided_at", null)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Resumen del mes: ${error.message}`);
    rows.push(...(data as T[]));
    if (data.length < PAGE) return rows;
  }
}

/** Si falla una lectura da error: un total de menos es peor que no mostrarlo. */
export async function fetchMonthSummary(supabase: Supabase, month: string): Promise<MonthSummary> {
  const from = `${month}-01`;
  const until = `${shiftMonth(month, 1)}-01`;
  const [{ data: closingsRaw, error: e1 }, { data: openings, error: e2 }] = await Promise.all([
    supabase.from("cash_closings").select("*").gte("closing_date", from).lt("closing_date", until),
    supabase
      .from("cash_openings")
      .select("opening_date")
      .gte("opening_date", from)
      .lt("opening_date", until),
  ]);
  const error = e1 ?? e2;
  if (error) throw new Error(`Resumen del mes: ${error.message}`);

  const closings = (closingsRaw ?? []) as CashClosing[];
  const closed = new Set(closings.map((c) => c.closing_date));
  const openDates = (openings ?? [])
    .map((o) => o.opening_date as string)
    .filter((d) => !closed.has(d));
  if (openDates.length === 0) return buildMonthSummary(closings, [], [], []);

  const [payments, movements] = await Promise.all([
    fetchActive<OpenPayment>(supabase, "payments", "local_date, method, amount_cents", openDates),
    fetchActive<OpenMovement>(supabase, "cash_movements", "local_date, kind, amount_cents", openDates),
  ]);
  return buildMonthSummary(closings, openDates, payments, movements);
}

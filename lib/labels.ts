/**
 * Traducciones y formateo.
 *
 * Los valores de enum viven en inglés en la base (identificadores) y se
 * traducen acá. Un solo lugar para cambiar cómo se lee cada estado.
 */

import type { EffectiveStatus, MemberStatus, PlanPeriod, PaymentMethod } from "./types";

export const TIMEZONE = "America/Argentina/Buenos_Aires";

export const effectiveStatusLabel: Record<EffectiveStatus, string> = {
  active: "Al día",
  expired: "Vencido",
  exhausted: "Sin entradas",
  suspended: "Suspendido",
  no_membership: "Sin pase",
  paused: "Pausado",
};

/** Clases de color por estado. Verde = puede entrar; rojo = no. */
export const effectiveStatusStyle: Record<EffectiveStatus, string> = {
  active: "bg-ok/12 text-ok border-ok/35",
  expired: "bg-alert/10 text-alert border-alert/35",
  exhausted: "bg-alert/10 text-alert border-alert/35",
  suspended: "bg-ink/8 text-ink-soft border-plate",
  no_membership: "bg-ink/8 text-ink-soft border-plate",
  paused: "bg-ink/8 text-ink-soft border-plate",
};

export const memberStatusLabel: Record<MemberStatus, string> = {
  active: "Activo",
  suspended: "Suspendido",
};

export const planPeriodLabel: Record<PlanPeriod, string> = {
  month: "por mes",
  week: "por semana",
  day: "por día",
};

export const paymentMethodLabel: Record<PaymentMethod, string> = {
  cash: "Efectivo",
  transfer: "Transferencia",
};

/** Fecha "2026-08-12" -> "12/08/2026". Sin objetos Date, para evitar el
 *  clásico bug de restar un día por zona horaria. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

/** Timestamp -> "12/08 19:42" en hora de Buenos Aires. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(new Date(iso))
    .replace(", ", " ");
}

/** Timestamp -> "19:42". */
export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export const WEEKDAY_LABELS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

/** Hoy en Buenos Aires, como "YYYY-MM-DD". */
export function todayLocal(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** "YYYY-MM-DD" - N días, sin pasar por el huso horario local del server. */
export function daysAgoLocal(n: number): string {
  const [y, m, d] = todayLocal().split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" + N días (puede ser negativo). Mismo truco que daysAgoLocal,
 *  pero sobre una fecha cualquiera en vez de "hoy". */
export function addDaysLocal(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Replica en el navegador membership_end_for() (ver
 *  sql/27_renewal_always_same_day.sql): vence el mismo día del mes siguiente
 *  (o el último día, si ese mes es más corto). Es solo para la vista previa
 *  del formulario — la fecha real la calcula la función SQL, no esto. */
export function projectedRenewalEnd(startIso: string): string {
  const [y, m, d] = startIso.split("-").map(Number);
  // m ya es "mes siguiente" en índice 0; el día 0 del mes m+1 es el último del mes m.
  const lastDayNextMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDayNextMonth);
  return new Date(Date.UTC(y, m, day)).toISOString().slice(0, 10);
}

/** Último pase sin anular ni por día. `usable`: le quedan entradas y no está pausado. */
export type PreviousPass = { start: string; end: string; usable: boolean };

/** Replica membership_end_for_plan() (sql/44_day_plan_same_day.sql): los
 *  planes por día vencen a los period_days - 1 días (el mismo día con 1); el
 *  resto, como projectedRenewalEnd. Con `previous` (el pase anterior),
 *  mantiene su día el que paga tarde o hasta 15 días antes, como
 *  membership_renewal_end() (sql/53_early_payment_keeps_due_day.sql). Solo
 *  para la vista previa del formulario. */
export function projectedEndForPlan(
  startIso: string,
  plan: { period: string; period_days: number },
  previous: PreviousPass | null = null
): string {
  if (plan.period === "day") return addDaysLocal(startIso, Math.max(plan.period_days, 1) - 1);
  if (previous) {
    const late = previous.end < startIso;
    const early =
      previous.usable && previous.start < startIso && previous.end <= addDaysLocal(startIso, 15);
    const kept = projectedRenewalEnd(previous.end);
    if ((late || early) && kept > startIso) return kept;
  }
  return projectedRenewalEnd(startIso);
}

/** "2026-08-14" -> "vie". Mediodía UTC evita que el huso corra el día. */
export function weekdayShort(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  return new Intl.DateTimeFormat("es-AR", { weekday: "short", timeZone: TIMEZONE })
    .format(dt)
    .replace(".", "");
}

/** Centavos -> "$ 35.000". Todavía no se usa; queda listo para cobranzas. */
export function formatMoney(cents: number | null | undefined): string {
  if (cents == null) return "—";
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

/** "2026-08-12" -> "12/08", sin año. Para el listado de cumpleaños, donde el
 *  año de next_birthday no aporta nada (siempre es este año o el que viene). */
export function formatDayMonth(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}`;
}

/** Años que cumple en next_birthday, a partir de birth_date. */
export function ageOnNextBirthday(
  birthDate: string | null | undefined,
  nextBirthday: string | null | undefined
): number | null {
  if (!birthDate || !nextBirthday) return null;
  const birthYear = Number(birthDate.slice(0, 4));
  const nextYear = Number(nextBirthday.slice(0, 4));
  return nextYear - birthYear;
}

/** "Martina Gómez" -> "MG" */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

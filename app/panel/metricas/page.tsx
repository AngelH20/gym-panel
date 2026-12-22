import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import type { MemberOverview } from "@/lib/types";
import { StatCard } from "@/components/StatCard";
import { IconPeople, IconCheck, IconAlert, IconPersonPlus, IconActivity, IconClock, IconCalendar } from "@/components/icons";
import { todayLocal, daysAgoLocal, WEEKDAY_LABELS } from "@/lib/labels";
import { fetchCheckInStats } from "@/lib/checkInStats";
import { PeakBarChart, type Bin } from "./PeakBarChart";
import { PageHeader } from "@/components/PageHeader";

/** 2.5 -> "2,5" */
const oneDecimal = (n: number) =>
  n.toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const PERIODS = [
  { key: "hoy", label: "Hoy" },
  { key: "7d", label: "7 días" },
  { key: "15d", label: "15 días" },
  { key: "30d", label: "30 días" },
  { key: "90d", label: "90 días" },
  { key: "year", label: "Este año" },
  { key: "todo", label: "Todo" },
] as const;

type PeriodKey = (typeof PERIODS)[number]["key"];

function periodStart(key: PeriodKey): string | null {
  const today = todayLocal();
  switch (key) {
    case "hoy":
      return today;
    case "7d":
      return daysAgoLocal(6);
    case "15d":
      return daysAgoLocal(14);
    case "30d":
      return daysAgoLocal(29);
    case "90d":
      return daysAgoLocal(89);
    case "year":
      return `${today.slice(0, 4)}-01-01`;
    case "todo":
      return null;
  }
}

/** Días de calendario entre el inicio del período y hoy, inclusive. */
function daySpan(start: string | null, earliest: string | null): number {
  const from = start ?? earliest ?? todayLocal();
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = todayLocal().split("-").map(Number);
  const a = Date.UTC(y1, m1 - 1, d1);
  const b = Date.UTC(y2, m2 - 1, d2);
  return Math.max(1, Math.round((b - a) / 86_400_000) + 1);
}

export default async function MetricasPage({
  searchParams,
}: {
  searchParams: Promise<{ p?: string }>;
}) {
  const { p } = await searchParams;
  const period: PeriodKey = PERIODS.some((x) => x.key === p) ? (p as PeriodKey) : "30d";
  const start = periodStart(period);

  const supabase = await createClient();

  const [{ data: membersRaw, error: membersError }, stats] = await Promise.all([
    // Solo lo que se cuenta acá: con select("*") la vista calculaba por socio
    // entradas de hoy, última entrada y cumpleaños, que esta pantalla no usa.
    supabase
      .from("member_overview")
      .select("effective_status, joined_on")
      .is("archived_at", null),
    // Las entradas vienen ya contadas desde Postgres (sql/50). Antes se
    // traían todas las del período (con "Todo", la historia entera) para
    // contarlas acá. Ver lib/checkInStats.ts.
    fetchCheckInStats(supabase, start),
  ]);

  // Si no, una falla se vería como 0 socios activos.
  if (membersError) throw new Error(`Socios: ${membersError.message}`);
  const members = (membersRaw ?? []) as Pick<MemberOverview, "effective_status" | "joined_on">[];

  const activos = members.filter((m) => m.effective_status === "active").length;
  const vencidos = members.filter(
    (m) => m.effective_status === "expired" || m.effective_status === "exhausted"
  ).length;
  const sinPase = members.filter((m) => m.effective_status === "no_membership").length;
  const nuevos = members.filter((m) => start === null || m.joined_on >= start).length;

  const totalVisitas = stats.total;
  const visitantesUnicos = stats.uniqueMembers;
  const promPorVisitante = visitantesUnicos > 0 ? totalVisitas / visitantesUnicos : 0;
  const promedioDiario = totalVisitas / daySpan(start, stats.earliest);

  const hourBins: Bin[] = Array.from({ length: 24 }, (_, h) => ({
    label: `${h}h`,
    value: stats.byHour[h] ?? 0,
  }));

  const weekdayBins: Bin[] = WEEKDAY_LABELS.map((label, i) => ({
    label,
    value: stats.byWeekday[i] ?? 0,
  }));

  return (
    <div className="space-y-6">
      <PageHeader title="Métricas" description="Estadísticas de socios y asistencia." />

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
        {PERIODS.map((x) => (
          <Link
            key={x.key}
            href={`/panel/metricas?p=${x.key}`}
            aria-current={period === x.key ? "page" : undefined}
            className={period === x.key ? "chip chip-on" : "chip"}
          >
            {x.label}
          </Link>
        ))}
      </div>

      <h2 className="sr-only">Socios</h2>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <StatCard label="Total socios" value={members.length} accent="blue" icon={<IconPeople />} />
        <StatCard label="Al día" value={activos} accent="green" icon={<IconCheck />} />
        <StatCard label="Vencidos" value={vencidos} accent="red" icon={<IconAlert />} />
        <StatCard label="Sin pase" value={sinPase} accent="amber" icon={<IconAlert />} />
        <StatCard label="Nuevos" value={nuevos} caption="en el período" accent="blue" icon={<IconPersonPlus />} />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total visitas" value={totalVisitas} accent="blue" icon={<IconActivity />} />
        <StatCard label="Visitantes únicos" value={visitantesUnicos} accent="green" icon={<IconPeople />} />
        <StatCard
          label="Por visitante"
          value={oneDecimal(promPorVisitante)}
          accent="blue"
          icon={<IconActivity />}
        />
        <StatCard
          label="Por día"
          value={oneDecimal(promedioDiario)}
          accent="amber"
          icon={<IconCalendar />}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <section className="card p-4 sm:p-5">
          <h2 className="h3 mb-1 flex items-center gap-2">
            <IconClock className="size-4 text-txt-faint" />
            Asistencia por hora
          </h2>
          <PeakBarChart data={hourBins} labelEvery={3} />
        </section>

        <section className="card p-4 sm:p-5">
          <h2 className="h3 mb-1 flex items-center gap-2">
            <IconCalendar className="size-4 text-txt-faint" />
            Asistencia por día
          </h2>
          <PeakBarChart data={weekdayBins} />
        </section>
      </div>
    </div>
  );
}

export const metadata: Metadata = { title: "Métricas" };

import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatMoney, todayLocal, weekdayShort } from "@/lib/labels";
import { collected, fetchMonthSummary, monthLabel, net, shiftMonth } from "@/lib/monthSummary";
import { EmptyState } from "@/components/Form";
import { PageHeader } from "@/components/PageHeader";
import { AutoRefresh } from "./AutoRefresh";

export const metadata: Metadata = { title: "Resumen del mes" };

/** Caja → Resumen del mes. ?m=AAAA-MM; sin eso, o si no vale, el mes actual. */
export default async function MonthPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  const { m } = await searchParams;
  const today = todayLocal();
  const current = today.slice(0, 7);
  const month = typeof m === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(m) && m < current ? m : current;
  const isCurrent = month === current;

  const { totals, days } = await fetchMonthSummary(await createClient(), month);
  const closedCount = days.filter((d) => d.closed).length;
  const unclosed = days.filter((d) => !d.closed && d.date !== today).length;
  const todayOpen = days.some((d) => !d.closed && d.date === today);

  return (
    <div className="space-y-6">
      <AutoRefresh />
      <PageHeader
        title="Resumen del mes"
        description={
          isCurrent ? "La suma de las cajas del mes. Se actualiza sola." : "La suma de las cajas del mes."
        }
        actions={
          <div className="flex flex-wrap items-center gap-1">
            <MonthArrow href={`/panel/caja/mes?m=${shiftMonth(month, -1)}`} label="Mes anterior" d="M15 18l-6-6 6-6" />
            <span className="min-w-[9.5rem] px-1 text-center text-base font-medium">{monthLabel(month)}</span>
            {isCurrent ? (
              <span className="btn-ghost btn-sm px-2 invisible" aria-hidden="true">
                <span className="size-4" />
              </span>
            ) : (
              <MonthArrow href={`/panel/caja/mes?m=${shiftMonth(month, 1)}`} label="Mes siguiente" d="M9 18l6-6-6-6" />
            )}
            <Link href="/panel/caja" className="btn-ghost btn-sm border border-line">
              Volver a la caja
            </Link>
          </div>
        }
      />

      <section className="card">
        <div className="px-5 pt-5 pb-5">
          <h2 className="eyebrow">Total cobrado</h2>
          <p className="mt-1 num text-huge font-semibold [overflow-wrap:anywhere]">{formatMoney(collected(totals))}</p>
          <p className="mt-0.5 text-tiny text-txt-faint">
            {totals.count} {totals.count === 1 ? "cobro" : "cobros"} · {closedCount}{" "}
            {closedCount === 1 ? "caja cerrada" : "cajas cerradas"}
            {todayOpen && " · incluye la caja de hoy, que sigue abierta"}
          </p>
          {unclosed > 0 && (
            <p className="mt-0.5 text-tiny text-txt-soft">
              {unclosed === 1
                ? "Hay 1 caja sin cerrar: también está sumada."
                : `Hay ${unclosed} cajas sin cerrar: también están sumadas.`}
            </p>
          )}
        </div>
        <dl className="grid grid-cols-2 sm:grid-cols-4 border-t border-line">
          <Amount label="Efectivo" value={formatMoney(totals.cash)} />
          <Amount label="Transferencia" value={formatMoney(totals.transfer)} />
          <Amount label="Ingresos" value={totals.income > 0 ? `+ ${formatMoney(totals.income)}` : formatMoney(0)} />
          <Amount label="Gastos" value={totals.expense > 0 ? `− ${formatMoney(totals.expense)}` : formatMoney(0)} />
        </dl>
        <div className="px-5 py-4 border-t border-line flex items-baseline justify-between gap-3">
          <div>
            <h2 className="text-base font-medium">Neto del mes</h2>
            <p className="text-tiny text-txt-faint">Cobros + ingresos − gastos</p>
          </div>
          <p className="num text-lg font-semibold">{formatMoney(net(totals))}</p>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="h3 mb-3">Día por día</h2>
        {days.length === 0 ? (
          <EmptyState title="Sin cajas" description="No se abrió ninguna caja este mes." />
        ) : (
          <ul className="datalist">
            {days.map((d) => (
              <li key={d.date}>
                <Link
                  href={`/panel/caja?date=${d.date}`}
                  className="py-3 flex items-center justify-between gap-3 hover:text-plate-blue transition-colors"
                >
                  <span className="min-w-0">
                    <span className="block num text-base">
                      {weekdayShort(d.date)} {formatDate(d.date)}
                      {!d.closed && (
                        <span className="ml-2 text-tiny text-txt-soft">
                          {d.date === today ? "Abierta" : "Sin cerrar"}
                        </span>
                      )}
                    </span>
                    <span className="block mt-0.5 text-tiny text-txt-faint">
                      Efvo. {formatMoney(d.cash)} · Transf. {formatMoney(d.transfer)}
                      {d.income > 0 && ` · Ingresos ${formatMoney(d.income)}`}
                      {d.expense > 0 && ` · Gastos ${formatMoney(d.expense)}`}
                    </span>
                  </span>
                  <span className="num text-base font-medium shrink-0">{formatMoney(collected(d))}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Amount({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-5 py-4 min-w-0">
      <dt className="eyebrow truncate">{label}</dt>
      <dd className="mt-0.5 num text-base sm:text-lg font-medium [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

function MonthArrow({ href, label, d }: { href: string; label: string; d: string }) {
  return (
    <Link href={href} className="btn-ghost btn-sm px-2" aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
    </Link>
  );
}

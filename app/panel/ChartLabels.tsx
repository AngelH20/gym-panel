/** Rótulos bajo un gráfico de barras, uno por barra. En HTML y no en el SVG:
 *  adentro se achicaban con el gráfico y en el celular no se leían. */
export function ChartLabels({
  labels,
  strong,
  every = 1,
}: {
  labels: string[];
  /** Índice del que va destacado. */
  strong: number;
  every?: number;
}) {
  return (
    <div className="mt-1.5 flex text-micro text-txt-faint" aria-hidden="true">
      {labels.map((label, i) => (
        <span
          key={label}
          className={`flex flex-1 min-w-0 justify-center whitespace-nowrap ${
            i === strong ? "text-txt font-semibold" : ""
          }`}
        >
          {i % every === 0 && label}
        </span>
      ))}
    </div>
  );
}

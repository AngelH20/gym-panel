"use client";

import { startTransition, useEffect } from "react";
import { useRouter } from "next/navigation";
import { IconAlert } from "@/components/icons";

/**
 * Anidado en /panel: si una pantalla del admin rompe, la barra lateral y la
 * navegación siguen ahí — solo se pierde el contenido de esa pantalla.
 */
export default function PanelError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();

  // reset() solo vuelve a dibujar el mismo error: refresh() pide los datos.
  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  useEffect(() => {
    console.error("[panel error boundary]", error);
  }, [error]);

  return (
    <div className="flex flex-col items-center justify-center min-h-[50vh] text-center gap-4">
      <span
        className="flex size-10 items-center justify-center rounded-full border border-line text-plate-red"
        aria-hidden="true"
      >
        <IconAlert className="size-5" />
      </span>

      <div className="space-y-1.5">
        <h1 className="h2">Algo salió mal</h1>
        <p className="text-base text-txt-soft max-w-sm">
          Hubo un problema al cargar esta pantalla. Probá de nuevo.
        </p>
      </div>

      <div className="flex gap-2">
        <button type="button" onClick={retry} className="btn-primary">
          Reintentar
        </button>
        <a href="/panel" className="btn-ghost">
          Ir al panel
        </a>
      </div>
    </div>
  );
}

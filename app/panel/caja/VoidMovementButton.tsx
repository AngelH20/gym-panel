"use client";

import { useActionState, useState } from "react";
import { voidCashMovement } from "./actions";
import { Field, FormError, SubmitButton, useToggleFocus } from "@/components/Form";
import { formatMoney } from "@/lib/labels";

/**
 * "Anular" en un gasto o ingreso (Más opciones → Anular movimientos). Igual
 * que con los cobros: pide motivo y no borra nada.
 */
export function VoidMovementButton({
  movementId,
  amountCents,
  isExpense,
}: {
  movementId: string;
  amountCents: number;
  isExpense: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { closedRef } = useToggleFocus(open);
  const [state, action] = useActionState(voidCashMovement, null);
  // Controlado: React 19 vacía los campos no controlados después de cada
  // envío, también si vuelve un error, y se perdía el motivo escrito.
  const [reason, setReason] = useState("");

  if (!open) {
    return (
      <button
        ref={closedRef}
        type="button"
        onClick={() => setOpen(true)}
        className="shrink-0 min-h-8 coarse:min-h-11 px-2 coarse:px-3 rounded-control text-tiny font-medium text-txt-faint hover:text-plate-red hover:bg-surface-hover transition-colors"
      >
        Anular
      </button>
    );
  }

  return (
    <form
      action={action}
      className="order-last basis-full mt-2 rounded-control border border-line-strong p-3 space-y-2.5"
    >
      <input type="hidden" name="movement_id" value={movementId} />
      <p className="text-tiny text-plate-red">
        Se anula {isExpense ? "el gasto" : "el ingreso"} de {formatMoney(amountCents)}. Sale de los
        totales de esa caja y queda registrado quién lo anuló.
      </p>
      <Field label="Motivo">
        <input
          name="reason"
          required
          autoFocus
          enterKeyHint="done"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={500}
          className="field"
        />
      </Field>
      <FormError message={state?.error} />
      <div className="flex gap-2">
        <SubmitButton className="btn-danger btn-sm" pendingLabel="Anulando…">
          Confirmar anulación
        </SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="btn-ghost btn-sm">
          Cancelar
        </button>
      </div>
    </form>
  );
}

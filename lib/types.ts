/** Tipos compartidos. Reflejan el esquema de 01_schema.sql. */

export type AdminRole = "programador" | "dueno" | "profesor" | "celular";
export type MemberStatus = "active" | "suspended";
export type MembershipStatus = "active" | "expired" | "cancelled";
export type PlanPeriod = "month" | "week" | "day";
export type CheckinSource = "qr" | "manual";
export type PaymentMethod = "cash" | "transfer";

/** Estado derivado que se muestra en la interfaz (view member_overview). */
export type EffectiveStatus =
  | "active"
  | "expired"
  | "exhausted"
  | "suspended"
  | "no_membership"
  /** Pase vigente pero pausado (sql/33_pause_membership.sql): no puede entrar
   *  hasta paused_until, y no cuenta como "por vencer" ni como "vencido". */
  | "paused";

export type Plan = {
  id: string;
  name: string;
  description: string | null;
  uses_per_period: number;
  period: PlanPeriod;
  period_days: number;
  price_cash_cents: number | null;
  price_transfer_cents: number | null;
  currency: string;
  is_active: boolean;
  /** Pack familiar: solo para el 3er integrante de una familia en adelante. */
  is_family: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type Member = {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  dni: string;
  photo_url: string | null;
  joined_on: string;
  status: MemberStatus;
  notes: string | null;
  qr_token: string;
  welcome_message: string | null;
  birth_date: string | null;
  /** Socios con el mismo family_id son de la misma familia (pack familiar). */
  family_id: string | null;
  created_at: string;
  updated_at: string;
};

/** Fila de la vista member_overview: socio + membresía activa + estado. */
export type MemberOverview = {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  dni: string;
  photo_url: string | null;
  joined_on: string;
  member_status: MemberStatus;
  /** Token viejo por socio (ya no se usa para entrar). El detalle del socio
   *  no lo pide para no mandarlo al navegador. */
  qr_token?: string;
  membership_id: string | null;
  plan_id: string | null;
  plan_name: string | null;
  period_start: string | null;
  period_end: string | null;
  uses_total: number | null;
  uses_remaining: number | null;
  effective_status: EffectiveStatus;
  days_left: number | null;
  checked_in_today: boolean;
  visits_today: number;
  last_check_in_at: string | null;
  welcome_message: string | null;
  birth_date: string | null;
  next_birthday: string | null;
  days_to_birthday: number | null;
  is_birthday_today: boolean;
  /** Si no es null, el socio está dado de baja: fuera de las listas, sin pase. */
  archived_at: string | null;
  archived_by_name: string | null;
  /** Pausa del pase (sql/33). Opcionales: la vista vieja no las tiene. */
  paused_until?: string | null;
  is_paused?: boolean;
};

export type Membership = {
  id: string;
  member_id: string;
  plan_id: string;
  period_start: string;
  period_end: string;
  uses_total: number;
  uses_remaining: number;
  status: MembershipStatus;
  created_at: string;
  /** Última pausa del pase (sql/33). Opcionales: antes de aplicar el parche
   *  las columnas no existen. Está pausado mientras paused_until > hoy. */
  paused_at?: string | null;
  paused_until?: string | null;
  paused_by?: string | null;
  paused_by_name?: string | null;
  pause_reason?: string | null;
};

/** Resultado de perform_check_in_by_dni(). */
export type CheckInResult = {
  ok: boolean;
  code:
    | "CHECKED_IN"
    | "ALREADY_CHECKED_IN"
    | "INVALID_DNI"
    | "BAD_QR"
    | "SUSPENDED"
    | "NO_MEMBERSHIP"
    | "EXPIRED"
    | "NO_USES_LEFT"
    | "COOLDOWN"
    | "RATE_LIMITED"
    | "PAUSED";
  message: string;
  member_name?: string;
  photo_url?: string | null;
  plan_name?: string;
  uses_remaining?: number;
  uses_total?: number;
  period_end?: string;
  visits_today?: number;
  checked_in_at?: string;
  is_birthday?: boolean;
  /** Lo calcula app/c/actions.ts: esta entrada fue la última del pase. */
  last_use?: boolean;
  /** Con PAUSED: fecha de vuelta ("YYYY-MM-DD"). */
  paused_until?: string;
};

export type AccessMode = "off" | "pin" | "rotating";

/** Una venta simulada: el cobro real pasa por MP, aparte. */
export type Payment = {
  id: string;
  /** Null si el socio (o el pase) se borró: el cobro queda igual en la caja. */
  member_id: string | null;
  membership_id: string | null;
  /** Nombre del socio al momento de la venta, por si después se borra. */
  member_name: string | null;
  plan_id: string | null;
  plan_name: string;
  amount_cents: number;
  currency: string;
  method: PaymentMethod;
  local_date: string;
  paid_at: string;
  created_by: string | null;
  /** Quién lo cobró (nombre o email del admin), guardado en el propio cobro
   *  por un trigger (sql/31_cobrado_por.sql). Opcional: no existe hasta que
   *  se corra ese SQL, y es null en cobros hechos fuera del panel. */
  created_by_name?: string | null;
  /** Si no es null, el cobro fue anulado: se muestra tachado y no suma. */
  voided_at: string | null;
  voided_by: string | null;
  voided_by_name: string | null;
  void_reason: string | null;
};

/** Fondo inicial declarado al abrir la caja del día. Sin esto no se puede vender. */
export type CashOpening = {
  id: string;
  opening_date: string;
  opened_at: string;
  opened_by: string | null;
  starting_cash_cents: number;
  notes: string | null;
};

/** Un cierre de caja: fija los totales del día, ya no se puede vender ese día.
 *  Los campos de conciliación son null en cierres de antes de este parche. */
export type CashClosing = {
  id: string;
  closing_date: string;
  closed_at: string;
  closed_by: string | null;
  starting_cash_cents: number | null;
  total_cash_cents: number;
  total_transfer_cents: number;
  expected_cash_cents: number | null;
  counted_cash_cents: number | null;
  difference_cents: number | null;
  payments_count: number;
  notes: string | null;
  /** Gastos e ingresos de caja (sql/32). Opcionales: antes de aplicar ese
   *  archivo la columna no existe y llega undefined. total_cash_cents y
   *  total_transfer_cents son solo los cobros de pases. */
  income_cash_cents?: number;
  income_transfer_cents?: number;
  expense_cash_cents?: number;
  expense_transfer_cents?: number;
};

export type CashMovementKind = "expense" | "income";

/** Un gasto o ingreso de caja que no es la venta de un pase (sql/32).
 *  No se borra: se anula (voided_at), igual que los cobros. */
export type CashMovement = {
  id: string;
  local_date: string;
  kind: CashMovementKind;
  amount_cents: number;
  method: PaymentMethod;
  reason: string;
  created_at: string;
  created_by: string | null;
  created_by_name: string | null;
  voided_at: string | null;
  voided_by: string | null;
  voided_by_name: string | null;
  void_reason: string | null;
};

/** Una cuenta con acceso al panel (tabla admins). */
export type Staff = {
  id: string;
  user_id: string | null;
  email: string;
  full_name: string | null;
  role: AdminRole;
  created_at: string;
};

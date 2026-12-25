"use server";

import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIpKey } from "@/lib/clientIp";
import type { CheckInResult } from "@/lib/types";

/**
 * Invoca perform_check_in_by_dni() con el service_role: esta ruta es pública
 * y anónima, no hay sesión de admin. El QR fijo del mostrador rota cada 40s
 * (ver /panel/acceso); ese token viaja oculto en el form, no lo tipea nadie.
 */
export async function checkIn(
  _prev: CheckInResult | null,
  formData: FormData
): Promise<CheckInResult> {
  // Ruta pública y anónima: todo lo que llega del form se valida antes de
  // tocar la base con la service_role.
  const dni = String(formData.get("dni") ?? "").replace(/\D/g, "");
  const rawToken = String(formData.get("qr_token") ?? "").trim();
  // El token es un HMAC-SHA256 en hex (64 caracteres). Cualquier otra cosa
  // es basura: se manda null y la base contesta BAD_QR como siempre.
  const qrToken = /^[0-9a-f]{64}$/i.test(rawToken) ? rawToken.toLowerCase() : null;

  if (!/^\d{8}$/.test(dni)) {
    return {
      ok: false,
      code: "INVALID_DNI",
      message: "El DNI tiene que tener 8 dígitos, sin puntos ni espacios.",
    };
  }

  const supabase = createAdminClient();
  const headerList = await headers();

  const { data, error } = await supabase.rpc("perform_check_in_by_dni", {
    p_dni: dni,
    p_source: "qr",
    // Se guarda en check_ins: con un tope, para que nadie llene la tabla
    // mandando un User-Agent de megas.
    p_user_agent: headerList.get("user-agent")?.slice(0, 256) ?? null,
    p_qr_token: qrToken,
    p_client_ip: clientIpKey(headerList),
  });

  if (error || !data) {
    console.error("[check-in] perform_check_in_by_dni:", error);
    return {
      ok: false,
      code: "INVALID_DNI",
      message: "No se pudo registrar la entrada. Probá de nuevo en un momento.",
    };
  }

  const checkInResult = data as CheckInResult;
  // Al volver a entrar el mismo día la base no devuelve el pase: se busca acá
  // para mostrar el vencimiento igual que la primera vez. Si falla, la entrada
  // ya quedó registrada: se muestra sin la fecha.
  if (checkInResult.code === "ALREADY_CHECKED_IN") {
    const { data: pass, error: passError } = await supabase
      .from("memberships")
      .select("period_end, uses_remaining, members!inner(dni)")
      .eq("members.dni", dni)
      .eq("status", "active")
      .maybeSingle();
    if (passError) console.error("[check-in] vencimiento:", passError);
    checkInResult.period_end = pass?.period_end;
    checkInResult.uses_remaining = pass?.uses_remaining;
  }

  const result = publicResult(checkInResult);
  // La base habla de "este dispositivo", pero cuenta por conexión: todo el
  // wifi del gimnasio comparte el tope.
  if (result.code === "RATE_LIMITED") {
    result.message =
      "Hubo muchos intentos seguidos desde esta conexión. Probá de nuevo en un par de minutos o avisá en el mostrador.";
  }
  return result;
}

/** "Juan Pablo Pérez" -> "Juan P.": alcanza para el saludo y para las mismas
 *  iniciales del avatar ("JP"), sin mandar el nombre completo. */
function shortName(fullName: string): string {
  const [first = "", second] = fullName.trim().split(/\s+/);
  return second ? `${first} ${second[0]}.` : first;
}

/**
 * Lo que vuelve al navegador, campo por campo. La página es pública y
 * cualquiera con un QR vigente puede probar DNIs (con el tope de intentos por
 * IP de la base): no tiene sentido mandarle el nombre completo, el plan ni ids
 * internos que la pantalla no muestra. Lo que no está en esta lista no sale,
 * aunque mañana la función de la base devuelva más cosas.
 *
 * Al entrar se muestra cuándo vence el pase, no cuántas entradas quedan: el
 * número confundía a los socios. La base lo agrega al saludo, y acá se saca.
 * Solo se avisa la última, para que no se enteren recién cuando no pueden pasar.
 */
function publicResult(r: CheckInResult): CheckInResult {
  return {
    ok: r.ok === true,
    code: r.code,
    message:
      typeof r.message === "string"
        ? r.message.replace(` Te quedan ${r.uses_remaining} entradas.`, "")
        : "",
    member_name: r.member_name ? shortName(r.member_name) : undefined,
    photo_url: r.photo_url ?? null,
    period_end: r.ok ? r.period_end : undefined,
    last_use: r.ok && r.uses_remaining === 0,
    visits_today: r.visits_today,
    is_birthday: r.is_birthday === true,
  };
}

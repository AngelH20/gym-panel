/**
 * fetch que reintenta cuando Supabase rechaza una sesión recién renovada con
 * "JWT issued at future". Es una falla conocida de PostgREST anterior a 14.18
 * (https://supabase.com/kb/troubleshooting/postgrest-error-pgrst303-jwt-issued-at-future-dc3630):
 * al segundo, el mismo pedido pasa. Se puede sacar cuando se actualice el proyecto.
 *
 * También vale para cobros y cierres: el rechazo es antes de ejecutar nada,
 * así que repetir el pedido no lo hace dos veces. Solo se repiten los rechazos de sesión.
 */
export const retryFetch: typeof fetch = async (input, init) => {
  for (const waitMs of [500, 1500]) {
    const response = await fetch(input, init);
    // PGRST303 = sesión rechazada. Va en la cabecera porque las consultas que
    // solo cuentan (HEAD) no traen cuerpo.
    if (!response.headers.get("proxy-status")?.includes("PGRST303")) return response;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    // React guarda los GET repetidos de un mismo render y devolvería otra vez
    // el rechazo; con un signal propio el pedido sale de verdad.
    init = { ...init, signal: init?.signal ?? new AbortController().signal };
  }
  return fetch(input, init);
};

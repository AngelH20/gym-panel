import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentAdminRole } from "@/lib/supabase/role";
import { getSessionClaims } from "@/lib/supabase/claims";
import type { Staff } from "@/lib/types";
import { isManagerRole } from "@/lib/roles";
import { UsersList } from "./UsersList";
import { PageHeader } from "@/components/PageHeader";

export default async function UsuariosPage() {
  const supabase = await createClient();

  // Dueño y programador. Un profesor que entre por URL directa se va de
  // vuelta al panel: esta pantalla ni aparece en su nav (PanelNav.tsx), y la
  // RLS de admins tampoco le deja ver otras cuentas
  // (sql/28_roles_programador_dueno.sql).
  // Las tres consultas salen juntas: la lista ya la filtra la RLS, y si el rol
  // no alcanza se descarta sin mostrarse. Antes la lista esperaba al rol.
  const [role, { data: staff, error }, claims] = await Promise.all([
    // Cacheado por request: el layout ya lo pidió, no es otro viaje.
    getCurrentAdminRole(),
    supabase
      .from("admins")
      .select("id, user_id, email, full_name, role, created_at")
      .order("created_at"),
    // Quién soy, para marcar "vos" en la lista. getClaims verifica el JWT
    // local (getUser iba hasta Supabase Auth) y el layout ya lo pidió:
    // cacheado por request, no es otro viaje.
    getSessionClaims(),
  ]);
  const actorRole = role;
  if (!isManagerRole(actorRole)) redirect("/panel");
  if (error) throw new Error(`Usuarios: ${error.message}`);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Usuarios"
        description={
          actorRole === "programador"
            ? "Quién puede entrar al panel y con qué rol."
            : "Quién puede entrar al panel. Podés dar de alta y borrar cuentas de profesor y de celular (QR)."
        }
      />

      <UsersList
        staff={(staff ?? []) as Staff[]}
        currentUserId={(claims?.sub as string | undefined) ?? null}
        actorRole={actorRole!}
      />
    </div>
  );
}

export const metadata: Metadata = { title: "Usuarios" };

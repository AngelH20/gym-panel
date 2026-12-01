// Crea de cero la base de prueba local (Supabase en Docker). Uso: npm run db:prueba
//
// OJO: sql/07 borra todos los socios. Por eso el SQL entra solo con "docker
// exec" a un contenedor fijo de esta compu: no hay URL ni opción para otra base.
import { execFileSync, execSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const SUPABASE = "npx supabase@3.4.0";
const CONTAINER = "supabase_db_gym-panel-prueba"; // project_id de supabase/config.toml
// Cuentas inventadas: existen solo en la base local.
const PASSWORD = "prueba-local-1234";
const ROLES = ["programador", "dueno", "profesor", "celular"];

function runSql(label, sql) {
  console.log(`  ${label}`);
  execFileSync(
    "docker",
    ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-X", "-q", "-v", "ON_ERROR_STOP=1"],
    { input: sql.replace(/\r\n/g, "\n"), stdio: ["pipe", "ignore", "inherit"] }
  );
}
const runFile = (path) => runSql(path, readFileSync(path, "utf8"));

// Borra solo los datos del proyecto local de config.toml y lo vuelve a crear.
execSync(`${SUPABASE} stop --no-backup`, { stdio: "inherit" });
execSync(`${SUPABASE} start`, { stdio: "inherit" });

const status = execSync(`${SUPABASE} status -o env`, { encoding: "utf8" });
const env = Object.fromEntries([...status.matchAll(/^(\w+)="?([^"\r\n]*)"?\r?$/gm)].map((m) => [m[1], m[2]]));
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(env.API_URL ?? "") || !env.ANON_KEY || !env.SERVICE_ROLE_KEY) {
  throw new Error("Supabase no informó una API local con sus claves. No se cargó nada.");
}

console.log("Estructura:");
// Punto de partida de la base real: los permisos iniciales que después recortan
// los scripts, y el esquema que usa sql/44 y ninguno crea.
runSql("permisos iniciales y esquema backups", `
  alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
  create schema if not exists backups;
  revoke all on schema backups from public, anon, authenticated;
`);
// 02_seed queda afuera: sql/07 borra los socios que carga.
for (const file of readdirSync("sql").filter((f) => /^\d\d_.*\.sql$/.test(f) && !f.startsWith("02_")).sort()) {
  runFile(`sql/${file}`);
}

console.log("Pruebas (antes de cargar cobros):");
for (const file of readdirSync("sql/tests").sort()) runFile(`sql/tests/${file}`);

console.log("Cuentas y datos inventados:");
const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
for (const role of ROLES) {
  const email = `${role}@prueba.local`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  const { error: insertError } = await admin
    .from("admins")
    .insert({ user_id: data.user.id, email, full_name: `Prueba ${role}`, role });
  if (insertError) throw insertError;
}
runFile("supabase/datos_prueba.sql");

// En "npm run dev" tiene prioridad sobre .env.local. "npm start" no lo usa.
writeFileSync(
  ".env.development.local",
  `# Generado por npm run db:prueba. Apunta a la base de prueba local.
NEXT_PUBLIC_SUPABASE_URL=${env.API_URL}
NEXT_PUBLIC_SUPABASE_ANON_KEY=${env.ANON_KEY}
SUPABASE_SERVICE_ROLE_KEY=${env.SERVICE_ROLE_KEY}
NEXT_PUBLIC_SITE_URL=http://localhost:3000
`
);

console.log(`\nListo: base de prueba en ${env.API_URL}. Reiniciá "npm run dev" para usarla.`);
console.log(`Cuentas: ${ROLES.map((r) => `${r}@prueba.local`).join(", ")} (contraseña en scripts/base-de-prueba.mjs).`);

// Prueba temporal: página sin datos que tarda, para ver si llega completa.
export const dynamic = "force-dynamic";
export default async function Page() {
  await new Promise((r) => setTimeout(r, 800));
  return <p>CONTENIDO-OK</p>;
}

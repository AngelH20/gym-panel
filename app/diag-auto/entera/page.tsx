import Link from "next/link";
export const dynamic = "force-dynamic";
export default async function Page() { await new Promise((r) => setTimeout(r, 800)); return <p>ENTERA-OK <Link id="ir" prefetch={false} href="/diag-auto/destino">ir</Link></p>; }

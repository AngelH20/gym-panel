import QRCode from "qrcode";

/**
 * QR del check-in como data URL de un SVG, listo para un <img src>. Se genera
 * en el servidor al cargar la pantalla y una vez por minuto en el polling de
 * RotatingQR. En SVG cuesta ~0,3 ms de CPU contra ~30 ms del PNG de 720 px
 * que se usaba antes, pesa la mitad y se ve nítido a cualquier tamaño.
 *
 * Sin token devuelve "": un QR con el token vacío se ve bien pero no sirve.
 */
export async function qrDataUrl(token: string | null): Promise<string> {
  if (!token) return "";
  // En Vercel, si falta la variable, el dominio de producción: un QR a
  // localhost se ve bien pero no abre en ningún celular.
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL ||
    (vercelHost ? `https://${vercelHost}` : "http://localhost:3000");
  const svg = await QRCode.toString(`${siteUrl}/c?t=${token}`, {
    type: "svg",
    margin: 1,
    color: { dark: "#16191A", light: "#FBFBFA" },
    errorCorrectionLevel: "M",
  });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Acordao AI | Tu palabra vale",
  description:
    "Asistente para agricultores. Compara ofertas y revisa tus pagos con audios y fotos por WhatsApp.",
  icons: { icon: { url: "/acordao-icono.png", type: "image/png", sizes: "64x64" } },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-CL">
      <body>{children}</body>
    </html>
  );
}

import type { Metadata } from "next";
import { TratoPrivado } from "./trato-privado";

export const metadata: Metadata = { title: "Comprobante del trato | Acordao AI", referrer: "no-referrer", robots: { index: false, follow: false } };

export default function Pagina() {
  return <TratoPrivado />;
}

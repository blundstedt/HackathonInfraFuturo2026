import Link from "next/link";
import type { ReactNode } from "react";
import s from "./portada.module.css";

export function CabeceraPublica({ children }: { children: ReactNode }) {
  return <header className={s.cabecera}>
    <Link href="/" className={s.firma} aria-label="Acordao AI, inicio">
      <span className="brote" aria-hidden="true" />Acordao AI
    </Link>
    <nav aria-label="Principal">{children}</nav>
  </header>;
}

import Link from "next/link";
import { ActualizarPanel } from "./actualizar-panel";

export function PaginacionPanel({
  ruta, pagina, hayMas,
}: { ruta: string; pagina: number; hayMas: boolean }) {
  return (
    <nav className="panel-atajos" aria-label="Paginación">
      {pagina > 1 && <Link prefetch={false} href={pagina === 2 ? ruta : `${ruta}?pagina=${pagina - 1}`}>Anterior</Link>}
      <span className="panel-secundario">Página {pagina}</span>
      {hayMas && <Link prefetch={false} href={`${ruta}?pagina=${pagina + 1}`}>Siguiente</Link>}
      <ActualizarPanel />
    </nav>
  );
}

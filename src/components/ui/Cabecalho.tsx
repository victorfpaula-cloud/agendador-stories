import { cx } from "./cx";

// Título de página + ações à direita.
export default function Cabecalho({
  titulo,
  subtitulo,
  acoes,
  className,
}: {
  titulo: string;
  subtitulo?: string;
  acoes?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("mb-5 flex items-start justify-between gap-3", className)}>
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{titulo}</h1>
        {subtitulo && <p className="mt-0.5 text-sm text-slate-500">{subtitulo}</p>}
      </div>
      {acoes && <div className="flex shrink-0 items-center gap-2">{acoes}</div>}
    </div>
  );
}

// Bloco com título pequeno em caixa-alta (agrupa cartões em Ajustes etc.).
export function Secao({ titulo, children, className }: { titulo?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cx("space-y-2", className)}>
      {titulo && <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">{titulo}</h2>}
      {children}
    </section>
  );
}

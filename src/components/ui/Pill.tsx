import { cx } from "./cx";

// Etiqueta de status. As cores são sempre as mesmas no app inteiro:
// verde = publicado/ativo, âmbar = agendado, vermelho = erro, cinza = pausado/fechado.
export type TomPill = "ok" | "agendado" | "erro" | "pausado" | "marca";

const TONS: Record<TomPill, string> = {
  ok: "bg-green-100 text-green-700",
  agendado: "bg-amber-100 text-amber-700",
  erro: "bg-red-100 text-red-700",
  pausado: "bg-slate-100 text-slate-500",
  marca: "bg-brand-100 text-brand-700",
};

export default function Pill({
  tom,
  children,
  className,
  ponto = true,
}: {
  tom: TomPill;
  children: React.ReactNode;
  className?: string;
  ponto?: boolean;
}) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", TONS[tom], className)}>
      {ponto && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

// Texto padrão de cada status do dia, usado nas listas.
export function rotuloDoStatus(status: "publicado" | "agendado" | "erro" | "pausado" | "fechado"): { tom: TomPill; texto: string } {
  switch (status) {
    case "publicado":
      return { tom: "ok", texto: "Publicado" };
    case "agendado":
      return { tom: "agendado", texto: "Agendado" };
    case "erro":
      return { tom: "erro", texto: "Falhou" };
    case "fechado":
      return { tom: "pausado", texto: "Dia fechado" };
    default:
      return { tom: "pausado", texto: "Pausada" };
  }
}

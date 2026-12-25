import { IconeSetaBaixo } from "./Icones";

// Explicação da tela, fechada por padrão para não empurrar o conteúdo para baixo.
export default function ComoFunciona({ children }: { children: React.ReactNode }) {
  return (
    <details className="group rounded-2xl bg-brand-50 text-sm text-slate-700">
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 px-4 font-semibold text-brand-700 [&::-webkit-details-marker]:hidden">
        Como funciona
        <IconeSetaBaixo className="h-4 w-4 transition-transform group-open:rotate-180" />
      </summary>
      <div className="px-4 pb-3">{children}</div>
    </details>
  );
}

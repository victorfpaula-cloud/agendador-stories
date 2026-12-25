"use client";

import { useEffect } from "react";

// Folha que sobe por cima da tela (no celular vem de baixo; no computador vira
// uma janela no centro). Fecha com Esc, tocando fora ou no botão Fechar.
// `manterMontada`: o conteúdo continua existindo (só escondido) quando fecha —
// usado em formulários, pra não perder o que já foi preenchido.
export default function Sheet({
  aberta,
  onFechar,
  titulo,
  children,
  manterMontada = false,
}: {
  aberta: boolean;
  onFechar: () => void;
  titulo: string;
  children: React.ReactNode;
  manterMontada?: boolean;
}) {
  useEffect(() => {
    if (!aberta) return;
    const anterior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function aoTeclar(e: KeyboardEvent) {
      if (e.key === "Escape") onFechar();
    }
    window.addEventListener("keydown", aoTeclar);
    return () => {
      document.body.style.overflow = anterior;
      window.removeEventListener("keydown", aoTeclar);
    };
  }, [aberta, onFechar]);

  if (!aberta && !manterMontada) return null;

  return (
    <div
      className="fixed inset-0 z-50 !m-0 flex items-end justify-center bg-ink/50 md:items-center md:p-6"
      hidden={!aberta}
      style={aberta ? undefined : { display: "none" }}
      onClick={onFechar}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full animate-sheet-up flex-col rounded-t-3xl bg-white text-slate-900 shadow-sheet md:max-w-lg md:rounded-3xl"
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-slate-200 md:hidden" />
        <div className="flex shrink-0 items-center justify-between gap-3 px-5 pb-2 pt-3">
          <h2 className="text-lg font-semibold tracking-tight text-ink">{titulo}</h2>
          <button
            type="button"
            onClick={onFechar}
            className="min-h-[44px] shrink-0 rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Fechar
          </button>
        </div>
        <div className="overflow-y-auto px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-1">{children}</div>
      </div>
    </div>
  );
}

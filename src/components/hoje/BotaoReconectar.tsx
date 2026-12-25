"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Sheet from "@/components/ui/Sheet";
import { chamarApi } from "@/lib/chamarApi";

// Conserto de conexão caída, direto da tela Hoje. Abre um popup antes de agir.
export default function BotaoReconectar({ contaId, nome }: { contaId: string; nome: string }) {
  const router = useRouter();
  const [aberta, setAberta] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  function fechar() {
    if (ocupado) return;
    setAberta(false);
    // Só depois de fechar: a lista tira o aviso já resolvido, e o botão some junto.
    if (ok) router.refresh();
  }

  async function reconectar() {
    setOcupado(true);
    setErro(null);
    try {
      await chamarApi(`/api/accounts/${contaId}/reconectar`, { method: "POST" });
      setOk(true);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui reconectar a conta.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setErro(null);
          setOk(false);
          setAberta(true);
        }}
        className="min-h-[44px] rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700"
      >
        Reconectar
      </button>
      <Sheet aberta={aberta} onFechar={fechar} titulo={`Reconectar ${nome}?`}>
        <p className="mb-4 text-sm text-slate-600">Renova a conexão da conta com o Instagram, sem precisar fazer login de novo.</p>
        {erro && (
          <div className="mb-3 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700 ring-1 ring-red-200">
            <p>{erro}</p>
            <a href="/api/accounts/connect" className="mt-2 inline-block font-semibold underline">
              Fazer login no Instagram de novo
            </a>
          </div>
        )}
        {ok && <p className="mb-3 rounded-xl bg-green-50 px-3 py-2 text-sm text-green-700 ring-1 ring-green-200">Conexão renovada. Os próximos já saem normalmente.</p>}
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={fechar} disabled={ocupado} className="min-h-[44px] flex-1 rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60">
            {ok ? "Fechar" : "Cancelar"}
          </button>
          {!ok && (
            <button type="button" onClick={reconectar} disabled={ocupado} className="min-h-[44px] flex-1 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
              {ocupado ? "Reconectando…" : "Confirmar e reconectar"}
            </button>
          )}
        </div>
      </Sheet>
    </>
  );
}

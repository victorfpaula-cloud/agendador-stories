"use client";

import { useState } from "react";

export default function EnviarRelatorioPorEmail({
  accountId,
  mes,
  incluirFeed,
}: {
  accountId: string;
  mes: string;
  incluirFeed: boolean;
}) {
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string } | null>(null);

  async function enviar() {
    setEnviando(true);
    setResultado(null);
    try {
      const res = await fetch(`/api/accounts/${accountId}/relatorio/enviar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mes, incluirFeed }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.erro || "Não consegui enviar o e-mail.");
      setResultado({ ok: true, texto: "Enviado pro seu e-mail." });
    } catch (err) {
      setResultado({ ok: false, texto: err instanceof Error ? err.message : "Erro ao enviar." });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
      {resultado && (
        <span className={`w-full text-sm sm:w-auto ${resultado.ok ? "text-green-700" : "text-red-700"}`}>{resultado.texto}</span>
      )}
      <a
        href={`/api/accounts/${accountId}/relatorio/pdf?mes=${mes}&feed=${incluirFeed ? 1 : 0}`}
        className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 sm:flex-none"
      >
        Baixar PDF
      </a>
      <button
        type="button"
        onClick={enviar}
        disabled={enviando}
        className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-600 hover:border-brand-400 hover:text-brand-600 disabled:opacity-60 sm:flex-none"
      >
        {enviando ? "Enviando…" : "Enviar por e-mail"}
      </button>
    </div>
  );
}

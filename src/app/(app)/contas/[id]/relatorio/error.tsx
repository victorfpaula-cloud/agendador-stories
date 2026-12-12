"use client";

import Link from "next/link";

// Se o relatório der erro, mostra o aviso na tela em vez de ficar sem resposta.
export default function ErroRelatorio({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <div className="rounded-xl2 bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <h1 className="text-lg font-semibold text-slate-900">Não consegui gerar o relatório</h1>
        <p className="mt-2 text-sm text-slate-600">
          Aconteceu um erro ao montar o relatório. Tente de novo; se continuar, avise o Victor.
        </p>
        {error?.digest ? <p className="mt-2 text-xs text-slate-400">Código: {error.digest}</p> : null}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={reset}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            Tentar de novo
          </button>
          <Link href=".." className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">
            Voltar
          </Link>
        </div>
      </div>
    </main>
  );
}

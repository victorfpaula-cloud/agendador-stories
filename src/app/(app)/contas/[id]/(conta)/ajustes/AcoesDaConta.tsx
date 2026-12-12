"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Mesmo padrão de tratamento de erro usado no resto do app: evita travar em
// silêncio se a sessão expirou ou o servidor respondeu algo inesperado.
async function chamarApi(input: string, init?: RequestInit) {
  let res: Response;
  try {
    res = await fetch(input, init);
  } catch {
    throw new Error("Sem conexão com o servidor. Verifique sua internet e tente de novo.");
  }

  if (res.status === 401 || res.redirected || res.url.includes("/login")) {
    throw new Error("Sua sessão expirou. Atualize a página e faça login de novo.");
  }

  let json: any = null;
  try {
    json = await res.json();
  } catch {
    throw new Error("O servidor respondeu de um jeito inesperado. Atualize a página e tente de novo.");
  }

  if (!res.ok) {
    throw new Error(json?.erro || "Ocorreu um erro. Tente novamente.");
  }

  return json;
}

// Ações de conexão da conta: reconectar, pausar/retomar e excluir. É a mesma
// lógica (e as mesmas confirmações) que ficava nos botões do cartão da lista de
// contas — só mudou de lugar.
export default function AcoesDaConta({ contaId, nome, ativaInicial }: { contaId: string; nome: string; ativaInicial: boolean }) {
  const router = useRouter();
  const [ativa, setAtiva] = useState(ativaInicial);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  async function alternarPausa() {
    // Pausar é fácil de clicar sem querer e a conta para de publicar tudo:
    // pede confirmação. Retomar não precisa.
    if (
      ativa &&
      !confirm(
        `Pausar a conta "${nome}"?\n\nEnquanto estiver pausada, NENHUM Story ou publicação dela sai no Instagram. Você pode retomar quando quiser.`
      )
    ) {
      return;
    }
    setCarregando(true);
    setErro(null);
    setAviso(null);
    try {
      const json = await chamarApi(`/api/accounts/${contaId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !ativa }),
      });
      setAtiva(!!json.conta?.is_active);
      router.refresh();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao atualizar a conta.");
    } finally {
      setCarregando(false);
    }
  }

  async function reconectar() {
    setCarregando(true);
    setErro(null);
    setAviso(null);
    try {
      await chamarApi(`/api/accounts/${contaId}/reconectar`, { method: "POST" });
      setAviso("Conexão renovada.");
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao reconectar a conta.");
    } finally {
      setCarregando(false);
    }
  }

  async function excluir() {
    if (!confirm(`Excluir a conta "${nome}"? Isso remove toda a rotina semanal e as mídias dela, sem volta.`)) {
      return;
    }
    setCarregando(true);
    setErro(null);
    try {
      await chamarApi(`/api/accounts/${contaId}`, { method: "DELETE" });
      router.push("/contas");
      router.refresh();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao excluir a conta.");
      setCarregando(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
      <button
        type="button"
        onClick={reconectar}
        disabled={carregando}
        title="Renova o token de acesso desta conta (usa o token configurado no servidor)"
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-slate-50 disabled:opacity-60"
      >
        <span>
          <span className="block text-sm font-semibold text-ink">Reconectar Instagram</span>
          <span className="block text-xs text-slate-500">Renova o acesso desta conta</span>
        </span>
      </button>
      <a
        href="/api/accounts/connect"
        className="flex w-full items-center justify-between gap-3 border-t border-slate-100 px-4 py-3.5 text-left hover:bg-slate-50"
      >
        <span>
          <span className="block text-sm font-semibold text-ink">Fazer login no Instagram de novo</span>
          <span className="block text-xs text-slate-500">Use se a renovação não resolver (token expirado)</span>
        </span>
      </a>
      <button
        type="button"
        onClick={alternarPausa}
        disabled={carregando}
        className="flex w-full items-center justify-between gap-3 border-t border-slate-100 px-4 py-3.5 text-left hover:bg-slate-50 disabled:opacity-60"
      >
        <span>
          <span className="block text-sm font-semibold text-ink">{ativa ? "Pausar conta" : "Retomar conta"}</span>
          <span className="block text-xs text-slate-500">
            {ativa ? "Nada é publicado enquanto estiver pausada" : "Voltar a publicar normalmente"}
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={excluir}
        disabled={carregando}
        className="flex w-full items-center justify-between gap-3 border-t border-slate-100 px-4 py-3.5 text-left hover:bg-red-50 disabled:opacity-60"
      >
        <span>
          <span className="block text-sm font-semibold text-red-600">{carregando ? "…" : "Excluir conta"}</span>
          <span className="block text-xs text-slate-500">Remove a rotina e as mídias, sem volta</span>
        </span>
      </button>
      {(aviso || erro) && (
        <div className="border-t border-slate-100 px-4 py-2.5">
          {aviso && <p className="text-xs text-green-600">{aviso}</p>}
          {erro && <p className="text-xs text-red-600">{erro}</p>}
        </div>
      )}
    </div>
  );
}

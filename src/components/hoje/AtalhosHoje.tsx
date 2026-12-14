"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Sheet from "@/components/ui/Sheet";

// Atalhos da tela Hoje. TODO botão abre antes um popup de confirmação — nada
// acontece (nem navega, nem publica) sem o "Confirmar".

export type ContaAtalho = { id: string; nome: string };
export type ContaClima = { id: string; nome: string; tipos: ("chuva" | "calor" | "frio")[] };

type Qual = "post" | "clima" | "reconectar" | null;

const ROTULO_TIPO = { chuva: "Chuva", calor: "Calor", frio: "Frio" } as const;

export default function AtalhosHoje({ contas, contasClima }: { contas: ContaAtalho[]; contasClima: ContaClima[] }) {
  const router = useRouter();
  const [qual, setQual] = useState<Qual>(null);
  const [contaId, setContaId] = useState("");
  const [tipo, setTipo] = useState<"chuva" | "calor" | "frio" | "">("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  function abrir(q: Exclude<Qual, null>) {
    const lista = q === "clima" ? contasClima : contas;
    setContaId(lista[0]?.id ?? "");
    setTipo(q === "clima" ? contasClima[0]?.tipos[0] ?? "" : "");
    setErro(null);
    setOk(null);
    setQual(q);
  }
  function fechar() {
    if (!ocupado) setQual(null);
  }

  const tiposDaConta = contasClima.find((c) => c.id === contaId)?.tipos ?? [];

  async function confirmar() {
    if (!qual || !contaId || ocupado) return;
    if (qual === "post") {
      setQual(null);
      router.push(`/contas/${contaId}/feed?novo=1&t=${Date.now()}`);
      return;
    }
    setOcupado(true);
    setErro(null);
    try {
      if (qual === "clima") {
        if (!tipo) throw new Error("Escolha o tipo de Story.");
        const r = await fetch(`/api/accounts/${contaId}/story-weather/disparar`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tipo }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro ?? "Não consegui disparar o Story.");
        setOk("Story publicado!");
      } else {
        const r = await fetch(`/api/accounts/${contaId}/reconectar`, { method: "POST" });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ?? j.erro ?? "Não consegui reconectar a conta.");
        setOk("Conexão renovada.");
      }
      router.refresh();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Algo deu errado.");
    } finally {
      setOcupado(false);
    }
  }

  const lista = qual === "clima" ? contasClima : contas;
  const titulo =
    qual === "post" ? "Criar um novo post no feed?" : qual === "clima" ? "Disparar um Story Weather agora?" : "Reconectar uma conta?";
  const descricao =
    qual === "post"
      ? "Vai abrir a tela de novo post da conta escolhida. Nada é publicado ainda."
      : qual === "clima"
        ? "Publica na hora um Story do clima no Instagram da conta. Se já saiu outro nas últimas 3 horas, o sistema recusa."
        : "Renova a conexão da conta com o Instagram, sem precisar fazer login de novo.";
  const rotuloConfirmar = qual === "post" ? "Confirmar e abrir" : qual === "clima" ? "Confirmar e publicar" : "Confirmar e reconectar";

  return (
    <>
      <section className="mb-4 grid grid-cols-3 gap-2">
        <Atalho onClick={() => abrir("post")} desabilitado={contas.length === 0} rotulo="Novo post" />
        <Atalho onClick={() => abrir("clima")} desabilitado={contasClima.length === 0} rotulo="Story Weather" />
        <Atalho onClick={() => abrir("reconectar")} desabilitado={contas.length === 0} rotulo="Reconectar" />
      </section>

      <Sheet aberta={qual !== null} onFechar={fechar} titulo={titulo}>
        <p className="mb-4 text-sm text-slate-600">{descricao}</p>

        <label className="mb-3 block">
          <span className="mb-1 block text-xs font-medium text-slate-600">Conta</span>
          <select
            value={contaId}
            disabled={ocupado || !!ok}
            onChange={(e) => {
              setContaId(e.target.value);
              if (qual === "clima") setTipo(contasClima.find((c) => c.id === e.target.value)?.tipos[0] ?? "");
            }}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-ink"
          >
            {lista.map((c) => (
              <option key={c.id} value={c.id}>{c.nome}</option>
            ))}
          </select>
        </label>

        {qual === "clima" && (
          <label className="mb-3 block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Tipo de Story</span>
            <select
              value={tipo}
              disabled={ocupado || !!ok}
              onChange={(e) => setTipo(e.target.value as "chuva" | "calor" | "frio")}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-ink"
            >
              {tiposDaConta.map((t) => (
                <option key={t} value={t}>{ROTULO_TIPO[t]}</option>
              ))}
            </select>
          </label>
        )}

        {erro && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{erro}</p>}
        {ok && <p className="mb-3 rounded-xl bg-green-50 px-3 py-2 text-sm text-green-700 ring-1 ring-green-200">{ok}</p>}

        <div className="mt-4 flex gap-2">
          <button type="button" onClick={fechar} disabled={ocupado} className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60">
            {ok ? "Fechar" : "Cancelar"}
          </button>
          {!ok && (
            <button
              type="button"
              onClick={confirmar}
              disabled={ocupado || !contaId || (qual === "clima" && !tipo)}
              className="flex-1 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {ocupado ? "Aguarde…" : rotuloConfirmar}
            </button>
          )}
        </div>
      </Sheet>
    </>
  );
}

function Atalho({ rotulo, onClick, desabilitado }: { rotulo: string; onClick: () => void; desabilitado?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={desabilitado}
      className="rounded-2xl bg-white px-2 py-3 text-center text-sm font-semibold text-brand-700 shadow-sm ring-1 ring-slate-200/70 hover:bg-brand-50 disabled:opacity-50"
    >
      {rotulo}
    </button>
  );
}

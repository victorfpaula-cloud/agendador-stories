"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Sheet from "@/components/ui/Sheet";

export type ChaveLinha = { id: string; nome: string; prefixo: string; escopo: string; criada_em: string; ultimo_uso: string | null };
export type LogLinha = { id: number; chave_nome: string | null; metodo: string; caminho: string; criada_em: string };

const fmt = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "nunca";

export default function ChavesAgentes({ inicial, base, log }: { inicial: ChaveLinha[]; base: string; log: LogLinha[] }) {
  const router = useRouter();
  const [criando, setCriando] = useState(false);
  const [nome, setNome] = useState("");
  const [escopo, setEscopo] = useState<"leitura" | "total">("leitura");
  const [nova, setNova] = useState<string | null>(null);
  const [revogar, setRevogar] = useState<ChaveLinha | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  async function criar() {
    if (ocupado || !nome.trim()) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = await fetch("/api/agentes/chaves", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nome, escopo }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.erro ?? "Não consegui criar a chave.");
      setNova(j.chave); // a lista só atualiza ao fechar (atualizar agora fecharia o aviso com a chave)
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Algo deu errado.");
    } finally {
      setOcupado(false);
    }
  }

  async function revogarConfirmado() {
    if (!revogar || ocupado) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = await fetch(`/api/agentes/chaves/${revogar.id}`, { method: "DELETE" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.erro ?? "Não consegui revogar.");
      setRevogar(null);
      router.refresh();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Algo deu errado.");
    } finally {
      setOcupado(false);
    }
  }

  function fecharCriacao() {
    if (ocupado) return;
    const criou = !!nova;
    setCriando(false);
    setNova(null);
    setNome("");
    setEscopo("leitura");
    setErro(null);
    setCopiado(false);
    if (criou) router.refresh();
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Chaves de acesso</h2>
          <button type="button" onClick={() => setCriando(true)} className="min-h-[44px] rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700">Criar chave</button>
        </div>
        {inicial.length === 0 && <p className="text-sm text-slate-500">Nenhuma chave ainda.</p>}
        <ul className="divide-y divide-slate-100">
          {inicial.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-semibold text-ink">{c.nome} <span className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${c.escopo === "total" ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600"}`}>{c.escopo === "total" ? "Controle total" : "Só leitura"}</span></p>
                <p className="text-xs text-slate-500">{c.prefixo}… · criada {fmt(c.criada_em)} · último uso: {fmt(c.ultimo_uso)}</p>
              </div>
              <button type="button" onClick={() => { setErro(null); setRevogar(c); }} className="min-h-[44px] shrink-0 rounded-xl border border-red-200 px-4 text-sm font-medium text-red-700 hover:bg-red-50">Revogar</button>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl bg-white p-4 text-sm text-slate-700 shadow-sm ring-1 ring-slate-200/70">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Como o agente usa</h2>
        <p className="mb-1"><strong>Servidor MCP:</strong> <code className="break-all rounded bg-slate-100 px-1">{base}/api/mcp</code></p>
        <p className="mb-1"><strong>API (HTTP):</strong> <code className="break-all rounded bg-slate-100 px-1">{base}/api/agente/…</code></p>
        <p className="mb-1"><strong>Documentação:</strong> <a className="inline-flex min-h-[44px] items-center text-brand-600 underline" href="/api/agente/openapi.json">/api/agente/openapi.json</a></p>
        <p className="text-xs text-slate-500">Envie a chave no cabeçalho <code>Authorization: Bearer sb_…</code>. Chave "só leitura" consulta; "controle total" também publica, edita e apaga.</p>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Ações recentes dos agentes</h2>
        {log.length === 0 && <p className="text-sm text-slate-500">Nenhuma ação ainda.</p>}
        <ul className="divide-y divide-slate-100">
          {log.map((l) => (
            <li key={l.id} className="py-2 text-xs text-slate-600">
              <span className="font-semibold text-ink">{l.chave_nome ?? "chave removida"}</span> · {l.metodo} <span className="break-all">{l.caminho}</span> · {fmt(l.criada_em)}
            </li>
          ))}
        </ul>
      </section>

      <Sheet aberta={criando} onFechar={fecharCriacao} titulo={nova ? "Chave criada" : "Criar uma chave de acesso?"}>
        {!nova ? (
          <>
            <p className="mb-3 text-sm text-slate-600">Você vê a chave uma única vez. Escolha o que o agente pode fazer.</p>
            <label className="mb-3 block">
              <span className="mb-1 block text-xs font-medium text-slate-600">Nome (para quem é a chave)</span>
              <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={60} placeholder="Muse" className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm text-ink" />
            </label>
            <fieldset className="mb-3 space-y-2">
              <legend className="mb-1 text-xs font-medium text-slate-600">O que o agente pode fazer</legend>
              <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-3 text-sm">
                <input type="radio" name="escopo" checked={escopo === "leitura"} onChange={() => setEscopo("leitura")} className="mt-0.5 h-5 w-5 shrink-0" />
                <span><strong>Só leitura</strong><br /><span className="text-xs text-slate-500">Consulta agenda, erros, resultados e configurações.</span></span>
              </label>
              <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
                <input type="radio" name="escopo" checked={escopo === "total"} onChange={() => setEscopo("total")} className="mt-0.5 h-5 w-5 shrink-0" />
                <span><strong>Controle total</strong><br /><span className="text-xs text-slate-600">Também posta, agenda, edita e apaga: tudo que o app faz, menos excluir conta, gerenciar chaves e conectar o Meta. Quem tiver essa chave publica no Instagram das contas.</span></span>
              </label>
            </fieldset>
            {erro && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{erro}</p>}
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={fecharCriacao} disabled={ocupado} className="min-h-[48px] flex-1 rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancelar</button>
              <button type="button" onClick={criar} disabled={ocupado || !nome.trim()} className="min-h-[48px] flex-1 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">{ocupado ? "Aguarde…" : "Confirmar e criar"}</button>
            </div>
          </>
        ) : (
          <>
            <p className="mb-2 text-sm text-slate-600">Copie agora e entregue ao agente. <strong>Ela não aparece de novo.</strong></p>
            <code className="mb-3 block break-all rounded-xl bg-slate-100 p-3 text-xs text-ink">{nova}</code>
            <div className="flex gap-2">
              <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(nova); setCopiado(true); } catch { /* copie à mão */ } }} className="min-h-[48px] flex-1 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700">{copiado ? "Copiada!" : "Copiar"}</button>
              <button type="button" onClick={fecharCriacao} className="min-h-[48px] flex-1 rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Já guardei</button>
            </div>
          </>
        )}
      </Sheet>

      <Sheet aberta={!!revogar} onFechar={() => !ocupado && setRevogar(null)} titulo="Revogar esta chave?">
        <p className="mb-3 text-sm text-slate-600">
          A chave <strong>{revogar?.nome}</strong> deixa de funcionar na hora. Qualquer agente que a use perde o acesso.
        </p>
        {erro && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{erro}</p>}
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={() => setRevogar(null)} disabled={ocupado} className="min-h-[48px] flex-1 rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancelar</button>
          <button type="button" onClick={revogarConfirmado} disabled={ocupado} className="min-h-[48px] flex-1 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">{ocupado ? "Aguarde…" : "Confirmar e revogar"}</button>
        </div>
      </Sheet>
    </div>
  );
}

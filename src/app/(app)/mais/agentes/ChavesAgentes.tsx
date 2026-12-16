"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Sheet from "@/components/ui/Sheet";

export type ChaveLinha = { id: string; nome: string; prefixo: string; criada_em: string; ultimo_uso: string | null };

const fmt = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "nunca";

export default function ChavesAgentes({ inicial, base }: { inicial: ChaveLinha[]; base: string }) {
  const router = useRouter();
  const [criando, setCriando] = useState(false);
  const [nome, setNome] = useState("");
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
      const r = await fetch("/api/agentes/chaves", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nome }) });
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
    setErro(null);
    setCopiado(false);
    if (criou) router.refresh();
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Chaves de acesso</h2>
          <button type="button" onClick={() => setCriando(true)} className="rounded-xl bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700">Criar chave</button>
        </div>
        {inicial.length === 0 && <p className="text-sm text-slate-500">Nenhuma chave ainda.</p>}
        <ul className="divide-y divide-slate-100">
          {inicial.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{c.nome}</p>
                <p className="text-xs text-slate-500">{c.prefixo}… · criada {fmt(c.criada_em)} · último uso: {fmt(c.ultimo_uso)}</p>
              </div>
              <button type="button" onClick={() => { setErro(null); setRevogar(c); }} className="rounded-xl border border-red-200 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50">Revogar</button>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl bg-white p-4 text-sm text-slate-700 shadow-sm ring-1 ring-slate-200/70">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Como o agente usa</h2>
        <p className="mb-1"><strong>Servidor MCP:</strong> <code className="break-all rounded bg-slate-100 px-1">{base}/api/mcp</code></p>
        <p className="mb-1"><strong>API (HTTP):</strong> <code className="break-all rounded bg-slate-100 px-1">{base}/api/agente/…</code></p>
        <p className="mb-1"><strong>Documentação:</strong> <a className="text-brand-600 underline" href="/api/agente/openapi.json">/api/agente/openapi.json</a></p>
        <p className="text-xs text-slate-500">Envie a chave no cabeçalho <code>Authorization: Bearer sb_…</code>. Tudo é somente leitura: o agente consulta, não publica nem altera nada.</p>
      </section>

      <Sheet aberta={criando} onFechar={fecharCriacao} titulo={nova ? "Chave criada" : "Criar uma chave de acesso?"}>
        {!nova ? (
          <>
            <p className="mb-3 text-sm text-slate-600">A chave deixa um agente consultar o app (só leitura). Você a vê uma única vez.</p>
            <label className="mb-3 block">
              <span className="mb-1 block text-xs font-medium text-slate-600">Nome (para quem é a chave)</span>
              <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={60} placeholder="Muse" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-ink" />
            </label>
            {erro && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{erro}</p>}
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={fecharCriacao} disabled={ocupado} className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancelar</button>
              <button type="button" onClick={criar} disabled={ocupado || !nome.trim()} className="flex-1 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">{ocupado ? "Aguarde…" : "Confirmar e criar"}</button>
            </div>
          </>
        ) : (
          <>
            <p className="mb-2 text-sm text-slate-600">Copie agora e entregue ao agente. <strong>Ela não aparece de novo.</strong></p>
            <code className="mb-3 block break-all rounded-xl bg-slate-100 p-3 text-xs text-ink">{nova}</code>
            <div className="flex gap-2">
              <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(nova); setCopiado(true); } catch { /* copie à mão */ } }} className="flex-1 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">{copiado ? "Copiada!" : "Copiar"}</button>
              <button type="button" onClick={fecharCriacao} className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Já guardei</button>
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
          <button type="button" onClick={() => setRevogar(null)} disabled={ocupado} className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancelar</button>
          <button type="button" onClick={revogarConfirmado} disabled={ocupado} className="flex-1 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">{ocupado ? "Aguarde…" : "Confirmar e revogar"}</button>
        </div>
      </Sheet>
    </div>
  );
}

"use client";

import { cx } from "@/components/ui/cx";
import { MAX_HASHTAGS, MAX_LEGENDA, contarHashtags, tamanhoDaLegenda } from "@/lib/legenda";
import CampoDataHora from "./CampoDataHora";

// Campos iguais no Novo post e na edição de um post do Feed.

export function CampoLegenda({ value, onChange, disabled }: { value: string; onChange: (valor: string) => void; disabled: boolean }) {
  const tamanho = tamanhoDaLegenda(value);
  const passou = tamanho > MAX_LEGENDA;
  const hashtags = contarHashtags(value);
  return (
    <div>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-slate-500">Legenda</span>
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          rows={4}
          placeholder="Legenda do post (opcional)"
          aria-invalid={passou}
          className={cx("block w-full rounded-xl border px-3 py-2.5 text-sm", passou ? "border-red-400" : "border-slate-300")}
        />
      </label>
      <p className={cx("mt-1 text-right text-xs tabular-nums", passou ? "font-semibold text-red-600" : "text-slate-500")}>
        {tamanho.toLocaleString("pt-BR")}/{MAX_LEGENDA.toLocaleString("pt-BR")}
      </p>
      {hashtags > MAX_HASHTAGS && <p className="text-xs text-amber-700">São {hashtags} hashtags. Com mais de {MAX_HASHTAGS}, o Instagram pode recusar o post.</p>}
    </div>
  );
}

// Colaboradores (collab): o @ é digitado a cada publicação.
export function CampoColaboradores({ value, onChange, disabled }: { value: string; onChange: (valor: string) => void; disabled: boolean }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-500">Colaborador / collab (opcional)</span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder="@usuario (até 3, separados por vírgula)"
        className="h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
      />
      <span className="mt-1 block text-xs text-slate-500">
        O convite de collab sai junto com a publicação; a outra conta precisa aceitar no Instagram. Se o Instagram recusar o convite, o post sai normalmente, sem o collab, e você recebe um e-mail avisando.
      </span>
    </label>
  );
}

export type ContaParaEscolher = { id: string; name: string; ig_username: string | null; nota?: string; travada?: boolean };

export function EscolherContas({ contas, escolhidas, onChange, disabled }: { contas: ContaParaEscolher[]; escolhidas: string[]; onChange: (ids: string[]) => void; disabled: boolean }) {
  const n = escolhidas.length;
  return (
    <div>
      <span className="mb-1 block text-xs font-medium text-slate-500">Contas · {n === 0 ? "nenhuma escolhida" : n === 1 ? "1 escolhida" : `${n} escolhidas`}</span>
      <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-300 p-1.5">
        {contas.length === 0 && <p className="px-1.5 py-1 text-xs text-slate-400">Nenhuma conta ativa disponível.</p>}
        {contas.map((conta) => (
          <label key={conta.id} className={cx("flex min-h-[44px] items-center gap-3 rounded-lg px-2 py-1 text-sm", conta.travada ? "opacity-70" : "cursor-pointer hover:bg-slate-50")}>
            <input
              type="checkbox"
              checked={escolhidas.includes(conta.id)}
              onChange={(e) => onChange(e.target.checked ? [...escolhidas, conta.id] : escolhidas.filter((id) => id !== conta.id))}
              disabled={disabled || conta.travada}
              className="h-5 w-5 shrink-0 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            <span className="min-w-0 break-words text-slate-700">
              {conta.name.trim()}
              {conta.ig_username ? ` (@${conta.ig_username})` : ""}
              {conta.nota && <span className="block text-xs text-slate-500">{conta.nota}</span>}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

// Data e horário ou "Publicar agora" (sai na próxima rodada do motor, em até 5 min):
// ligar um desliga o outro.
export function QuandoSai({ dataHora, publicarAgora, onChange, disabled }: { dataHora: string; publicarAgora: boolean; onChange: (dataHora: string, publicarAgora: boolean) => void; disabled: boolean }) {
  return (
    <>
      <div className={cx(publicarAgora && "opacity-50")}>
        <span className="mb-1 block text-xs font-medium text-slate-500">Data e horário</span>
        <CampoDataHora value={dataHora} onChange={(valor) => onChange(valor, valor ? false : publicarAgora)} disabled={disabled || publicarAgora} />
      </div>
      <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200">
        <input
          type="checkbox"
          checked={publicarAgora}
          onChange={(e) => onChange(e.target.checked ? "" : dataHora, e.target.checked)}
          disabled={disabled}
          className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
        />
        <span className="text-slate-700">
          <strong>Publicar agora</strong>
          <span className="block text-xs text-slate-500">Sai em até 5 minutos, sem escolher horário.</span>
        </span>
      </label>
    </>
  );
}

export function AvisoDeErro({ texto }: { texto: string | null }) {
  if (!texto) return null;
  return <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{texto}</p>;
}

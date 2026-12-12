import { nomeDia } from "@/lib/days";

export type ResumoDoDia = { total: number; postados: number; erros: number; fechado?: boolean };
export type ResumoStoryEngine = { agendados: number; postados: number };

// Quadro com o resumo de hoje: uma barra só que soma tudo do dia —
// verde = Stories da semana fixa já postados, roxo = Story Engine já postado,
// vermelho = erros dos agendados. Como sempre calcula em cima do dia atual (via
// agoraEmSaoPaulo no servidor), zera sozinho na virada da meia-noite.
// (Mesma conta que o painel antigo da lista de contas; só mudou o visual.)
export default function ProgressoDoDia({
  resumo,
  engine,
  diaHoje,
  pausada,
  escuro = false,
}: {
  resumo: ResumoDoDia;
  engine: ResumoStoryEngine | undefined;
  diaHoje: number;
  pausada: boolean;
  // true quando fica sobre fundo escuro (cabeçalho da conta).
  escuro?: boolean;
}) {
  const caixa = escuro ? "bg-white/10 text-white/70" : "bg-slate-50 text-slate-400";
  // Conta pausada não publica nada: mostrar "0 de 7 postados" enganava.
  if (pausada) {
    return <div className={`mt-3 rounded-xl px-3 py-2 text-xs ${caixa}`}>{nomeDia(diaHoje)} · conta pausada, nada é publicado</div>;
  }
  if (resumo.fechado) {
    return <div className={`mt-3 rounded-xl px-3 py-2 text-xs ${caixa}`}>{nomeDia(diaHoje)} · dia fechado, nada é publicado hoje</div>;
  }

  const agendados = resumo.total;
  const engineTotal = engine?.agendados ?? 0;
  const total = agendados + engineTotal;
  const postadosAgendados = Math.min(resumo.postados, agendados);
  const postadosEngine = Math.min(engine?.postados ?? 0, engineTotal);
  const erros = resumo.erros;

  if (total === 0) {
    return <div className={`mt-3 rounded-xl px-3 py-2 text-xs ${caixa}`}>{nomeDia(diaHoje)} · nenhum horário agendado hoje</div>;
  }

  const pct = (n: number, de: number) => (de > 0 ? Math.min(100, (n / de) * 100) : 0);
  const pctErro = Math.min(100 - pct(postadosAgendados, agendados), pct(erros, agendados));
  const postados = postadosAgendados + postadosEngine;
  const trilhoVerde = escuro ? "bg-green-500/25" : "bg-green-100";
  const trilhoRoxo = escuro ? "bg-violet-400/25" : "bg-violet-100";

  // A barra é dividida em duas zonas, uma por tipo (verde = semana fixa,
  // roxo = Story Engine), cada uma do tamanho da sua parte do dia e enchendo
  // conforme os Stories dela saem. Só um tipo = barra inteira da cor dele.
  return (
    <div className={`mt-3 rounded-xl px-3 py-2.5 text-xs ${escuro ? "bg-white/10" : "bg-slate-50"}`}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className={`font-semibold ${escuro ? "text-white" : "text-slate-600"}`}>{nomeDia(diaHoje)}</span>
        <span className={escuro ? "text-white/70" : "text-slate-500"}>
          {postados} de {total} postados
          {erros > 0 && <span className={escuro ? "text-red-300" : "text-red-500"}> · {erros} com erro</span>}
        </span>
      </div>
      <div className="flex h-2 w-full gap-0.5">
        {agendados > 0 && (
          <div className={`flex overflow-hidden rounded-full ${trilhoVerde}`} style={{ width: `${(agendados / total) * 100}%` }}>
            <div className="h-full bg-green-500 transition-all" style={{ width: `${pct(postadosAgendados, agendados)}%` }} />
            <div className="h-full bg-red-500 transition-all" style={{ width: `${pctErro}%` }} />
          </div>
        )}
        {engineTotal > 0 && (
          <div className={`flex overflow-hidden rounded-full ${trilhoRoxo}`} style={{ width: `${(engineTotal / total) * 100}%` }}>
            <div className="h-full bg-violet-500 transition-all" style={{ width: `${pct(postadosEngine, engineTotal)}%` }} />
          </div>
        )}
      </div>
      <div className={`mt-1.5 flex gap-3 text-[11px] ${escuro ? "text-white/60" : "text-slate-400"}`}>
        {agendados > 0 && (
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
            {postadosAgendados}/{agendados} semana fixa
          </span>
        )}
        {engineTotal > 0 && (
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-violet-500" />
            {postadosEngine}/{engineTotal} Story Engine
          </span>
        )}
      </div>
    </div>
  );
}

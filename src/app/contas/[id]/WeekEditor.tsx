"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { DIAS_SEMANA } from "@/lib/days";
import { prepararImagem } from "@/lib/imagemCliente";
import { confirmarProporcaoStory } from "@/lib/proporcao";
import { enviarMidiaDireto } from "@/lib/uploadDireto";
import { gerarThumbnail } from "@/lib/thumbnail";
import type { ScheduleSlot } from "@/types/database";
import { IconeStoryEngine } from "./ContaTabs";

// Um horário configurado no Story Engine (categoria ativa + horário
// ativo) — só pra mostrar o "containerzinho fantasma" na tela de Stories
// normal (pedido do Victor em 26/09/2026), sem imagem própria (a mídia só
// é escolhida na hora que o robô roda, ver /contas/[id]/stories-ciclo).
export type StoryEngineSlot = {
  id: string;
  horario: string; // "HH:MM:SS"
  categoriaNome: string;
  diasSemana: number[]; // 1 = segunda ... 7 = domingo
};

// Um dia de um Agendamento Único (linhas do mesmo agendamento dividem grupo_id).
export type UnicoLinha = {
  id: string;
  grupo_id: string;
  dia: string; // "AAAA-MM-DD"
  scheduled_at: string;
  status: "pending" | "publishing" | "success" | "error";
  error_message: string | null;
  thumbnail_data_url: string | null;
};

const BUCKET_STORIES = "story-media";

type StatusHoje = "success" | "error" | "pendente";

const LINHAS_MINIMAS = 5;

// Faz a chamada e trata com segurança os casos em que a resposta não é o JSON
// esperado (ex: sessão expirou e o servidor devolveu a página de login em HTML).
// Sem isso, o app ficava travado silenciosamente em "Salvando…" sem avisar nada.
async function chamarApi(input: string, init?: RequestInit) {
  let res: Response;
  try {
    res = await fetch(input, init);
  } catch {
    throw new Error("Sem conexão com o servidor. Verifique sua internet e tente de novo.");
  }

  if (res.status === 401 || res.redirected || res.url.includes("/login")) {
    throw new Error("Sua sessão expirou. Atualize a página e faça login de novo antes de salvar.");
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

export default function WeekEditor({
  accountId,
  initialSlots,
  diaHoje,
  logsHoje,
  storyEngineSlots,
  storyEngineStatusHoje,
  unicosIniciais,
}: {
  unicosIniciais: UnicoLinha[];
  accountId: string;
  initialSlots: ScheduleSlot[];
  diaHoje: number;
  logsHoje: Record<string, "success" | "error">;
  storyEngineSlots: StoryEngineSlot[];
  storyEngineStatusHoje: Record<string, "success" | "error">;
}) {
  const router = useRouter();
  const [slots, setSlots] = useState<ScheduleSlot[]>(initialSlots);
  const [linhasExtras, setLinhasExtras] = useState<Record<number, number>>({});
  const [atualizando, setAtualizando] = useState(false);
  const [unicos, setUnicos] = useState<UnicoLinha[]>(unicosIniciais);

  function atualizarAgora() {
    setAtualizando(true);
    router.refresh();
    // O router.refresh() não avisa quando termina, então só tira o "Atualizando…"
    // depois de um tempinho — é só um feedback visual, não trava nada.
    setTimeout(() => setAtualizando(false), 1000);
  }

  function adicionarLinha(dia: number) {
    setLinhasExtras((atual) => ({ ...atual, [dia]: (atual[dia] ?? 0) + 1 }));
  }

  function aoSalvarNovo(slot: ScheduleSlot) {
    setSlots((atual) => [...atual, slot]);
  }

  function aoAtualizar(slot: ScheduleSlot) {
    setSlots((atual) => atual.map((s) => (s.id === slot.id ? slot : s)));
  }

  function aoRemover(slotId: string) {
    setSlots((atual) => atual.filter((s) => s.id !== slotId));
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between text-xs text-slate-400">
        <p>
          A bolinha de status (
          <span className="text-amber-500">●</span> aguardando ·{" "}
          <span className="text-green-500">●</span> publicado ·{" "}
          <span className="text-red-500">●</span> erro) só aparece no dia de hoje —
          nos outros dias ainda não houve nenhuma tentativa.
        </p>
        <button
          type="button"
          onClick={atualizarAgora}
          disabled={atualizando}
          className="ml-3 shrink-0 rounded-md border border-slate-200 px-2.5 py-1 font-medium text-slate-500 hover:border-brand-300 hover:text-brand-600 disabled:opacity-60"
        >
          {atualizando ? "Atualizando…" : "↻ Atualizar"}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-3">
        {DIAS_SEMANA.map((dia) => {
          const doDia = slots
            .filter((s) => s.day_of_week === dia.value)
            .sort((a, b) => a.time_of_day.localeCompare(b.time_of_day));

          const fantasmasDoDia = storyEngineSlots.filter((s) => s.diasSemana.includes(dia.value));

          // Mistura os horários reais com os "fantasma" do Story Engine, na
          // mesma ordem por horário — pedido do Victor: um containerzinho a
          // mais junto dos que já existem, não uma lista separada.
          const itensDoDia: ({ tipo: "real"; slot: ScheduleSlot } | { tipo: "fantasma"; item: StoryEngineSlot })[] = [
            ...doDia.map((slot) => ({ tipo: "real" as const, slot })),
            ...fantasmasDoDia.map((item) => ({ tipo: "fantasma" as const, item })),
          ].sort((a, b) => {
            const horaA = a.tipo === "real" ? a.slot.time_of_day : a.item.horario;
            const horaB = b.tipo === "real" ? b.slot.time_of_day : b.item.horario;
            return horaA.localeCompare(horaB);
          });

          const totalLinhas = Math.max(LINHAS_MINIMAS, doDia.length) + (linhasExtras[dia.value] ?? 0);
          const linhasVaziasQtd = Math.max(0, totalLinhas - doDia.length);
          const ehHoje = dia.value === diaHoje;

          return (
            <section key={dia.value} className="rounded-xl2 bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <h2 className="mb-3 flex items-center gap-2 font-semibold text-slate-900">
                {dia.label}
                {ehHoje && (
                  <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-600">
                    hoje
                  </span>
                )}
              </h2>

              <div className="space-y-2">
                {itensDoDia.map((item) =>
                  item.tipo === "real" ? (
                    <LinhaSalva
                      key={item.slot.id}
                      slot={item.slot}
                      onAtualizar={aoAtualizar}
                      onRemover={aoRemover}
                      status={ehHoje ? logsHoje[item.slot.id] ?? "pendente" : undefined}
                    />
                  ) : (
                    <LinhaFantasmaStoryEngine
                      key={item.item.id}
                      item={item.item}
                      status={ehHoje ? storyEngineStatusHoje[item.item.id] ?? "pendente" : undefined}
                    />
                  )
                )}

                {Array.from({ length: linhasVaziasQtd }).map((_, i) => (
                  <LinhaNova
                    key={`${dia.value}-nova-${i}`}
                    accountId={accountId}
                    diaSemana={dia.value}
                    onSalvo={aoSalvarNovo}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={() => adicionarLinha(dia.value)}
                className="mt-3 text-sm font-medium text-brand-600 hover:text-brand-700"
              >
                + Adicionar horário
              </button>
            </section>
          );
        })}

        <AgendamentoUnico
          accountId={accountId}
          unicos={unicos}
          onCriado={(linhas) => setUnicos((u) => [...u, ...linhas])}
          onCancelado={(grupoId) => setUnicos((u) => u.filter((l) => l.grupo_id !== grupoId || l.status !== "pending"))}
        />
      </div>
    </div>
  );
}

const fmtDia = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit" }).format(d).replace(".", "");
};
const fmtHora = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

// Agendamento por período: mesmo teto do servidor (ver /api/accounts/[id]/story-unico).
const MAX_DIAS_PERIODO = 60;

// Quantos dias há de `de` até `ate`, contando os dois (AAAA-MM-DD). Passa de
// meio-dia UTC pra nunca errar por fuso/horário de verão.
function diasEntre(de: string, ate: string): number | null {
  const dif = (Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000;
  return Number.isNaN(dif) ? null : Math.round(dif) + 1;
}

// "Hoje" em São Paulo, como AAAA-MM-DD — pro calendário não deixar escolher
// dia que já passou.
function hojeLocalISO(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date()
  );
}

// Nova "aba" ao lado do domingo: um Story com data/horário e de 1 a 7 dias
// seguidos (posta uma vez por dia nesse horário e depois para).
function AgendamentoUnico({
  accountId,
  unicos,
  onCriado,
  onCancelado,
}: {
  accountId: string;
  unicos: UnicoLinha[];
  onCriado: (linhas: UnicoLinha[]) => void;
  onCancelado: (grupoId: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [inputKey, setInputKey] = useState(0);
  const [data, setData] = useState("");
  const [hora, setHora] = useState("");
  const [dias, setDias] = useState(1);
  // "dias" = N dias seguidos a partir da data; "periodo" = de uma data até outra.
  const [modo, setModo] = useState<"dias" | "periodo">("dias");
  const [ate, setAte] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  const totalPeriodo = modo === "periodo" && data && ate ? diasEntre(data, ate) : null;

  async function agendar() {
    setErro(null);
    setOk(false);
    if (!file || !data || !hora) {
      setErro("Escolha a mídia, a data e o horário.");
      return;
    }
    if (modo === "periodo") {
      if (!ate) {
        setErro("Escolha a data final do período.");
        return;
      }
      if (totalPeriodo === null || totalPeriodo < 1) {
        setErro("A data final precisa ser igual ou depois da data inicial.");
        return;
      }
      if (totalPeriodo > MAX_DIAS_PERIODO) {
        setErro(`O período pode ter no máximo ${MAX_DIAS_PERIODO} dias.`);
        return;
      }
    }
    if (!(await confirmarProporcaoStory([file]))) return;
    setEnviando(true);
    try {
      const arquivoFinal = await prepararImagem(file);
      const media = await enviarMidiaDireto(arquivoFinal, { bucket: BUCKET_STORIES, pasta: `unico/${accountId}` });
      const thumbnailDataUrl = await gerarThumbnail(arquivoFinal);
      const json = await chamarApi(`/api/accounts/${accountId}/story-unico`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data,
          hora,
          ...(modo === "periodo" ? { ate } : { dias }),
          media: { ...media, thumbnailDataUrl },
        }),
      });
      onCriado(json.linhas as UnicoLinha[]);
      setFile(null);
      setInputKey((k) => k + 1);
      setData("");
      setHora("");
      setDias(1);
      setAte("");
      setOk(true);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao agendar.");
    } finally {
      setEnviando(false);
    }
  }

  async function cancelar(grupoId: string) {
    if (!confirm("Cancelar os dias que ainda não saíram desse agendamento?")) return;
    try {
      await chamarApi(`/api/story-unico/${grupoId}`, { method: "DELETE" });
      onCancelado(grupoId);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao cancelar.");
    }
  }

  // Agrupa as linhas por agendamento.
  const grupos = new Map<string, UnicoLinha[]>();
  for (const l of unicos) grupos.set(l.grupo_id, [...(grupos.get(l.grupo_id) ?? []), l]);
  const visiveis = Array.from(grupos.entries()).filter(([, ls]) =>
    ls.some((l) => l.status === "pending" || l.status === "publishing" || l.status === "error")
  );

  return (
    <section className="rounded-xl2 bg-white p-4 shadow-sm ring-1 ring-brand-200">
      <h2 className="mb-1 font-semibold text-slate-900">Agendamento Único</h2>
      <p className="mb-3 text-xs text-slate-500">
        Um Story em uma data específica, repetido de 1 a 7 dias seguidos — ou por período, de uma data até outra, todos
        os dias no mesmo horário. Depois disso, não posta mais.
      </p>

      <div className="space-y-2">
        <input
          key={inputKey}
          type="file"
          accept="image/*,video/*"
          disabled={enviando}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="block w-full text-xs text-slate-500 file:mr-2 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-brand-700"
        />
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
          {([
            ["dias", "Dias seguidos"],
            ["periodo", "Por período"],
          ] as const).map(([valor, rotulo]) => (
            <button
              key={valor}
              type="button"
              onClick={() => setModo(valor)}
              disabled={enviando}
              className={`rounded-md px-2 py-1.5 transition ${modo === valor ? "bg-white text-brand-700 shadow-sm" : "text-slate-500"}`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-slate-500">
            {modo === "periodo" ? "De (data inicial)" : "Data"}
            <input
              type="date"
              value={data}
              min={hojeLocalISO()}
              onChange={(e) => setData(e.target.value)}
              disabled={enviando}
              className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            />
          </label>
          <label className="block text-xs text-slate-500">
            Horário
            <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} disabled={enviando} className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
          </label>
        </div>
        {modo === "periodo" ? (
          <>
            <label className="block text-xs text-slate-500">
              Até (data final, inclusive)
              <input
                type="date"
                value={ate}
                min={data || hojeLocalISO()}
                onChange={(e) => setAte(e.target.value)}
                disabled={enviando}
                className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
              />
            </label>
            {totalPeriodo !== null && totalPeriodo >= 1 && hora && (
              <p className="rounded-md bg-brand-50 px-2.5 py-1.5 text-xs text-brand-700">
                Vai postar <strong>{totalPeriodo} {totalPeriodo === 1 ? "Story" : "Stories"}</strong>: de {fmtDia(data)} a{" "}
                {fmtDia(ate)}, todos os dias às {hora}.
              </p>
            )}
          </>
        ) : (
          <label className="block text-xs text-slate-500">
            Quantos dias seguidos
            <select value={dias} onChange={(e) => setDias(Number(e.target.value))} disabled={enviando} className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm">
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? "1 dia (só nessa data)" : `${n} dias seguidos`}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" onClick={agendar} disabled={enviando} className="w-full rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">
          {enviando ? "Agendando…" : "Agendar"}
        </button>
        {erro && <p className="text-xs text-red-600">{erro}</p>}
        {ok && <p className="text-xs text-green-700">✓ Agendado! Aparece na lista abaixo.</p>}
      </div>

      {visiveis.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
          <p className="text-xs font-medium text-slate-600">Agendamentos únicos</p>
          {visiveis.map(([grupoId, ls]) => {
            const ordenadas = [...ls].sort((a, b) => a.dia.localeCompare(b.dia));
            const postados = ordenadas.filter((l) => l.status === "success").length;
            const temPendente = ordenadas.some((l) => l.status === "pending");
            return (
              <div key={grupoId} className="rounded-lg bg-slate-50 p-2 text-xs text-slate-600 ring-1 ring-slate-200">
                <div className="flex items-center gap-2">
                  {ordenadas[0].thumbnail_data_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={ordenadas[0].thumbnail_data_url} alt="" className="h-10 w-7 rounded object-cover" />
                  )}
                  <div className="flex-1">
                    <strong>{fmtHora(ordenadas[0].scheduled_at)}</strong> · {ordenadas.length} {ordenadas.length === 1 ? "dia" : "dias"} · {postados} de {ordenadas.length} postados
                  </div>
                  {temPendente && (
                    <button onClick={() => cancelar(grupoId)} className="text-red-600 underline">
                      cancelar
                    </button>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {ordenadas.map((l) => (
                    <span
                      key={l.id}
                      title={l.error_message ?? undefined}
                      className={`rounded-full px-2 py-0.5 ${l.status === "success" ? "bg-green-100 text-green-700" : l.status === "error" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}
                    >
                      {fmtDia(l.dia)}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function LinhaSalva({
  slot,
  onAtualizar,
  onRemover,
  status,
}: {
  slot: ScheduleSlot;
  onAtualizar: (slot: ScheduleSlot) => void;
  onRemover: (id: string) => void;
  status?: StatusHoje;
}) {
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function trocarHorario(novoHorario: string) {
    setCarregando(true);
    setErro(null);
    try {
      const json = await chamarApi(`/api/slots/${slot.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ time_of_day: novoHorario }),
      });
      onAtualizar(json.slot);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao salvar horário.");
    } finally {
      setCarregando(false);
    }
  }

  async function trocarMidia(file: File) {
    if (!(await confirmarProporcaoStory([file]))) return;
    setCarregando(true);
    setErro(null);
    try {
      const arquivoFinal = await prepararImagem(file);
      const media = await enviarMidiaDireto(arquivoFinal, { bucket: BUCKET_STORIES, pasta: slot.account_id });
      const thumbnailDataUrl = await gerarThumbnail(arquivoFinal);
      const json = await chamarApi(`/api/slots/${slot.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ media: { ...media, thumbnailDataUrl } }),
      });
      onAtualizar(json.slot);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao trocar mídia.");
    } finally {
      setCarregando(false);
    }
  }

  async function remover() {
    if (!confirm("Remover este horário da rotina?")) return;
    setCarregando(true);
    setErro(null);
    try {
      await chamarApi(`/api/slots/${slot.id}`, { method: "DELETE" });
      onRemover(slot.id);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao remover.");
      setCarregando(false);
    }
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
      <div className="flex items-center gap-2">
        {status && <BolinhaStatus status={status} />}
        <MiniaturaMidia url={slot.media_url} tipo={slot.media_type} thumbnailDataUrl={slot.thumbnail_data_url} />

        <input
          type="time"
          defaultValue={slot.time_of_day.slice(0, 5)}
          onChange={(e) => trocarHorario(e.target.value)}
          disabled={carregando}
          className="rounded-md border border-slate-300 px-2 py-1 text-sm"
        />

        <label className="cursor-pointer text-xs font-medium text-brand-600 hover:text-brand-700">
          Trocar mídia
          <input
            type="file"
            accept="image/*,video/*"
            className="hidden"
            disabled={carregando}
            onChange={(e) => e.target.files?.[0] && trocarMidia(e.target.files[0])}
          />
        </label>

        <button
          type="button"
          onClick={remover}
          disabled={carregando}
          className="ml-auto text-xs text-red-500 hover:text-red-700"
        >
          {carregando ? "…" : "Remover"}
        </button>
      </div>
      {erro && <p className="mt-1 text-xs text-red-600">{erro}</p>}
    </div>
  );
}

// Containerzinho fantasma do Story Engine — só um aviso visual do que vai
// ser postado naquele dia, sem mídia (a imagem só é escolhida na hora que
// o robô roda) e sem botão de editar/remover (isso é feito na aba do Story
// Engine). Igual aos horários normais, a bolinha de status só aparece no
// dia de hoje. Mesmas 4 colunas de LinhaSalva (ícone, horário, rótulo,
// texto à direita) — só assim o horário fica alinhado de verdade com os
// outros itens (mesma caixinha, mesmo padding, não só texto solto).
function LinhaFantasmaStoryEngine({ item, status }: { item: StoryEngineSlot; status?: StatusHoje }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/60 p-2.5">
      <div className="flex items-center gap-2">
        {status && <BolinhaStatus status={status} />}
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-indigo-50 text-indigo-500">
          <IconeStoryEngine className="h-5 w-5" />
        </span>
        <span className="rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-700">
          {item.horario.slice(0, 5)}
        </span>
        <span className="text-xs font-medium text-indigo-600">Story Engine</span>
        <span className="ml-auto min-w-0 shrink truncate text-xs text-slate-500">{item.categoriaNome}</span>
      </div>
    </div>
  );
}

function LinhaNova({
  accountId,
  diaSemana,
  onSalvo,
}: {
  accountId: string;
  diaSemana: number;
  onSalvo: (slot: ScheduleSlot) => void;
}) {
  const [horario, setHorario] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function salvar() {
    if (!horario || !file) {
      setErro("Escolha o horário e a mídia antes de salvar.");
      return;
    }
    if (!(await confirmarProporcaoStory([file]))) return;
    setCarregando(true);
    setErro(null);

    try {
      const arquivoFinal = await prepararImagem(file);
      const media = await enviarMidiaDireto(arquivoFinal, { bucket: BUCKET_STORIES, pasta: accountId });
      const thumbnailDataUrl = await gerarThumbnail(arquivoFinal);

      const json = await chamarApi(`/api/accounts/${accountId}/slots`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ day_of_week: diaSemana, time_of_day: horario, media: { ...media, thumbnailDataUrl } }),
      });
      onSalvo(json.slot);
      setHorario("");
      setFile(null);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao salvar.");
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div className="rounded-lg border border-dashed border-slate-300 p-2.5">
      <div className="flex items-center gap-2">
        <input
          type="time"
          value={horario}
          onChange={(e) => setHorario(e.target.value)}
          className="rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-700"
        />

        <label className="flex-1 cursor-pointer truncate text-xs text-slate-500 hover:text-slate-700">
          {file ? file.name : "Escolher imagem/vídeo…"}
          <input
            type="file"
            accept="image/*,video/*"
            className="hidden"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>

        <button
          type="button"
          onClick={salvar}
          disabled={carregando}
          className="rounded-md bg-brand-500 px-2.5 py-1 text-xs font-medium text-white hover:bg-brand-600 disabled:opacity-60"
        >
          {carregando ? "Salvando…" : "Salvar"}
        </button>
      </div>
      {erro && <p className="mt-1 text-xs text-red-600">{erro}</p>}
    </div>
  );
}

const STATUS_INFO: Record<StatusHoje, { cor: string; titulo: string }> = {
  pendente: { cor: "bg-amber-400", titulo: "Aguardando publicação de hoje" },
  success: { cor: "bg-green-500", titulo: "Publicado hoje com sucesso" },
  error: { cor: "bg-red-500", titulo: "Erro ao publicar hoje" },
};

function BolinhaStatus({ status }: { status: StatusHoje }) {
  const info = STATUS_INFO[status];
  return (
    <span
      title={info.titulo}
      aria-label={info.titulo}
      className={`h-2.5 w-2.5 shrink-0 rounded-full ${info.cor}`}
    />
  );
}

// Prioriza a miniatura pequena (evita carregar o arquivo original inteiro só
// pra desenhar um quadradinho de 36x36px — foi exatamente isso que estourou
// o Cached Egress do Supabase no módulo de Publicações, ver comentário em
// PublicacoesClient.tsx). Diferente daquele módulo, aqui SEMPRE existe o
// arquivo original pra cair como fallback (o Story se repete toda semana,
// nunca é apagado) — então um horário criado antes dessa miniatura existir
// continua mostrando a mídia normalmente, só um pouco mais pesada, até
// alguém trocar a mídia dele de novo (aí a miniatura passa a existir).
function MiniaturaMidia({
  url,
  tipo,
  thumbnailDataUrl,
}: {
  url: string;
  tipo: string;
  thumbnailDataUrl: string | null;
}) {
  if (thumbnailDataUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={thumbnailDataUrl} alt="" className="h-9 w-9 rounded-md object-cover" />;
  }
  if (tipo === "VIDEO") {
    return <video src={url} className="h-9 w-9 rounded-md object-cover" muted />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" className="h-9 w-9 rounded-md object-cover" />;
}

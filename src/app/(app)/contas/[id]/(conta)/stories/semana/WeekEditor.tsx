"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DIAS_SEMANA } from "@/lib/days";
import { chamarApi, corpoJson } from "@/lib/chamarApi";
import { prepararImagem } from "@/lib/imagemCliente";
import { urlMiniatura } from "@/lib/miniatura";
import { confirmarProporcaoStory } from "@/lib/proporcao";
import { enviarMidiaDireto } from "@/lib/uploadDireto";
import { gerarThumbnail } from "@/lib/thumbnail";
import type { ScheduleSlot } from "@/types/database";
import { IconeLixeira, IconeMaisSinal, IconeStoryEngine } from "@/components/ui/Icones";
import Miniatura from "@/components/ui/Miniatura";
import { cx } from "@/components/ui/cx";
import { useAncora } from "@/components/ui/useAncora";

export type SlotDaTela = Omit<ScheduleSlot, "thumbnail_data_url">;

// Um horário configurado no Story Engine (categoria ativa + horário
// ativo) — só pra mostrar o "containerzinho fantasma" na tela de Stories
// normal (pedido do Victor em 26/09/2026), sem imagem própria (a mídia só
// é escolhida na hora que o robô roda, ver /contas/[id]/stories/engine).
export type StoryEngineSlot = {
  id: string;
  horario: string; // "HH:MM:SS"
  categoriaId: string;
  categoriaNome: string;
  diasSemana: number[]; // 1 = segunda ... 7 = domingo
};

const BUCKET_STORIES = "story-media";

type StatusHoje = "success" | "error" | "pendente";

export default function WeekEditor({
  accountId,
  initialSlots,
  diaHoje,
  logsHoje,
  errosHoje,
  storyEngineSlots,
  storyEngineStatusHoje,
}: {
  accountId: string;
  initialSlots: SlotDaTela[];
  diaHoje: number;
  logsHoje: Record<string, "success" | "error">;
  // Motivo, em português, de cada horário que falhou hoje.
  errosHoje: Record<string, string>;
  storyEngineSlots: StoryEngineSlot[];
  storyEngineStatusHoje: Record<string, "success" | "error">;
}) {
  const router = useRouter();
  const ancora = useAncora();
  const [slots, setSlots] = useState<SlotDaTela[]>(initialSlots);
  // Linhas novas ainda não salvas, por dia (só existem depois de tocar em Adicionar).
  const [novas, setNovas] = useState<Record<number, number[]>>({});
  const proximaChave = useRef(1);
  const [atualizando, setAtualizando] = useState(false);

  function atualizarAgora() {
    setAtualizando(true);
    router.refresh();
    // O router.refresh() não avisa quando termina, então só tira o "Atualizando…"
    // depois de um tempinho — é só um feedback visual, não trava nada.
    setTimeout(() => setAtualizando(false), 1000);
  }

  function adicionarLinha(dia: number) {
    const chave = proximaChave.current++;
    setNovas((atual) => ({ ...atual, [dia]: [...(atual[dia] ?? []), chave] }));
  }

  function tirarLinha(dia: number, chave: number) {
    setNovas((atual) => ({ ...atual, [dia]: (atual[dia] ?? []).filter((c) => c !== chave) }));
  }

  return (
    <div>
      <div className="mb-3 flex justify-end">
        <button
          type="button"
          onClick={atualizarAgora}
          disabled={atualizando}
          className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-600 hover:border-brand-300 hover:text-brand-600 disabled:opacity-60"
        >
          {atualizando ? "Atualizando…" : "↻ Atualizar"}
        </button>
      </div>

      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2 lg:gap-5 xl:grid-cols-3">
        {DIAS_SEMANA.map((dia) => {
          const doDia = slots.filter((s) => s.day_of_week === dia.value);
          const fantasmasDoDia = storyEngineSlots.filter((s) => s.diasSemana.includes(dia.value));
          const linhasNovas = novas[dia.value] ?? [];

          // Mistura os horários reais com os "fantasma" do Story Engine, na
          // mesma ordem por horário — pedido do Victor: um containerzinho a
          // mais junto dos que já existem, não uma lista separada.
          const itensDoDia: ({ tipo: "real"; slot: SlotDaTela } | { tipo: "fantasma"; item: StoryEngineSlot })[] = [
            ...doDia.map((slot) => ({ tipo: "real" as const, slot })),
            ...fantasmasDoDia.map((item) => ({ tipo: "fantasma" as const, item })),
          ].sort((a, b) => {
            const horaA = a.tipo === "real" ? a.slot.time_of_day : a.item.horario;
            const horaB = b.tipo === "real" ? b.slot.time_of_day : b.item.horario;
            return horaA.localeCompare(horaB);
          });

          const ehHoje = dia.value === diaHoje;
          const vazio = itensDoDia.length === 0 && linhasNovas.length === 0;

          return (
            <section key={dia.value} data-dia={dia.value} className="rounded-xl2 bg-white px-4 py-2.5 shadow-sm ring-1 ring-slate-200">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex min-w-0 flex-wrap items-center gap-x-2 font-semibold text-slate-900">
                  {dia.label}
                  {ehHoje && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-600">hoje</span>}
                  {vazio && <span className="text-xs font-normal text-slate-400">sem horários</span>}
                </h2>
                <button
                  type="button"
                  onClick={() => adicionarLinha(dia.value)}
                  aria-label={`Adicionar horário: ${dia.label}`}
                  className="-mr-2 flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl px-2 text-sm font-semibold text-brand-600 hover:bg-brand-50"
                >
                  <IconeMaisSinal className="h-4 w-4" />
                  Adicionar
                </button>
              </div>

              {!vazio && (
                <div className="space-y-2 pb-1.5 pt-1">
                  {itensDoDia.map((item) =>
                    item.tipo === "real" ? (
                      <LinhaSalva
                        key={item.slot.id}
                        slot={item.slot}
                        destacada={ancora === `slot-${item.slot.id}`}
                        onAtualizar={(slot) => setSlots((atual) => atual.map((s) => (s.id === slot.id ? slot : s)))}
                        onRemover={(id) => setSlots((atual) => atual.filter((s) => s.id !== id))}
                        status={ehHoje ? logsHoje[item.slot.id] ?? "pendente" : undefined}
                        motivo={ehHoje ? errosHoje[item.slot.id] : undefined}
                      />
                    ) : (
                      <LinhaFantasmaStoryEngine
                        key={item.item.id}
                        accountId={accountId}
                        item={item.item}
                        status={ehHoje ? storyEngineStatusHoje[item.item.id] ?? "pendente" : undefined}
                      />
                    )
                  )}

                  {linhasNovas.map((chave) => (
                    <LinhaNova
                      key={`nova-${chave}`}
                      accountId={accountId}
                      diaSemana={dia.value}
                      onSalvo={(slot) => {
                        setSlots((atual) => [...atual, slot]);
                        tirarLinha(dia.value, chave);
                      }}
                      onCancelar={() => tirarLinha(dia.value, chave)}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

const CAMPO_HORA = "h-11 w-[6.75rem] shrink-0 rounded-xl border border-slate-300 bg-white px-2 text-sm text-slate-900";
const ESPERA_SALVAR_MS = 900;

function LinhaSalva({
  slot,
  destacada,
  onAtualizar,
  onRemover,
  status,
  motivo,
}: {
  slot: SlotDaTela;
  destacada: boolean;
  onAtualizar: (slot: SlotDaTela) => void;
  onRemover: (id: string) => void;
  status?: StatusHoje;
  motivo?: string;
}) {
  const [horario, setHorario] = useState(slot.time_of_day.slice(0, 5));
  const [carregando, setCarregando] = useState(false);
  const [salvo, setSalvo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ultimoSalvo = useRef(slot.time_of_day.slice(0, 5));
  const campo = useRef<HTMLInputElement>(null);
  // A lista só se reordena quando você sai do campo: mover a linha antes fecharia o
  // seletor de hora no meio da escolha.
  const paraReordenar = useRef<SlotDaTela | null>(null);

  // Só salva quando você termina de escolher (ao sair do campo ou depois de um
  // instante parado). Antes salvava a cada giro do seletor do iPhone, e um horário
  // de passagem podia cair bem na hora de publicar.
  function mudarHorario(novo: string) {
    setHorario(novo);
    setSalvo(false);
    if (espera.current) clearTimeout(espera.current);
    if (novo) espera.current = setTimeout(() => salvarHorario(novo), ESPERA_SALVAR_MS);
  }

  async function salvarHorario(novo: string) {
    if (espera.current) clearTimeout(espera.current);
    espera.current = null;
    if (!novo) return setHorario(ultimoSalvo.current);
    if (novo === ultimoSalvo.current) return;
    const anterior = ultimoSalvo.current;
    ultimoSalvo.current = novo;
    setErro(null);
    try {
      const json = await chamarApi(`/api/slots/${slot.id}`, corpoJson("PATCH", { time_of_day: novo }));
      setSalvo(true);
      if (document.activeElement === campo.current) paraReordenar.current = json.slot;
      else onAtualizar(json.slot);
    } catch (err) {
      if (ultimoSalvo.current === novo) {
        ultimoSalvo.current = anterior;
        setHorario(anterior);
      }
      setErro(err instanceof Error ? err.message : "Erro ao salvar horário.");
    }
  }

  // Saiu da tela com um horário recém-escolhido: salva antes de desmontar.
  const pendente = useRef<() => void>(() => {});
  pendente.current = () => {
    if (espera.current) salvarHorario(horario);
  };
  useEffect(() => () => pendente.current(), []);

  async function trocarMidia(file: File) {
    if (!(await confirmarProporcaoStory([file]))) return;
    setCarregando(true);
    setErro(null);
    try {
      const arquivoFinal = await prepararImagem(file);
      const media = await enviarMidiaDireto(arquivoFinal, { bucket: BUCKET_STORIES, pasta: slot.account_id });
      const thumbnailDataUrl = await gerarThumbnail(arquivoFinal);
      const json = await chamarApi(`/api/slots/${slot.id}`, corpoJson("PATCH", { media: { ...media, thumbnailDataUrl } }));
      onAtualizar(json.slot);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao trocar mídia.");
    } finally {
      setCarregando(false);
    }
  }

  async function remover() {
    if (!confirm("Remover este horário da rotina?")) return;
    if (espera.current) clearTimeout(espera.current);
    espera.current = null;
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
    <div id={`slot-${slot.id}`} className={cx("rounded-xl border bg-slate-50 p-2", destacada ? "border-brand-500 ring-2 ring-brand-300" : "border-slate-200")}>
      <div className="flex items-center gap-2.5">
        <span className="relative">
          <Miniatura url={urlMiniatura("semana", slot.id, slot.media_url)} video={slot.media_type === "VIDEO"} className="h-14 w-10" />
          {status && <BolinhaStatus status={status} />}
        </span>

        <input
          ref={campo}
          type="time"
          value={horario}
          onChange={(e) => mudarHorario(e.target.value)}
          onBlur={() => {
            if (paraReordenar.current) onAtualizar(paraReordenar.current);
            paraReordenar.current = null;
            salvarHorario(horario);
          }}
          disabled={carregando}
          aria-label="Horário"
          className={CAMPO_HORA}
        />

        <label className={cx("ml-auto flex min-h-[44px] cursor-pointer items-center rounded-xl px-2 text-sm font-medium text-brand-600 hover:bg-brand-50", carregando && "pointer-events-none opacity-60")}>
          {carregando ? "Aguarde…" : <>Trocar<span className="xl:hidden">&nbsp;arte</span></>}
          <input
            type="file"
            accept="image/*,video/*"
            className="hidden"
            disabled={carregando}
            onChange={(e) => {
              const arquivo = e.target.files?.[0];
              e.target.value = "";
              if (arquivo) trocarMidia(arquivo);
            }}
          />
        </label>

        <button
          type="button"
          onClick={remover}
          disabled={carregando}
          aria-label="Remover"
          title="Remover"
          className="-mr-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-60"
        >
          <IconeLixeira className="h-5 w-5" />
        </button>
      </div>
      {motivo && <p className="mt-1.5 text-xs text-red-600">Não saiu hoje: {motivo}</p>}
      {salvo && !erro && <p className="mt-1 text-xs text-green-700">Horário salvo.</p>}
      {erro && <p className="mt-1 text-xs text-red-600">{erro}</p>}
    </div>
  );
}

// Containerzinho fantasma do Story Engine — só um aviso visual do que vai
// ser postado naquele dia, sem mídia (a imagem só é escolhida na hora que
// o robô roda). Tocar abre a categoria. Igual aos horários normais, a bolinha
// de status só aparece no dia de hoje.
function LinhaFantasmaStoryEngine({ accountId, item, status }: { accountId: string; item: StoryEngineSlot; status?: StatusHoje }) {
  return (
    <Link
      href={`/contas/${accountId}/stories/engine?abrir=${item.categoriaId}`}
      prefetch={false}
      className="flex min-h-[44px] items-center gap-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-2 py-1.5 hover:bg-slate-50"
    >
      <span className="relative flex h-7 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-500">
        <IconeStoryEngine className="h-4 w-4" />
        {status && <BolinhaStatus status={status} />}
      </span>
      <span className="shrink-0 text-sm font-medium tabular-nums text-slate-700">{item.horario.slice(0, 5)}</span>
      <span className="min-w-0 break-words text-xs font-medium text-indigo-600">
        <span className="sr-only">Story Engine: </span>
        {item.categoriaNome}
      </span>
    </Link>
  );
}

function LinhaNova({
  accountId,
  diaSemana,
  onSalvo,
  onCancelar,
}: {
  accountId: string;
  diaSemana: number;
  onSalvo: (slot: SlotDaTela) => void;
  onCancelar: () => void;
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
      const json = await chamarApi(
        `/api/accounts/${accountId}/slots`,
        corpoJson("POST", { day_of_week: diaSemana, time_of_day: horario, media: { ...media, thumbnailDataUrl } })
      );
      onSalvo(json.slot);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao salvar.");
      setCarregando(false);
    }
  }

  return (
    <div data-linha-nova className="rounded-xl border border-dashed border-brand-300 bg-brand-50/40 p-2">
      <div className="flex items-center gap-2.5">
        <input type="time" value={horario} onChange={(e) => setHorario(e.target.value)} disabled={carregando} aria-label="Horário" className={CAMPO_HORA} />
        <label className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-600 hover:border-brand-300">
          <span className="truncate">{file ? file.name : "Escolher foto ou vídeo"}</span>
          <input type="file" accept="image/*,video/*" className="hidden" disabled={carregando} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
      </div>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={onCancelar} disabled={carregando} className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60">
          Cancelar
        </button>
        <button type="button" onClick={salvar} disabled={carregando} className="min-h-[44px] flex-1 rounded-xl bg-brand-600 px-3 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
          {carregando ? "Salvando…" : "Salvar"}
        </button>
      </div>
      {erro && <p className="mt-1.5 text-xs text-red-600">{erro}</p>}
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
  return <span role="img" title={info.titulo} aria-label={info.titulo} className={`absolute -right-1 -top-1 h-3 w-3 rounded-full ring-2 ring-white ${info.cor}`} />;
}

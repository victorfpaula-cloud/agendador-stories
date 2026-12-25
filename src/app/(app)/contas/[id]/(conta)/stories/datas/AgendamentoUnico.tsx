"use client";

import { useEffect, useState } from "react";
import { IconeMaisSinal } from "@/components/ui/Icones";
import MensagemOriginal from "@/components/ui/MensagemOriginal";
import Miniatura from "@/components/ui/Miniatura";
import Switch from "@/components/ui/Switch";
import TentarDeNovo from "@/components/ui/TentarDeNovo";
import { cx } from "@/components/ui/cx";
import { useAncora } from "@/components/ui/useAncora";
import { ErroDaApi, chamarApi, corpoJson } from "@/lib/chamarApi";
import { explicarErro } from "@/lib/explicarErro";
import { prepararImagem } from "@/lib/imagemCliente";
import { urlMiniatura } from "@/lib/miniatura";
import { MAX_DIAS_PERIODO, diasDoPeriodo } from "@/lib/periodo";
import { confirmarProporcaoStory } from "@/lib/proporcao";
import { enviarMidiaDireto } from "@/lib/uploadDireto";
import { gerarThumbnail } from "@/lib/thumbnail";
import EditarAgendamento from "./EditarAgendamento";

// Um dia de um agendamento (linhas do mesmo agendamento dividem grupo_id).
export type UnicoLinha = {
  id: string;
  grupo_id: string;
  dia: string; // "AAAA-MM-DD"
  scheduled_at: string;
  status: "pending" | "publishing" | "success" | "error";
  error_message: string | null;
  media_url: string | null;
  media_type: string;
  ignora_dia_fechado?: boolean;
};

const BUCKET_STORIES = "story-media";
export const CAMPO = "mt-1 h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 disabled:opacity-60";

export const fmtDia = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit" }).format(d).replace(".", "");
};
export const fmtHora = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

// "Hoje" em São Paulo, como AAAA-MM-DD — pro calendário não deixar escolher
// dia que já passou.
export function hojeLocalISO(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// Sobe a arte nova e devolve o que a API espera em `media`.
export async function enviarArte(file: File, accountId: string) {
  const arquivoFinal = await prepararImagem(file);
  const media = await enviarMidiaDireto(arquivoFinal, { bucket: BUCKET_STORIES, pasta: `unico/${accountId}` });
  return { ...media, thumbnailDataUrl: await gerarThumbnail(arquivoFinal) };
}

// Já existe outro Story no mesmo dia e horário: pergunta antes de agendar em dobro.
export async function enviarPerguntandoSeRepete(url: string, metodo: "POST" | "PATCH", corpo: Record<string, unknown>) {
  try {
    return await chamarApi(url, corpoJson(metodo, corpo));
  } catch (e) {
    if (!(e instanceof ErroDaApi) || e.status !== 409 || !e.message.startsWith("Já existe")) throw e;
    if (!confirm("Já existe outro Story de data especial nesta conta nesse mesmo dia e horário. Agendar mesmo assim?")) return null;
    return chamarApi(url, corpoJson(metodo, { ...corpo, permitirDuplicado: true }));
  }
}

function NovoAgendamento({ accountId, onCriado }: { accountId: string; onCriado: (linhas: UnicoLinha[]) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [data, setData] = useState("");
  const [hora, setHora] = useState("");
  const [dias, setDias] = useState(1);
  // "dias" = N dias seguidos a partir da data; "periodo" = de uma data até outra.
  const [modo, setModo] = useState<"dias" | "periodo">("dias");
  const [ate, setAte] = useState("");
  const [ignorarFechado, setIgnorarFechado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const totalPeriodo = modo === "periodo" && data && ate ? diasDoPeriodo(data, ate).length : null;

  async function agendar() {
    setErro(null);
    if (!file || !data || !hora) {
      setErro("Escolha a mídia, a data e o horário.");
      return;
    }
    if (modo === "periodo") {
      if (!ate) {
        setErro("Escolha a data final do período.");
        return;
      }
      if (!totalPeriodo) {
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
      const media = await enviarArte(file, accountId);
      const json = await enviarPerguntandoSeRepete(`/api/accounts/${accountId}/story-unico`, "POST", {
        data,
        hora,
        ...(modo === "periodo" ? { ate } : { dias }),
        media,
        ...(ignorarFechado ? { ignorarDiaFechado: true } : {}),
      });
      if (json) onCriado(json.linhas as UnicoLinha[]);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao agendar.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="space-y-3">
      <label className={cx("flex min-h-[48px] cursor-pointer items-center justify-center rounded-xl bg-brand-50 px-4 text-sm font-semibold text-brand-700 hover:bg-brand-100", enviando && "pointer-events-none opacity-60")}>
        <span className="truncate">{file ? file.name : "Escolher foto ou vídeo"}</span>
        <input type="file" accept="image/*,video/*" disabled={enviando} onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="hidden" />
      </label>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-sm font-medium">
        {([
          ["dias", "Dias seguidos"],
          ["periodo", "Por período"],
        ] as const).map(([valor, rotulo]) => (
          <button
            key={valor}
            type="button"
            onClick={() => setModo(valor)}
            disabled={enviando}
            className={cx("min-h-[44px] rounded-lg px-2 transition", modo === valor ? "bg-white text-brand-700 shadow-sm" : "text-slate-500")}
          >
            {rotulo}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block min-w-0 text-xs text-slate-500">
          {modo === "periodo" ? "De (data inicial)" : "Data"}
          <input type="date" value={data} min={hojeLocalISO()} onChange={(e) => setData(e.target.value)} disabled={enviando} className={CAMPO} />
        </label>
        <label className="block min-w-0 text-xs text-slate-500">
          Horário
          <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} disabled={enviando} className={CAMPO} />
        </label>
      </div>
      {modo === "periodo" ? (
        <>
          <label className="block text-xs text-slate-500">
            Até (data final, inclusive)
            <input type="date" value={ate} min={data || hojeLocalISO()} onChange={(e) => setAte(e.target.value)} disabled={enviando} className={CAMPO} />
          </label>
          {!!totalPeriodo && totalPeriodo <= MAX_DIAS_PERIODO && hora && (
            <p className="rounded-xl bg-brand-50 px-3 py-2 text-xs text-brand-700">
              Vai postar <strong>{totalPeriodo} {totalPeriodo === 1 ? "Story" : "Stories"}</strong>: de {fmtDia(data)} a {fmtDia(ate)}, todos os dias às{" "}
              {hora}.
            </p>
          )}
        </>
      ) : (
        <label className="block text-xs text-slate-500">
          Quantos dias seguidos
          <select value={dias} onChange={(e) => setDias(Number(e.target.value))} disabled={enviando} className={CAMPO}>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? "1 dia (só nessa data)" : `${n} dias seguidos`}
              </option>
            ))}
          </select>
        </label>
      )}
      <SaiComDiaFechado ligado={ignorarFechado} onChange={setIgnorarFechado} desabilitado={enviando} />
      <button type="button" onClick={agendar} disabled={enviando} className="min-h-[48px] w-full rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
        {enviando ? "Agendando…" : "Agendar"}
      </button>
      {erro && <p className="text-sm text-red-600">{erro}</p>}
    </div>
  );
}

export function SaiComDiaFechado({ ligado, onChange, desabilitado }: { ligado: boolean; onChange: (v: boolean) => void; desabilitado: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-amber-50 p-3 ring-1 ring-amber-200">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-amber-800">Sai mesmo com o dia fechado</p>
        <p className="text-xs text-amber-700">Para avisos como &quot;estamos fechados&quot;. Vale só para este agendamento.</p>
      </div>
      <Switch ligado={ligado} onChange={onChange} desabilitado={desabilitado} rotulo="Sai mesmo com o dia fechado" />
    </div>
  );
}

// Um agendamento na lista: a arte, o horário, os dias e o que já saiu.
function CartaoAgendamento({ linhas, usuario, destacado, onEditar, onMudou }: { linhas: UnicoLinha[]; usuario: string | null; destacado: boolean; onEditar: () => void; onMudou: (linhas: UnicoLinha[]) => void }) {
  const ordenadas = [...linhas].sort((a, b) => a.dia.localeCompare(b.dia));
  // Depois de uma mudança de horário, os dias que já saíram ficam com o antigo:
  // o que vale na lista é o do próximo.
  const proxima = ordenadas.find((l) => l.status === "pending") ?? ordenadas[0];
  const postados = ordenadas.filter((l) => l.status === "success").length;
  const falhas = ordenadas.filter((l) => l.status === "error");
  return (
    <div id={`grupo-${linhas[0].grupo_id}`} className={cx("scroll-mt-3 rounded-xl p-3 ring-1", destacado ? "bg-brand-50 ring-2 ring-brand-300" : "bg-slate-50 ring-slate-200")}>
      <div className="flex items-start gap-3">
        <Miniatura url={urlMiniatura("unico", proxima.id, proxima.media_url)} video={proxima.media_type === "VIDEO"} className="h-16 w-11" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">
            {fmtHora(proxima.scheduled_at)} · {ordenadas.length} {ordenadas.length === 1 ? "dia" : "dias"}
          </p>
          <p className="text-xs text-slate-500">
            {ordenadas.length === 1 ? fmtDia(ordenadas[0].dia) : `de ${fmtDia(ordenadas[0].dia)} a ${fmtDia(ordenadas[ordenadas.length - 1].dia)}`}
          </p>
          <p className="text-xs text-slate-500">
            {postados} de {ordenadas.length} postados
          </p>
        </div>
        {ordenadas.some((l) => l.status === "pending") && (
          <button type="button" onClick={onEditar} className="min-h-[44px] shrink-0 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-brand-700 hover:bg-brand-50">
            Editar
          </button>
        )}
      </div>
      {ordenadas.some((l) => l.ignora_dia_fechado) && <span className="mt-2 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-700">sai mesmo com dia fechado</span>}
      <div className="mt-2 flex flex-wrap gap-1 text-xs">
        {ordenadas.map((l) => (
          <span
            key={l.id}
            className={cx("rounded-full px-2 py-0.5", l.status === "success" ? "bg-green-100 text-green-700" : l.status === "error" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700")}
          >
            {fmtDia(l.dia)}
          </span>
        ))}
      </div>
      {falhas.slice(-3).map((l) => {
        const motivo = explicarErro(l.error_message);
        return (
          motivo && (
            <div key={l.id} className="mt-1.5 text-xs text-red-600">
              <p>
                {fmtDia(l.dia)}: {motivo.titulo}. {motivo.explicacao}
              </p>
              <MensagemOriginal texto={l.error_message} />
              {l.media_url && (
                <TentarDeNovo
                  rota={`/api/story-unico/${l.grupo_id}/tentar-de-novo`}
                  corpo={{ dia: l.dia }}
                  parouNoMeio={motivo.motivo === "travou_no_meio"}
                  usuario={usuario}
                  className="mt-2 min-h-[44px] rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
                  aoConcluir={(json) => onMudou(json.linhas as UnicoLinha[])}
                />
              )}
            </div>
          )
        );
      })}
    </div>
  );
}

// Tela "Datas especiais": criar um agendamento, ver os que estão marcados e editar.
export default function DatasEspeciais({ accountId, usuario, unicosIniciais, abrirNovo = false }: { accountId: string; usuario: string | null; unicosIniciais: UnicoLinha[]; abrirNovo?: boolean }) {
  const ancora = useAncora();
  const [unicos, setUnicos] = useState<UnicoLinha[]>(unicosIniciais);
  const [editando, setEditando] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  // Cada formulário novo começa do zero.
  const [vez, setVez] = useState(0);

  // Agrupa as linhas por agendamento; some da lista quando tudo já saiu.
  const grupos = new Map<string, UnicoLinha[]>();
  for (const l of unicos) grupos.set(l.grupo_id, [...(grupos.get(l.grupo_id) ?? []), l]);
  const visiveis = Array.from(grupos.entries()).filter(([, ls]) => ls.some((l) => l.status !== "success"));
  const [criando, setCriando] = useState(abrirNovo || visiveis.length === 0);

  useEffect(() => {
    if (!aviso) return;
    const id = setTimeout(() => setAviso(null), 6000);
    return () => clearTimeout(id);
  }, [aviso]);

  function trocarGrupo(grupoId: string, linhas: UnicoLinha[]) {
    setUnicos((atual) => [...atual.filter((l) => l.grupo_id !== grupoId), ...linhas]);
  }

  return (
    <div className="space-y-4 lg:grid lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
      <section className="rounded-xl2 bg-white shadow-sm ring-1 ring-slate-200 lg:p-4">
        {/* No celular o formulário abre no botão, para a lista não ficar lá embaixo. */}
        <button
          type="button"
          onClick={() => setCriando((c) => !c)}
          aria-expanded={criando}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl2 px-4 text-sm font-semibold text-brand-700 hover:bg-brand-50 lg:hidden"
        >
          {!criando && <IconeMaisSinal className="h-5 w-5" />}
          {criando ? "Fechar formulário" : "Novo agendamento"}
        </button>
        <div className={cx("px-4 pb-4 lg:block lg:p-0", !criando && "hidden")}>
          <h2 className="mb-3 hidden font-semibold text-slate-900 lg:block">Novo agendamento</h2>
          <NovoAgendamento
            key={vez}
            accountId={accountId}
            onCriado={(linhas) => {
              setUnicos((u) => [...u, ...linhas]);
              setAviso("Agendado!");
              setVez((v) => v + 1);
              setCriando(false);
            }}
          />
        </div>
      </section>

      <section className="rounded-xl2 bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <h2 className="mb-3 font-semibold text-slate-900">Agendados</h2>
        {aviso && <p className="mb-3 rounded-xl bg-green-50 px-3 py-2 text-sm text-green-700 ring-1 ring-green-200">{aviso}</p>}
        {visiveis.length === 0 ? (
          <p className="text-sm text-slate-500">Nada agendado em Datas especiais.</p>
        ) : (
          <div className="space-y-2 xl:grid xl:grid-cols-2 xl:items-start xl:gap-3 xl:space-y-0">
            {visiveis.map(([grupoId, ls]) => (
              <CartaoAgendamento
                key={grupoId}
                linhas={ls}
                usuario={usuario}
                destacado={ancora === `grupo-${grupoId}`}
                onEditar={() => setEditando(grupoId)}
                onMudou={(linhas) => {
                  trocarGrupo(grupoId, linhas);
                  setAviso("Voltou para a fila.");
                }}
              />
            ))}
          </div>
        )}
      </section>

      {editando && grupos.has(editando) && (
        <EditarAgendamento
          key={editando}
          accountId={accountId}
          grupoId={editando}
          linhas={grupos.get(editando)!}
          onFechar={() => setEditando(null)}
          onMudou={(linhas, mensagem) => {
            trocarGrupo(editando, linhas);
            setAviso(mensagem);
          }}
        />
      )}
    </div>
  );
}

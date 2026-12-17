"use client";

import { useState } from "react";
import { prepararImagem } from "@/lib/imagemCliente";
import { confirmarProporcaoStory } from "@/lib/proporcao";
import { enviarMidiaDireto } from "@/lib/uploadDireto";
import { gerarThumbnail } from "@/lib/thumbnail";
import Switch from "@/components/ui/Switch";

// Um dia de um Agendamento Único (linhas do mesmo agendamento dividem grupo_id).
export type UnicoLinha = {
  id: string;
  grupo_id: string;
  dia: string; // "AAAA-MM-DD"
  scheduled_at: string;
  status: "pending" | "publishing" | "success" | "error";
  error_message: string | null;
  thumbnail_data_url: string | null;
  ignora_dia_fechado?: boolean;
};

const BUCKET_STORIES = "story-media";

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
  const [ignorarFechado, setIgnorarFechado] = useState(false);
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
          ...(ignorarFechado ? { ignorarDiaFechado: true } : {}),
        }),
      });
      onCriado(json.linhas as UnicoLinha[]);
      setFile(null);
      setInputKey((k) => k + 1);
      setData("");
      setHora("");
      setDias(1);
      setAte("");
      setIgnorarFechado(false);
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
        <div className="flex items-center gap-3 rounded-lg bg-amber-50 p-2.5 ring-1 ring-amber-200">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-amber-800">Sai mesmo com o dia fechado</p>
            <p className="text-xs text-amber-700">Para avisos como &quot;estamos fechados&quot;. Vale só para este agendamento: Story Engine, Semana fixa e Clima continuam parados no dia fechado.</p>
          </div>
          <Switch ligado={ignorarFechado} onChange={setIgnorarFechado} desabilitado={enviando} rotulo="Sai mesmo com o dia fechado" />
        </div>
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
                    {ordenadas.some((l) => l.ignora_dia_fechado) && <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-amber-700">sai mesmo com dia fechado</span>}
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


// Tela "Datas especiais": guarda a lista de agendamentos e entrega pro formulário.
export default function DatasEspeciais({ accountId, unicosIniciais }: { accountId: string; unicosIniciais: UnicoLinha[] }) {
  const [unicos, setUnicos] = useState<UnicoLinha[]>(unicosIniciais);
  return (
    <AgendamentoUnico
      accountId={accountId}
      unicos={unicos}
      onCriado={(linhas) => setUnicos((u) => [...u, ...linhas])}
      onCancelado={(grupoId) => setUnicos((u) => u.filter((l) => l.grupo_id !== grupoId || l.status !== "pending"))}
    />
  );
}

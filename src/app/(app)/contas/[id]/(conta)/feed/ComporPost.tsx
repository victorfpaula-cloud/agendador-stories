"use client";

import { useEffect, useRef, useState } from "react";
import { normalizarColaboradores } from "@/lib/colaboradores";
import { chamarApi, corpoJson } from "@/lib/chamarApi";
import { erroDaLegenda } from "@/lib/legenda";
import { confirmarProporcaoFeed } from "@/lib/proporcao";
import type { FeedPostComDetalhes } from "@/types/database";
import { AvisoDeErro, CampoColaboradores, CampoLegenda, EscolherContas, QuandoSai, type ContaParaEscolher } from "./campos";
import { deCampoDataHora, erroDoHorario } from "./datas";
import { EscolherMidias, enviarMidias, useMidias } from "./midias";
import PreviaDoPost from "./PreviaDoPost";
import { guardarRascunho, lerRascunho } from "./rascunho";

// Folha "Novo post": fotos ou vídeo, legenda, contas e quando sai. Quem decide o tipo
// (post, Reels ou carrossel) é a quantidade de arquivos. A conta aberta já vem
// marcada, e dá para mandar o mesmo post para outras.
export default function ComporPost({
  accounts,
  defaultAccountId,
  onCriado,
  aoConcluir,
}: {
  accounts: ContaParaEscolher[];
  defaultAccountId: string;
  onCriado: (post: FeedPostComDetalhes) => void;
  // Chamado quando a confirmação de "publicação criada" é dispensada.
  aoConcluir: () => void;
}) {
  const midias = useMidias();
  const [caption, setCaption] = useState("");
  const [colaboradoresTexto, setColaboradoresTexto] = useState("");
  // Conta pausada não está na lista: aí começa sem nenhuma marcada.
  const contaDaTela = accounts.filter((c) => c.id === defaultAccountId).map((c) => c.id);
  const [accountIds, setAccountIds] = useState<string[]>(contaDaTela);
  const [dataHora, setDataHora] = useState("");
  const [publicarAgora, setPublicarAgora] = useState(false);
  const [recuperado, setRecuperado] = useState(false);
  const [sucesso, setSucesso] = useState<null | "agendada" | "agora">(null);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const enviando = progresso !== null;

  // Rascunho: volta com o que estava escrito quando o app fechou no meio. "Publicar
  // agora" nunca volta ligado, e data que já passou volta em branco.
  const lido = useRef(false);
  useEffect(() => {
    const r = lerRascunho(defaultAccountId);
    lido.current = true;
    if (!r) return;
    const contas = r.contas.filter((id) => accounts.some((c) => c.id === id));
    setCaption(r.legenda);
    setColaboradoresTexto(r.colaboradores);
    if (contas.length > 0) setAccountIds(contas);
    if (!erroDoHorario(r.dataHora, false)) setDataHora(r.dataHora);
    setRecuperado(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao abrir a tela
  }, []);
  useEffect(() => {
    if (!lido.current) return;
    const escreveu = caption.trim() !== "" || colaboradoresTexto.trim() !== "";
    const id = setTimeout(
      () => guardarRascunho(defaultAccountId, escreveu ? { legenda: caption, colaboradores: colaboradoresTexto, contas: accountIds, dataHora } : null),
      400
    );
    return () => clearTimeout(id);
  }, [defaultAccountId, caption, colaboradoresTexto, accountIds, dataHora]);

  function limpar() {
    midias.limpar();
    setCaption("");
    setColaboradoresTexto("");
    setAccountIds(contaDaTela);
    setDataHora("");
    setPublicarAgora(false);
    setRecuperado(false);
    setErro(null);
    guardarRascunho(defaultAccountId, null);
  }

  async function publicar() {
    const { lista: colaboradores, erro: erroColab } = normalizarColaboradores(colaboradoresTexto);
    const problema =
      midias.itens.length === 0
        ? "Escolha ao menos uma foto ou vídeo."
        : accountIds.length === 0
          ? "Escolha ao menos uma conta de destino."
          : erroDoHorario(dataHora, publicarAgora) ?? erroDaLegenda(caption) ?? erroColab ?? null;
    setErro(problema);
    if (problema) return;
    if (!(await confirmarProporcaoFeed(midias.itens.flatMap((i) => i.arquivo ?? [])))) return;

    const foiAgora = publicarAgora;
    setProgresso("Enviando mídia…");
    try {
      const media = await enviarMidias(midias.itens, setProgresso);
      setProgresso(foiAgora ? "Enviando pra publicar…" : "Agendando…");
      const json = await chamarApi(
        "/api/feed-posts",
        corpoJson("POST", {
          caption,
          scheduledAt: foiAgora ? undefined : deCampoDataHora(dataHora).toISOString(),
          publicarAgora: foiAgora,
          accountIds,
          colaboradores,
          media,
        })
      );
      onCriado(json.post);
      limpar();
      setSucesso(foiAgora ? "agora" : "agendada");
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao agendar a publicação.");
    } finally {
      setProgresso(null);
    }
  }

  function concluir() {
    setSucesso(null);
    aoConcluir();
  }

  return (
    <div>
      <div className="space-y-4">
        {recuperado && midias.itens.length === 0 && (
          <div className="flex items-center gap-3 rounded-xl bg-brand-50 py-1 pl-3 pr-1 text-sm text-brand-800 ring-1 ring-brand-100">
            <p className="min-w-0 flex-1 py-1.5">Recuperei o que você tinha escrito. As fotos precisam ser escolhidas de novo.</p>
            <button type="button" onClick={limpar} disabled={enviando} className="min-h-[44px] shrink-0 rounded-lg px-3 font-semibold hover:bg-brand-100">
              Descartar
            </button>
          </div>
        )}

        <EscolherMidias midias={midias} desabilitado={enviando} />
        <PreviaDoPost midias={midias} conta={accounts.find((c) => c.id === (accountIds[0] ?? defaultAccountId))} legenda={caption} />
        <CampoLegenda value={caption} onChange={setCaption} disabled={enviando} />
        <CampoColaboradores value={colaboradoresTexto} onChange={setColaboradoresTexto} disabled={enviando} />
        <EscolherContas contas={accounts} escolhidas={accountIds} onChange={setAccountIds} disabled={enviando} />
        <QuandoSai
          dataHora={dataHora}
          publicarAgora={publicarAgora}
          onChange={(d, agora) => {
            setDataHora(d);
            setPublicarAgora(agora);
          }}
          disabled={enviando}
        />

        <AvisoDeErro texto={erro} />
        <button
          type="button"
          onClick={publicar}
          disabled={enviando}
          className="min-h-[48px] w-full rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
        >
          {progresso ?? (publicarAgora ? "Publicar agora" : "Agendar publicação")}
        </button>
      </div>

      {sucesso && (
        <div className="fixed inset-0 z-50 !m-0 flex items-center justify-center bg-black/40 px-4" role="dialog" aria-modal="true" onClick={concluir}>
          <div className="w-full max-w-sm rounded-xl2 bg-white p-6 text-center shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-green-100 text-2xl text-green-600">✓</div>
            <h3 className="text-base font-semibold text-slate-900">{sucesso === "agora" ? "Enviada pra publicar!" : "Publicação agendada com sucesso!"}</h3>
            <p className="mt-1 text-sm text-slate-500">{sucesso === "agora" ? "Ela sai em até 5 minutos." : "Ela já está na lista de agendadas."}</p>
            <button type="button" autoFocus onClick={concluir} className="mt-4 min-h-[48px] w-full rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700">
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

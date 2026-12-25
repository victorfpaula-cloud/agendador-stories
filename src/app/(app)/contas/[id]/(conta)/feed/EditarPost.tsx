"use client";

import { useState } from "react";
import Sheet from "@/components/ui/Sheet";
import { chamarApi, corpoJson } from "@/lib/chamarApi";
import { normalizarColaboradores } from "@/lib/colaboradores";
import { explicarErro } from "@/lib/explicarErro";
import { erroDaLegenda } from "@/lib/legenda";
import { urlMiniatura } from "@/lib/miniatura";
import { confirmarProporcaoFeed } from "@/lib/proporcao";
import type { FeedPostComDetalhes } from "@/types/database";
import { AvisoDeErro, CampoColaboradores, CampoLegenda, EscolherContas, QuandoSai, type ContaParaEscolher } from "./campos";
import { deCampoDataHora, erroDoHorario, paraCampoDataHora } from "./datas";
import { EscolherMidias, enviarMidias, useMidias } from "./midias";
import PreviaDoPost from "./PreviaDoPost";

// Folha de edição de um post que ainda não saiu, ou que deu erro (salvar põe ele de
// volta na fila). Dá para mudar tudo, inclusive as fotos.
export default function EditarPost({
  post,
  accounts,
  onSalvo,
  onFechar,
}: {
  post: FeedPostComDetalhes;
  accounts: ContaParaEscolher[];
  onSalvo: (post: FeedPostComDetalhes) => void;
  onFechar: () => void;
}) {
  const guardadas = [...post.feed_post_media].sort((a, b) => a.position - b.position);
  const destinos = post.feed_post_accounts;
  const midias = useMidias(
    guardadas.map((m) => ({ chave: m.id, id: m.id, url: m.media_url, mini: urlMiniatura("feed", m.id), video: m.media_type === "VIDEO" }))
  );
  const [caption, setCaption] = useState(post.caption);
  const [colaboradoresTexto, setColaboradoresTexto] = useState((post.colaboradores ?? []).map((c) => `@${c}`).join(", "));
  const [accountIds, setAccountIds] = useState<string[]>(destinos.map((c) => c.account_id));
  // Post com erro já passou do horário: a pessoa escolhe quando ele sai agora.
  const [dataHora, setDataHora] = useState(post.status === "error" ? "" : paraCampoDataHora(post.scheduled_at));
  const [publicarAgora, setPublicarAgora] = useState(false);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const ocupado = progresso !== null;

  // As contas ativas mais as do próprio post (que podem estar pausadas). Onde já saiu
  // não dá para desmarcar: o post já está no Instagram.
  const contas: ContaParaEscolher[] = [...accounts, ...destinos.filter((d) => !accounts.some((a) => a.id === d.account_id)).map((d) => ({ ...d.accounts, nota: "Conta pausada" }))].map(
    (c) => (destinos.some((d) => d.account_id === c.id && d.status === "success") ? { ...c, nota: "Já saiu nesta conta", travada: true } : c)
  );

  async function salvar() {
    const { lista: colaboradores, erro: erroColab } = normalizarColaboradores(colaboradoresTexto);
    const problema =
      midias.itens.length === 0
        ? "Escolha ao menos uma foto ou vídeo."
        : midias.itens.some((i) => !i.arquivo && !i.url)
          ? "O arquivo deste post não está mais guardado. Toque em Trocar e escolha outra foto ou vídeo."
          : accountIds.length === 0
            ? "Escolha ao menos uma conta de destino."
            : erroDoHorario(dataHora, publicarAgora) ?? erroDaLegenda(caption) ?? erroColab ?? null;
    setErro(problema);
    if (problema) return;

    const podeTerSaido = destinos.some((d) => d.status !== "success" && accountIds.includes(d.account_id) && explicarErro(d.error_message)?.motivo === "travou_no_meio");
    if (podeTerSaido && !confirm("Esta publicação parou no meio e pode ter saído. Você já conferiu no Instagram que ela não está lá?")) return;
    if (!(await confirmarProporcaoFeed(midias.itens.flatMap((i) => i.arquivo ?? [])))) return;

    setProgresso("Salvando…");
    try {
      const mudouMidias = midias.itens.map((i) => i.id ?? "nova").join() !== guardadas.map((m) => m.id).join();
      const media = mudouMidias ? await enviarMidias(midias.itens, setProgresso) : undefined;
      setProgresso("Salvando…");
      const json = await chamarApi(
        `/api/feed-posts/${post.id}`,
        corpoJson("PATCH", {
          caption,
          ...(publicarAgora ? { publicarAgora: true } : { scheduledAt: deCampoDataHora(dataHora).toISOString() }),
          accountIds,
          colaboradores,
          media,
          ...(podeTerSaido ? { confirmar: true } : {}),
        })
      );
      onSalvo(json.post);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao salvar a publicação.");
      setProgresso(null);
    }
  }

  return (
    <Sheet aberta onFechar={() => !ocupado && onFechar()} titulo="Editar publicação">
      <div className="space-y-4">
        <EscolherMidias midias={midias} desabilitado={ocupado} />
        <PreviaDoPost midias={midias} conta={contas.find((c) => c.id === accountIds[0])} legenda={caption} />
        <CampoLegenda value={caption} onChange={setCaption} disabled={ocupado} />
        <CampoColaboradores value={colaboradoresTexto} onChange={setColaboradoresTexto} disabled={ocupado} />
        <EscolherContas contas={contas} escolhidas={accountIds} onChange={setAccountIds} disabled={ocupado} />
        <QuandoSai
          dataHora={dataHora}
          publicarAgora={publicarAgora}
          onChange={(d, agora) => {
            setDataHora(d);
            setPublicarAgora(agora);
          }}
          disabled={ocupado}
        />
        <AvisoDeErro texto={erro} />
        <button type="button" onClick={salvar} disabled={ocupado} className="min-h-[48px] w-full rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
          {progresso ?? "Salvar"}
        </button>
      </div>
    </Sheet>
  );
}

"use client";

import { useState } from "react";
import MensagemOriginal from "@/components/ui/MensagemOriginal";
import Miniatura from "@/components/ui/Miniatura";
import TentarDeNovo from "@/components/ui/TentarDeNovo";
import { cx } from "@/components/ui/cx";
import { chamarApi } from "@/lib/chamarApi";
import { explicarErro, type MotivoErro } from "@/lib/explicarErro";
import { urlMiniatura } from "@/lib/miniatura";
import type { FeedPostComDetalhes, FeedPostStatus } from "@/types/database";
import { formatarDataHora } from "./datas";

const STATUS_INFO: Record<FeedPostStatus, { cor: string; texto: string }> = {
  pending: { cor: "bg-amber-50 text-amber-700", texto: "Agendado" },
  publishing: { cor: "bg-blue-50 text-blue-700", texto: "Publicando…" },
  success: { cor: "bg-green-50 text-green-700", texto: "Publicado" },
  error: { cor: "bg-red-50 text-red-700", texto: "Erro" },
};

const BOTAO = "min-h-[44px] rounded-xl px-3 text-sm font-medium hover:bg-slate-50 disabled:opacity-60";
const PRINCIPAL = "mb-1 mt-2 min-h-[44px] w-full rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 md:w-auto";

// Um post na lista do Feed: capa, quando sai, contas, o que deu errado e as ações.
export default function CardPost({
  post,
  destacado,
  onEditar,
  onAtualizado,
  onExcluido,
}: {
  post: FeedPostComDetalhes;
  destacado: boolean;
  onEditar: () => void;
  onAtualizado: (post: FeedPostComDetalhes) => void;
  onExcluido: (id: string) => void;
}) {
  const [excluindo, setExcluindo] = useState(false);
  const [erroExclusao, setErroExclusao] = useState<string | null>(null);

  const midias = [...(post.feed_post_media ?? [])].sort((a, b) => a.position - b.position);
  const midia = midias[0];
  const contas = post.feed_post_accounts ?? [];
  const comFalha = contas.filter((c) => c.status === "error" && c.error_message);
  const status = STATUS_INFO[post.status];
  const podeEditar = post.status === "pending" || post.status === "error";
  // Depois de publicado não faz mais sentido excluir por aqui (a mídia original já nem
  // existe mais) — some da tela sozinha quando sair dos 15 mais recentes.
  const podeExcluir = post.status !== "success";

  const faltam = contas.filter((c) => c.status !== "success");
  const podeTentar = post.status === "error" && faltam.length > 0 && midias.length > 0 && midias.every((m) => m.media_url);
  const comMotivo = (motivo: MotivoErro) => faltam.filter((c) => explicarErro(c.error_message)?.motivo === motivo);
  const paradas = comMotivo("travou_no_meio");
  // Arquivo recusado seria recusado outra vez: o botão principal vira "Trocar a arte".
  const trocarArte = post.status === "error" && (!podeTentar || comMotivo("midia_recusada").length > 0);

  const tentarDeNovo = (className: string) => (
    <TentarDeNovo
      rota={`/api/feed-posts/${post.id}/tentar-de-novo`}
      parouNoMeio={paradas.length > 0}
      usuario={paradas[0]?.accounts.ig_username}
      detalhe={contas.length > 1 ? `Só onde ainda não saiu: ${faltam.map((c) => c.accounts.name.trim()).join(", ")}.` : undefined}
      className={className}
      aoConcluir={(json) => onAtualizado(json.post)}
    />
  );

  async function excluir() {
    const aviso =
      post.status === "publishing"
        ? "Essa publicação já foi enviada ao Instagram — excluir aqui só remove o registro do agendador, NÃO apaga o post lá. Excluir mesmo assim?"
        : "Excluir essa publicação agendada?";
    if (!confirm(aviso)) return;

    setExcluindo(true);
    setErroExclusao(null);
    try {
      await chamarApi(`/api/feed-posts/${post.id}`, { method: "DELETE" });
      onExcluido(post.id);
    } catch (err) {
      setErroExclusao(err instanceof Error ? err.message : "Erro ao excluir a publicação.");
      setExcluindo(false);
    }
  }

  return (
    <div id={`post-${post.id}`} className={cx("flex items-start gap-3 rounded-xl2 bg-white p-3 shadow-sm", destacado ? "ring-2 ring-brand-400" : "ring-1 ring-slate-200")}>
      {midia && <Miniatura url={urlMiniatura("feed", midia.id)} video={midia.media_type === "VIDEO"} className="h-16 w-[52px]" />}

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span className="whitespace-nowrap text-sm font-medium text-slate-700">{formatarDataHora(post.scheduled_at)}</span>
          <span className="flex shrink-0 flex-wrap items-center gap-1.5">
            {post.source === "drive" && <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700">Drive</span>}
            {post.media_type === "REELS" && <span className="rounded-full bg-purple-50 px-2 py-0.5 text-[11px] font-medium text-purple-700">Reels</span>}
            {post.media_type === "CAROUSEL" && (
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">Carrossel · {midias.length} itens</span>
            )}
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${status.cor}`}>{status.texto}</span>
          </span>
        </div>
        <p className="break-words text-xs text-slate-500">{contas.map((c) => c.accounts.name.trim()).join(", ") || "Nenhuma conta"}</p>
        {post.caption && <p className="mt-1 line-clamp-2 text-xs text-slate-600">{post.caption}</p>}
        {(post.colaboradores ?? []).length > 0 && (
          <p className="mt-1 text-xs text-brand-700">Collab com {(post.colaboradores ?? []).map((c) => `@${c}`).join(", ")}</p>
        )}
        {comFalha.length > 0
          ? comFalha.map((c) => <MotivoDaFalha key={c.id} conta={contas.length > 1 ? c.accounts.name.trim() : null} mensagem={c.error_message!} />)
          : post.status === "error" && post.error_message && <MotivoDaFalha conta={null} mensagem={post.error_message} />}

        {(podeEditar || podeExcluir) && (
          <div className="-mb-1 mt-2 border-t border-slate-100 pt-1">
            {trocarArte ? (
              <button type="button" onClick={onEditar} className={PRINCIPAL}>
                Trocar a arte
              </button>
            ) : (
              podeTentar && tentarDeNovo(PRINCIPAL)
            )}
            <div className="-ml-3 flex flex-wrap items-center gap-x-2">
              {trocarArte && podeTentar && tentarDeNovo(cx(BOTAO, "text-slate-600 hover:text-brand-600"))}
              {podeEditar && !trocarArte && (
                <button type="button" onClick={onEditar} className={cx(BOTAO, "text-slate-600 hover:text-brand-600")}>
                  Editar
                </button>
              )}
              {podeExcluir && (
                <button type="button" onClick={excluir} disabled={excluindo} className={cx(BOTAO, "text-red-600 hover:bg-red-50")}>
                  {excluindo ? "…" : "Excluir"}
                </button>
              )}
            </div>
          </div>
        )}
        {erroExclusao && <p className="mt-1 text-xs text-red-600">{erroExclusao}</p>}
      </div>
    </div>
  );
}

// O erro da Meta vem em inglês e técnico: aqui sai em português, com o original à mão.
function MotivoDaFalha({ conta, mensagem }: { conta: string | null; mensagem: string }) {
  const motivo = explicarErro(mensagem);
  return (
    <div className="mt-1.5 rounded-lg bg-red-50 px-2.5 py-2 text-xs text-red-700">
      <p className="break-words">
        <strong>
          {conta && <>{conta}: </>}
          {motivo?.titulo}.
        </strong>{" "}
        {motivo?.explicacao}
      </p>
      <MensagemOriginal texto={mensagem} />
    </div>
  );
}

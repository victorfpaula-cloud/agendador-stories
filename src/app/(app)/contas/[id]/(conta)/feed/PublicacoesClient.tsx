"use client";

import { useState } from "react";
import { IconeMaisSinal } from "@/components/ui/Icones";
import Sheet from "@/components/ui/Sheet";
import { useAncora } from "@/components/ui/useAncora";
import type { FeedPostComDetalhes } from "@/types/database";
import type { ContaParaEscolher } from "./campos";
import CardPost from "./CardPost";
import ComporPost from "./ComporPost";
import EditarPost from "./EditarPost";

const porHorario = (a: FeedPostComDetalhes, b: FeedPostComDetalhes) => a.scheduled_at.localeCompare(b.scheduled_at);

// Feed da conta: o botão de criar e a lista, com a edição numa folha por cima.
export default function PublicacoesClient({
  accounts,
  defaultAccountId,
  initialPosts,
  abrirNovoInicial = false,
  editarInicial = null,
}: {
  accounts: ContaParaEscolher[];
  defaultAccountId: string;
  initialPosts: FeedPostComDetalhes[];
  // Vem do botão "+" (criação rápida): já abre a folha de novo post.
  abrirNovoInicial?: boolean;
  // Vem do "Trocar a arte" da tela Hoje: já abre a edição desse post.
  editarInicial?: string | null;
}) {
  const [posts, setPosts] = useState<FeedPostComDetalhes[]>(initialPosts);
  const [folhaAberta, setFolhaAberta] = useState(abrirNovoInicial);
  const [editandoId, setEditandoId] = useState(editarInicial);
  // Quem vem da tela Hoje chega com o post no endereço (#post-…).
  const ancora = useAncora();

  const aoCriar = (post: FeedPostComDetalhes) => setPosts((atual) => [...atual, post].sort(porHorario));
  const aoAtualizar = (post: FeedPostComDetalhes) => setPosts((atual) => atual.map((p) => (p.id === post.id ? post : p)).sort(porHorario));
  const aoExcluir = (id: string) => setPosts((atual) => atual.filter((p) => p.id !== id));

  const editando = posts.find((p) => p.id === editandoId && (p.status === "pending" || p.status === "error"));

  // Três grupos: o que ainda vai sair, o que falhou e o que já foi ao ar.
  const agendadas = posts.filter((p) => p.status === "pending" || p.status === "publishing");
  const comErro = posts.filter((p) => p.status === "error");
  const publicadas = posts.filter((p) => p.status === "success");

  function grupo(titulo: string, lista: FeedPostComDetalhes[]) {
    return (
      <div>
        <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">{titulo}</h2>
        <div className="space-y-2">
          {lista.map((post) => (
            <CardPost key={post.id} post={post} destacado={ancora === `post-${post.id}`} onEditar={() => setEditandoId(post.id)} onAtualizado={aoAtualizar} onExcluido={aoExcluir} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => setFolhaAberta(true)}
        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white hover:bg-brand-700"
      >
        <IconeMaisSinal className="h-5 w-5" />
        Novo post
      </button>

      <Sheet aberta={folhaAberta} onFechar={() => setFolhaAberta(false)} titulo="Novo post" manterMontada>
        <ComporPost accounts={accounts} defaultAccountId={defaultAccountId} onCriado={aoCriar} aoConcluir={() => setFolhaAberta(false)} />
      </Sheet>
      {editando && (
        <EditarPost
          key={editando.id}
          post={editando}
          accounts={accounts}
          onFechar={() => setEditandoId(null)}
          onSalvo={(post) => {
            aoAtualizar(post);
            setEditandoId(null);
          }}
        />
      )}

      {posts.length === 0 && (
        <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white/60 p-8 text-center text-sm text-slate-500">
          Nenhuma publicação ainda. Toque em Novo post para agendar a primeira.
        </div>
      )}
      {agendadas.length > 0 && grupo("Agendadas", agendadas)}
      {comErro.length > 0 && grupo("Precisam de atenção", comErro)}
      {publicadas.length > 0 && grupo("Publicadas", publicadas)}
    </div>
  );
}

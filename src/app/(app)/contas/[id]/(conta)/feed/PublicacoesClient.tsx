"use client";

import { useState } from "react";
import { enviarMidiaDireto } from "@/lib/uploadDireto";
import { gerarThumbnail } from "@/lib/thumbnail";
import { confirmarProporcaoFeed } from "@/lib/proporcao";
import { prepararImagem } from "@/lib/imagemCliente";
import Sheet from "@/components/ui/Sheet";
import { IconeMaisSinal } from "@/components/ui/Icones";
import CampoDataHora from "./CampoDataHora";
import { normalizarColaboradores } from "@/lib/colaboradores";
import type { FeedPostComDetalhes, FeedPostStatus } from "@/types/database";

const BUCKET = "feed-media";

// Mesmo padrão de tratamento de erro usado no resto do app: evita travar
// silenciosamente se a sessão expirou ou o servidor respondeu algo inesperado.
async function chamarApi(input: string, init?: RequestInit) {
  let res: Response;
  try {
    res = await fetch(input, init);
  } catch {
    throw new Error("Sem conexão com o servidor. Verifique sua internet e tente de novo.");
  }

  if (res.status === 401 || res.redirected || res.url.includes("/login")) {
    throw new Error("Sua sessão expirou. Atualize a página e faça login de novo.");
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

// Formata em pt-BR, sempre no fuso de São Paulo — mesmo padrão usado pro
// resto do app (agoraEmSaoPaulo em src/lib/days.ts), pra bater com o
// horário que o cron efetivamente usa pra decidir o que já é "devido".
function formatarDataHora(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

// "2026-08-29T17:00:00.000Z" -> "2026-08-29T14:00" (formato local que o
// <input type="datetime-local"> espera), já convertido pro fuso de São
// Paulo — pra abrir o formulário de edição já com o horário certo na tela.
function paraCampoDataHora(iso: string): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

// Caminho de volta: o que está no campo é sempre horário de São Paulo, mesmo
// se o aparelho estiver em outro fuso.
function deCampoDataHora(valor: string): Date {
  return new Date(`${valor}:00-03:00`);
}

// Mesma regra usada no servidor (/api/feed-posts) pra decidir o tipo do
// post só pela quantidade/tipo de arquivo — mostrado aqui só como
// informação pro usuário, quem decide de verdade é o servidor.
function tipoDetectado(files: File[]): string | null {
  if (files.length === 0) return null;
  if (files.length === 1) return files[0].type.startsWith("video/") ? "Reels" : "Post no feed";
  return `Carrossel (${files.length} itens)`;
}

type Conta = { id: string; name: string; ig_username: string | null };

export default function PublicacoesClient({
  accounts,
  defaultAccountId,
  initialPosts,
  abrirNovoInicial = false,
}: {
  accounts: Conta[];
  defaultAccountId?: string;
  initialPosts: FeedPostComDetalhes[];
  // Vem do botão "+" (criação rápida): já abre a folha de novo post.
  abrirNovoInicial?: boolean;
}) {
  const [posts, setPosts] = useState<FeedPostComDetalhes[]>(initialPosts);
  const [folhaAberta, setFolhaAberta] = useState(abrirNovoInicial);

  function aoCriar(post: FeedPostComDetalhes) {
    setPosts((atual) =>
      [...atual, post].sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))
    );
  }

  function aoAtualizar(post: FeedPostComDetalhes) {
    setPosts((atual) =>
      atual
        .map((p) => (p.id === post.id ? post : p))
        .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))
    );
  }

  function aoExcluir(id: string) {
    setPosts((atual) => atual.filter((p) => p.id !== id));
  }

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
            <CardPost key={post.id} post={post} accounts={accounts} onAtualizado={aoAtualizar} onExcluido={aoExcluir} />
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

function ComporPost({
  accounts,
  defaultAccountId,
  onCriado,
  aoConcluir,
}: {
  accounts: Conta[];
  defaultAccountId?: string;
  onCriado: (post: FeedPostComDetalhes) => void;
  // Chamado quando a confirmação de "publicação criada" é dispensada.
  aoConcluir?: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [caption, setCaption] = useState("");
  // Colaboradores (collab): @ digitados a cada publicação (até 3).
  const [colaboradoresTexto, setColaboradoresTexto] = useState("");
  // Pré-marca a conta atual (quem entrou por dentro da conta X já quer mandar
  // pra X por padrão), mas continua dando pra marcar outras — broadcast
  // continua existindo, só a entrada mudou (ver PublicacoesDaContaPage).
  const [accountIds, setAccountIds] = useState<string[]>(defaultAccountId ? [defaultAccountId] : []);
  const [dataHora, setDataHora] = useState("");
  // "Publicar agora": sai no próximo ciclo do cron (até ~5 min), sem agendar
  // horário. Fica desligado por padrão e é exclusivo com a data/horário:
  // ligar um desliga o outro.
  const [publicarAgora, setPublicarAgora] = useState(false);
  // Muda a cada publicação criada pra recriar o seletor de arquivo (campo de
  // arquivo não controlado não limpa sozinho — antes ficava mostrando o nome
  // da foto anterior, como se a página não tivesse atualizado).
  const [inputKey, setInputKey] = useState(0);
  const [sucesso, setSucesso] = useState<null | "agendada" | "agora">(null);
  const [enviando, setEnviando] = useState(false);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const tipo = tipoDetectado(files);

  function alternarConta(id: string) {
    setAccountIds((atual) => (atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id]));
  }

  async function publicar() {
    setErro(null);

    if (files.length === 0) {
      setErro("Escolha ao menos uma foto ou vídeo.");
      return;
    }
    if (files.length > 10) {
      setErro("Carrossel aceita no máximo 10 arquivos.");
      return;
    }
    if (accountIds.length === 0) {
      setErro("Escolha ao menos uma conta de destino.");
      return;
    }
    if (!publicarAgora && !dataHora) {
      setErro("Escolha a data e o horário do agendamento — ou ligue \"Publicar agora\".");
      return;
    }
    const scheduledAt = publicarAgora ? new Date() : deCampoDataHora(dataHora);
    if (!publicarAgora && (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now())) {
      setErro("A data/horário do agendamento precisa ser no futuro.");
      return;
    }
    const foiAgora = publicarAgora;
    const { lista: colaboradores, erro: erroColab } = normalizarColaboradores(colaboradoresTexto);
    if (erroColab) {
      setErro(erroColab);
      return;
    }
    if (!(await confirmarProporcaoFeed(files))) return;

    setEnviando(true);
    try {
      // Um upload de cada vez, na ordem em que os arquivos foram escolhidos
      // — o servidor usa essa mesma ordem como ordem do carrossel. Junto
      // com cada arquivo, gera uma miniatura pequena no navegador (fica
      // guardada pra sempre mesmo depois que o arquivo original for
      // apagado do Storage após a publicação — ver /api/cron/publicar-feed).
      const midias: { url: string; path: string; mediaType: string; thumbnailDataUrl: string | null }[] = [];
      for (let i = 0; i < files.length; i++) {
        setProgresso(files.length > 1 ? `Enviando arquivo ${i + 1} de ${files.length}…` : "Enviando mídia…");
        const arquivoFinal = await prepararImagem(files[i]);
        const midia = await enviarMidiaDireto(arquivoFinal, { bucket: BUCKET, pasta: "manual" });
        const thumbnailDataUrl = await gerarThumbnail(arquivoFinal);
        midias.push({ ...midia, thumbnailDataUrl });
      }

      setProgresso(foiAgora ? "Enviando pra publicar…" : "Agendando…");
      const json = await chamarApi("/api/feed-posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caption,
          scheduledAt: scheduledAt.toISOString(),
          publicarAgora: foiAgora,
          accountIds,
          colaboradores,
          media: midias,
        }),
      });

      onCriado(json.post);
      setFiles([]);
      setCaption("");
      setColaboradoresTexto("");
      setAccountIds(defaultAccountId ? [defaultAccountId] : []);
      setDataHora("");
      setPublicarAgora(false);
      setInputKey((k) => k + 1);
      setSucesso(foiAgora ? "agora" : "agendada");
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao agendar a publicação.");
    } finally {
      setEnviando(false);
      setProgresso(null);
    }
  }

  return (
    <div>
      <div className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-500">Foto(s) ou vídeo</span>
          <input
            key={inputKey}
            type="file"
            accept="image/*,video/*"
            multiple
            disabled={enviando}
            onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-brand-700 hover:file:bg-brand-100"
          />
          {/* Sem nada pra marcar: 1 vídeo vira Reels, 1 foto vira post no
              feed, 2 ou mais arquivos viram carrossel — automático. */}
          {files.length > 0 && (
            <div className="mt-1.5 space-y-0.5">
              {files.map((f, i) => (
                <span key={i} className="block truncate text-xs text-slate-400">
                  {f.name}
                </span>
              ))}
              {tipo && (
                <span className="mt-1 inline-block rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700">
                  {tipo}
                </span>
              )}
            </div>
          )}
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-500">Legenda</span>
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            disabled={enviando}
            rows={3}
            placeholder="Legenda do post (opcional)"
            className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
          />
        </label>

        <CampoColaboradores value={colaboradoresTexto} onChange={setColaboradoresTexto} disabled={enviando} />

        <div>
          <span className="mb-1 block text-xs font-medium text-slate-500">
            Contas ({accountIds.length === 0 ? "nenhuma selecionada" : `${accountIds.length} selecionada(s)`})
          </span>
          <div className="max-h-40 space-y-0.5 overflow-y-auto rounded-md border border-slate-300 p-1.5">
            {accounts.length === 0 && (
              <p className="px-1.5 py-1 text-xs text-slate-400">Nenhuma conta ativa disponível.</p>
            )}
            {accounts.map((conta) => (
              <label
                key={conta.id}
                className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-sm hover:bg-slate-50"
              >
                <input
                  type="checkbox"
                  checked={accountIds.includes(conta.id)}
                  onChange={() => alternarConta(conta.id)}
                  disabled={enviando}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                />
                <span className="text-slate-700">
                  {conta.name}
                  {conta.ig_username ? ` (@${conta.ig_username})` : ""}
                </span>
              </label>
            ))}
          </div>
        </div>

        <div className={`block ${publicarAgora ? "opacity-50" : ""}`}>
          <span className="mb-1 block text-xs font-medium text-slate-500">Data e horário</span>
          <CampoDataHora
            value={dataHora}
            onChange={(valor) => {
              setDataHora(valor);
              if (valor) setPublicarAgora(false);
            }}
            disabled={enviando || publicarAgora}
          />
        </div>

        <label className="flex cursor-pointer items-start gap-2 rounded-md bg-slate-50 px-2.5 py-2 text-sm ring-1 ring-slate-200">
          <input
            type="checkbox"
            checked={publicarAgora}
            onChange={(e) => {
              setPublicarAgora(e.target.checked);
              if (e.target.checked) setDataHora("");
            }}
            disabled={enviando}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
          />
          <span className="text-slate-700">
            <strong>Publicar agora</strong>
            <span className="block text-xs text-slate-500">
              Sai no próximo ciclo do agendador (em até 5 minutos), sem escolher horário. Ao ligar, o agendamento é desligado.
            </span>
          </span>
        </label>

        <button
          type="button"
          onClick={publicar}
          disabled={enviando}
          className="w-full rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
        >
          {enviando ? progresso ?? "Agendando…" : publicarAgora ? "Publicar agora" : "Agendar publicação"}
        </button>

        {erro && <p className="text-xs text-red-600">{erro}</p>}
      </div>

      {sucesso && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            setSucesso(null);
            aoConcluir?.();
          }}
        >
          <div className="w-full max-w-sm rounded-xl2 bg-white p-6 text-center shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-green-100 text-2xl text-green-600">✓</div>
            <h3 className="text-base font-semibold text-slate-900">
              {sucesso === "agora" ? "Enviada pra publicar!" : "Publicação agendada com sucesso!"}
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {sucesso === "agora"
                ? "Ela sai no próximo ciclo do agendador, em até 5 minutos."
                : "Ela já está na lista de agendadas."}
            </p>
            <button
              type="button"
              autoFocus
              onClick={() => {
                setSucesso(null);
                aoConcluir?.();
              }}
              className="mt-4 w-full rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const STATUS_INFO: Record<FeedPostStatus, { cor: string; texto: string }> = {
  pending: { cor: "bg-amber-50 text-amber-700", texto: "Agendado" },
  publishing: { cor: "bg-blue-50 text-blue-700", texto: "Publicando…" },
  success: { cor: "bg-green-50 text-green-700", texto: "Publicado" },
  error: { cor: "bg-red-50 text-red-700", texto: "Erro" },
};

function CardPost({
  post,
  accounts,
  onAtualizado,
  onExcluido,
}: {
  post: FeedPostComDetalhes;
  accounts: Conta[];
  onAtualizado: (post: FeedPostComDetalhes) => void;
  onExcluido: (id: string) => void;
}) {
  const [editando, setEditando] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const [erroExclusao, setErroExclusao] = useState<string | null>(null);

  const midias = [...(post.feed_post_media ?? [])].sort((a, b) => a.position - b.position);
  const midia = midias[0];
  const contas = post.feed_post_accounts ?? [];
  const status = STATUS_INFO[post.status];
  const podeEditar = post.status === "pending";
  // Depois de publicado não faz mais sentido excluir por aqui (a mídia
  // original já nem existe mais no Storage) — some da tela sozinha quando
  // sair dos 15 mais recentes (ver /api/cron/publicar-feed).
  const podeExcluir = post.status !== "success";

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

  if (editando) {
    return (
      <EditarPost
        post={post}
        accounts={accounts}
        onSalvo={(atualizado) => {
          onAtualizado(atualizado);
          setEditando(false);
        }}
        onCancelar={() => setEditando(false)}
      />
    );
  }

  return (
    <div className="flex items-start gap-3 rounded-xl2 bg-white p-3 shadow-sm ring-1 ring-slate-200">
      {midia && (
        <MiniaturaMidia thumbnailDataUrl={midia.thumbnail_data_url} />
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-slate-700">{formatarDataHora(post.scheduled_at)}</span>
          <span className="flex shrink-0 items-center gap-1.5">
            {post.source === "drive" && (
              <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700">
                Drive
              </span>
            )}
            {post.media_type === "REELS" && (
              <span className="rounded-full bg-purple-50 px-2 py-0.5 text-[11px] font-medium text-purple-700">
                Reels
              </span>
            )}
            {post.media_type === "CAROUSEL" && (
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                Carrossel · {midias.length} itens
              </span>
            )}
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${status.cor}`}>{status.texto}</span>
          </span>
        </div>
        <p className="truncate text-xs text-slate-500">
          {contas.map((c) => c.accounts.name).join(", ") || "Nenhuma conta"}
        </p>
        {post.caption && <p className="mt-1 line-clamp-2 text-xs text-slate-600">{post.caption}</p>}
        {(post.colaboradores ?? []).length > 0 && (
          <p className="mt-1 text-xs text-brand-700">Collab com {(post.colaboradores ?? []).map((c) => `@${c}`).join(", ")}</p>
        )}
        {post.status === "error" && post.error_message && !contas.some((c) => c.status === "error" && c.error_message === post.error_message) && (
          <p className="mt-1 text-xs text-red-600">{post.error_message}</p>
        )}
        {contas
          .filter((c) => c.status === "error" && c.error_message)
          .map((c) => (
            <p key={c.id} className="mt-1 break-words text-xs text-red-600">
              <strong>{c.accounts.name}:</strong> {c.error_message}
            </p>
          ))}

        <div className="mt-2 flex items-center gap-3 border-t border-slate-100 pt-2">
          {podeEditar && (
            <button
              type="button"
              onClick={() => setEditando(true)}
              className="text-xs font-medium text-slate-500 hover:text-brand-600"
            >
              Editar
            </button>
          )}
          {podeExcluir && (
            <button
              type="button"
              onClick={excluir}
              disabled={excluindo}
              className="text-xs font-medium text-red-500 hover:text-red-700 disabled:opacity-60"
            >
              {excluindo ? "…" : "Excluir"}
            </button>
          )}
        </div>
        {erroExclusao && <p className="mt-1 text-xs text-red-600">{erroExclusao}</p>}
      </div>
    </div>
  );
}

// Formulário de edição inline — substitui o card enquanto está aberto.
// Só edita legenda, data/horário e contas-alvo (não dá pra trocar a mídia
// por aqui). Só é chamado com posts 'pending', então nem tenta lidar com
// os outros status.
function EditarPost({
  post,
  accounts,
  onSalvo,
  onCancelar,
}: {
  post: FeedPostComDetalhes;
  accounts: Conta[];
  onSalvo: (post: FeedPostComDetalhes) => void;
  onCancelar: () => void;
}) {
  const [caption, setCaption] = useState(post.caption);
  const [colaboradoresTexto, setColaboradoresTexto] = useState((post.colaboradores ?? []).map((c) => `@${c}`).join(", "));
  const [accountIds, setAccountIds] = useState<string[]>(
    (post.feed_post_accounts ?? []).map((c) => c.account_id)
  );
  const [dataHora, setDataHora] = useState(paraCampoDataHora(post.scheduled_at));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  function alternarConta(id: string) {
    setAccountIds((atual) => (atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id]));
  }

  async function salvar() {
    setErro(null);

    if (accountIds.length === 0) {
      setErro("Escolha ao menos uma conta de destino.");
      return;
    }
    if (!dataHora) {
      setErro("Escolha a data e o horário do agendamento.");
      return;
    }
    const scheduledAt = deCampoDataHora(dataHora);
    if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now()) {
      setErro("A data/horário do agendamento precisa ser no futuro.");
      return;
    }

    const { lista: colaboradores, erro: erroColab } = normalizarColaboradores(colaboradoresTexto);
    if (erroColab) {
      setErro(erroColab);
      return;
    }

    setSalvando(true);
    try {
      const json = await chamarApi(`/api/feed-posts/${post.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caption,
          scheduledAt: scheduledAt.toISOString(),
          accountIds,
          colaboradores,
        }),
      });
      onSalvo(json.post);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao salvar a publicação.");
    } finally {
      setSalvando(false);
    }
  }

  const midias = [...(post.feed_post_media ?? [])].sort((a, b) => a.position - b.position);
  const midia = midias[0];

  return (
    <div className="rounded-xl2 bg-white p-3 shadow-sm ring-2 ring-brand-300">
      <div className="flex items-start gap-3">
        {midia && (
        <MiniaturaMidia thumbnailDataUrl={midia.thumbnail_data_url} />
      )}
        <p className="pt-1.5 text-xs text-slate-400">
          A mídia não dá pra trocar por aqui — só legenda, contas e horário. Pra trocar a mídia,
          exclua e crie de novo.
        </p>
      </div>

      <div className="mt-3 space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-500">Legenda</span>
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            disabled={salvando}
            rows={3}
            placeholder="Legenda do post (opcional)"
            className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
          />
        </label>

        <CampoColaboradores value={colaboradoresTexto} onChange={setColaboradoresTexto} disabled={salvando} />

        <div>
          <span className="mb-1 block text-xs font-medium text-slate-500">
            Contas ({accountIds.length === 0 ? "nenhuma selecionada" : `${accountIds.length} selecionada(s)`})
          </span>
          <div className="max-h-40 space-y-0.5 overflow-y-auto rounded-md border border-slate-300 p-1.5">
            {accounts.map((conta) => (
              <label
                key={conta.id}
                className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-sm hover:bg-slate-50"
              >
                <input
                  type="checkbox"
                  checked={accountIds.includes(conta.id)}
                  onChange={() => alternarConta(conta.id)}
                  disabled={salvando}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                />
                <span className="text-slate-700">
                  {conta.name}
                  {conta.ig_username ? ` (@${conta.ig_username})` : ""}
                </span>
              </label>
            ))}
          </div>
        </div>

        <div className="block">
          <span className="mb-1 block text-xs font-medium text-slate-500">Data e horário</span>
          <CampoDataHora value={dataHora} onChange={setDataHora} disabled={salvando} />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={salvar}
            disabled={salvando}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {salvando ? "Salvando…" : "Salvar"}
          </button>
          <button
            type="button"
            onClick={onCancelar}
            disabled={salvando}
            className="rounded-lg px-4 py-2 text-sm font-medium text-slate-500 hover:bg-slate-50"
          >
            Cancelar
          </button>
        </div>

        {erro && <p className="text-xs text-red-600">{erro}</p>}
      </div>
    </div>
  );
}

// Só mostra a miniatura pequena (gerada no navegador pro fluxo manual, ou
// pelo próprio Google Drive pro fluxo automático — ver baixarThumbnailDrive
// em src/lib/drive.ts). De propósito NUNCA cai pro arquivo original como
// "preview": ele pode ter vários MB (foto em alta resolução, vídeo inteiro),
// e usar isso só pra desenhar um quadradinho de 48x48px foi o que causou o
// estouro de "Cached Egress" do Supabase em 02/09/2026 — cada abertura da
// tela baixava o arquivo inteiro de novo, pra cada post sem miniatura. Sem
// miniatura, mostra um quadradinho genérico — não é bonito, mas nunca
// consome banda à toa.
function MiniaturaMidia({ thumbnailDataUrl }: { thumbnailDataUrl: string | null }) {
  if (thumbnailDataUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={thumbnailDataUrl} alt="" className="h-12 w-12 shrink-0 rounded-md object-cover" />;
  }
  return (
    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-400">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
        <rect x="3" y="4" width="18" height="16" rx="2.5" />
        <circle cx="8.5" cy="9.5" r="1.5" />
        <path d="M21 15l-5.5-5.5a1.5 1.5 0 0 0-2.1 0L3 20" />
      </svg>
    </div>
  );
}

// Campo de colaboradores (collab) — o @ é digitado a cada publicação.
function CampoColaboradores({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (valor: string) => void;
  disabled?: boolean;
}) {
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
        className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
      />
      <span className="mt-1 block text-[11px] text-slate-400">
        O convite de collab sai junto com a publicação; a outra conta precisa aceitar no Instagram. Se o Instagram recusar o convite, o post sai normalmente, sem o collab, e você recebe um e-mail avisando.
      </span>
    </label>
  );
}

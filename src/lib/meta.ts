import type { PendingConnectionPage } from "@/types/database";
import { abrirChave, ChaveNaoAbre } from "@/lib/chaves";

// Funções de integração com a Graph API do Meta (Facebook Login for Business +
// Instagram Content Publishing). Documentação oficial:
// https://developers.facebook.com/docs/instagram-platform

const GRAPH_VERSION = process.env.GRAPH_API_VERSION || "v20.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

class MetaApiError extends Error {
  constructor(message: string, public details?: unknown) {
    super(message);
    this.name = "MetaApiError";
  }
}

async function graphFetch(path: string, campos: Record<string, string>, method: "GET" | "POST" = "GET", limiteMs?: number) {
  const url = new URL(`${GRAPH_BASE}${path}`);
  // As chaves das contas vêm cifradas do banco e só são abertas aqui.
  const params = campos.access_token ? { ...campos, access_token: abrirChave(campos.access_token) } : campos;

  let body: URLSearchParams | undefined;
  if (method === "GET") {
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  } else {
    body = new URLSearchParams(params);
  }

  const res = await fetch(url.toString(), {
    method,
    body,
    headers: method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : undefined,
    cache: "no-store",
    ...(limiteMs ? { signal: AbortSignal.timeout(limiteMs) } : {}),
  });

  const json = await res.json().catch(() => null);

  if (!res.ok || json?.error) {
    throw new MetaApiError(json?.error?.message || `Erro na Graph API (HTTP ${res.status})`, json?.error);
  }

  return json;
}

// ---------- OAuth ----------

export function montarUrlAutorizacaoFacebook(state: string) {
  const url = new URL("https://www.facebook.com/v20.0/dialog/oauth");
  url.searchParams.set("client_id", process.env.FACEBOOK_APP_ID!);
  url.searchParams.set("redirect_uri", process.env.FACEBOOK_REDIRECT_URI!);
  url.searchParams.set("state", state);
  url.searchParams.set("scope", "public_profile");
  return url.toString();
}

export async function trocarCodigoPorTokenCurto(code: string) {
  const json = await graphFetch("/oauth/access_token", {
    client_id: process.env.FACEBOOK_APP_ID!,
    client_secret: process.env.FACEBOOK_APP_SECRET!,
    redirect_uri: process.env.FACEBOOK_REDIRECT_URI!,
    code,
  });
  return json.access_token as string;
}

export async function trocarPorTokenLongaDuracao(shortLivedToken: string) {
  const json = await graphFetch("/oauth/access_token", {
    grant_type: "fb_exchange_token",
    client_id: process.env.FACEBOOK_APP_ID!,
    client_secret: process.env.FACEBOOK_APP_SECRET!,
    fb_exchange_token: shortLivedToken,
  });
  return json.access_token as string;
}

interface PaginaFacebook {
  id: string;
  name: string;
  access_token: string;
  instagram_business_account?: { id: string; username?: string };
}

// Todas as Páginas que o token enxerga (a Meta manda de 100 em 100).
export async function listarPaginasGerenciadas(userAccessToken: string, campos = "id,name,access_token", limiteMs?: number): Promise<PaginaFacebook[]> {
  const paginas: PaginaFacebook[] = [];
  let depois: string | undefined;
  for (let volta = 0; volta < 20; volta++) {
    const json = await graphFetch("/me/accounts", {
      fields: campos,
      access_token: userAccessToken,
      limit: "100",
      ...(depois ? { after: depois } : {}),
    }, "GET", limiteMs);
    paginas.push(...((json.data ?? []) as PaginaFacebook[]));
    depois = json.paging?.next ? json.paging?.cursors?.after : undefined;
    if (!depois) break;
  }
  return paginas;
}

// ---------- Conferir a conexão (não publica nada) ----------

// "caiu" só quando a Meta diz que o problema é o acesso. Qualquer outra falha (rede,
// limite, instabilidade) é "sem_resposta": não prova nada, confere de novo depois.
export type EstadoDoAcesso = { estado: "ok" } | { estado: "caiu" | "sem_resposta"; motivo: string };

const LIMITE_CONFERENCIA_MS = 8_000;

function estadoPeloErro(err: unknown): EstadoDoAcesso {
  const motivo = err instanceof Error ? err.message : "Erro desconhecido";
  if (err instanceof ChaveNaoAbre) return { estado: "caiu", motivo };
  const { code, error_subcode: sub } = ((err as MetaApiError)?.details ?? {}) as { code?: number; error_subcode?: number };
  // 190/102 = acesso expirado; 10 e 200-299 = sem permissão; 100/33 = a conta não aparece mais para este acesso.
  const caiu = code === 190 || code === 102 || code === 10 || (code !== undefined && code >= 200 && code <= 299) || (code === 100 && sub === 33);
  return { estado: caiu ? "caiu" : "sem_resposta", motivo };
}

// Esta conta conseguiria publicar agora? Ler o limite de publicações pede as mesmas
// permissões de publicar.
export async function conferirAcesso(igUserId: string, pageAccessToken: string): Promise<EstadoDoAcesso> {
  try {
    await graphFetch(`/${igUserId}/content_publishing_limit`, { fields: "quota_usage", access_token: pageAccessToken }, "GET", LIMITE_CONFERENCIA_MS);
    return { estado: "ok" };
  } catch (err) {
    return estadoPeloErro(err);
  }
}

// O acesso geral (o que conecta e reconecta contas) ainda vale? Diz também quando vence.
export async function conferirAcessoGeral(token: string): Promise<EstadoDoAcesso & { venceEm?: Date }> {
  try {
    const json = await graphFetch("/debug_token", { input_token: token, access_token: token }, "GET", LIMITE_CONFERENCIA_MS);
    const d = (json?.data ?? {}) as { is_valid?: boolean; expires_at?: number; error?: { message?: string } };
    if (d.is_valid === false) return { estado: "caiu", motivo: d.error?.message ?? "O acesso não vale mais." };
    return { estado: "ok", ...(d.expires_at ? { venceEm: new Date(d.expires_at * 1000) } : {}) };
  } catch {
    // Nem todo acesso pode examinar a si mesmo: aí basta saber se ele ainda responde.
    try {
      await graphFetch("/me", { fields: "id", access_token: token }, "GET", LIMITE_CONFERENCIA_MS);
      return { estado: "ok" };
    } catch (err) {
      return estadoPeloErro(err);
    }
  }
}

async function buscarContaInstagramDaPagina(pageId: string, pageAccessToken: string) {
  const json = await graphFetch(`/${pageId}`, {
    fields: "instagram_business_account{id,username}",
    access_token: pageAccessToken,
  });
  return (json.instagram_business_account as { id: string; username?: string } | undefined) ?? null;
}

// Páginas com Instagram profissional, prontas para conectar. O Instagram já vem na
// própria lista: antes era uma consulta por Página, em fila, e conectar uma conta
// levava de 18 a 29 segundos. Só quem veio sem Instagram é conferido um a um, com o
// token da própria Página e vários ao mesmo tempo.
export async function listarPaginasComInstagram(userAccessToken: string): Promise<{ paginas: number; candidatas: PendingConnectionPage[] }> {
  let lista: PaginaFacebook[];
  try {
    lista = await listarPaginasGerenciadas(userAccessToken, "id,name,access_token,instagram_business_account{id,username}");
  } catch {
    // A Meta às vezes recusa a lista com muitos campos: pede só o básico.
    lista = await listarPaginasGerenciadas(userAccessToken);
  }

  let erro: unknown = null;
  const semInstagram = lista.filter((p) => !p.instagram_business_account);
  const JUNTAS = 10;
  for (let i = 0; i < semInstagram.length; i += JUNTAS) {
    await Promise.all(
      semInstagram.slice(i, i + JUNTAS).map(async (p) => {
        try {
          p.instagram_business_account = (await buscarContaInstagramDaPagina(p.id, p.access_token)) ?? undefined;
        } catch (err) {
          erro = err;
        }
      })
    );
  }

  const candidatas = lista.flatMap((p) =>
    p.instagram_business_account
      ? [{
          page_id: p.id,
          name: p.name,
          ig_user_id: p.instagram_business_account.id,
          ig_username: p.instagram_business_account.username ?? null,
          page_access_token: p.access_token,
        }]
      : []
  );
  // Uma Página com problema não impede as outras; mas, se não sobrou nenhuma, o
  // motivo verdadeiro é o erro da Meta.
  if (candidatas.length === 0 && erro) throw erro;
  return { paginas: lista.length, candidatas };
}

// Busca a foto de perfil atual do Instagram direto na Graph API, usando o
// token já salvo da conta. Como a URL retornada pelo Meta expira depois de
// um tempo, não vale a pena guardar no banco — é sempre buscada na hora de
// montar a tela de contas.
export async function buscarFotoDePerfilInstagram(igUserId: string, pageAccessToken: string) {
  const json = await graphFetch(`/${igUserId}`, {
    fields: "profile_picture_url",
    access_token: pageAccessToken,
  });
  return (json.profile_picture_url as string | undefined) ?? null;
}

// Últimos posts do FEED do Instagram (só leitura): legenda, tipo, link do post e
// da mídia. Stories não aparecem aqui (a Meta não lista Stories nessa rota).
export async function listarMidiasRecentesInstagram(igUserId: string, pageAccessToken: string, limite: number) {
  const json = await graphFetch(`/${igUserId}/media`, {
    fields: "id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp",
    limit: String(limite),
    access_token: pageAccessToken,
  });
  return (json.data ?? []) as {
    id: string;
    caption?: string;
    media_type?: string;
    media_product_type?: string;
    media_url?: string;
    thumbnail_url?: string;
    permalink?: string;
    timestamp?: string;
  }[];
}

// Desempenho do FEED (só leitura): curtidas e comentários dos últimos posts e
// número de seguidores. Usa os mesmos acessos que a conta já deu ao app.
export async function lerDesempenhoInstagram(igUserId: string, pageAccessToken: string, limite: number) {
  const [perfil, midias] = await Promise.all([
    graphFetch(`/${igUserId}`, { fields: "followers_count,media_count", access_token: pageAccessToken }),
    graphFetch(`/${igUserId}/media`, {
      fields: "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count",
      limit: String(limite),
      access_token: pageAccessToken,
    }),
  ]);
  return {
    seguidores: (perfil.followers_count ?? null) as number | null,
    totalDePosts: (perfil.media_count ?? null) as number | null,
    posts: (midias.data ?? []) as {
      id: string;
      caption?: string;
      media_type?: string;
      media_product_type?: string;
      permalink?: string;
      timestamp?: string;
      like_count?: number;
      comments_count?: number;
    }[],
  };
}

// ---------- Publicação de Stories ----------

interface CriarContainerParams {
  igUserId: string;
  pageAccessToken: string;
  mediaUrl: string;
  mediaType: "IMAGE" | "VIDEO";
}

export async function criarContainerDeStory({
  igUserId,
  pageAccessToken,
  mediaUrl,
  mediaType,
}: CriarContainerParams): Promise<string> {
  const params: Record<string, string> = {
    media_type: "STORIES",
    access_token: pageAccessToken,
  };

  if (mediaType === "VIDEO") {
    params.video_url = mediaUrl;
  } else {
    params.image_url = mediaUrl;
  }

  const json = await graphFetch(`/${igUserId}/media`, params, "POST");
  return json.id as string;
}

export async function statusDoContainer(containerId: string, pageAccessToken: string) {
  const json = await graphFetch(`/${containerId}`, {
    fields: "status_code",
    access_token: pageAccessToken,
  });
  return json.status_code as string; // EXPIRED | ERROR | FINISHED | IN_PROGRESS | PUBLISHED
}

/** Vídeos precisam ser processados pelo Meta antes de publicar; isso espera até ficar pronto. */
export async function esperarContainerFicarPronto(containerId: string, pageAccessToken: string, timeoutMs = 60_000) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeoutMs) {
    const status = await statusDoContainer(containerId, pageAccessToken);
    if (status === "FINISHED") return;
    if (status === "ERROR" || status === "EXPIRED") {
      throw new MetaApiError(`Processamento da mídia falhou (status: ${status})`);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new MetaApiError("Tempo esgotado esperando o processamento da mídia (vídeo).");
}

export async function publicarContainer(igUserId: string, containerId: string, pageAccessToken: string) {
  const json = await graphFetch(
    `/${igUserId}/media_publish`,
    { creation_id: containerId, access_token: pageAccessToken },
    "POST"
  );
  return json.id as string;
}

export async function publicarStory(params: CriarContainerParams): Promise<string> {
  const containerId = await criarContainerDeStory(params);

  // Antes, só esperava o processamento terminar pra vídeo — mas o Instagram
  // também processa imagens do lado dele (baixa a URL, valida) e às vezes
  // isso não é instantâneo. Publicar cedo demais gera o erro "Media ID is
  // not available". Por isso agora espera ficar pronto pros dois tipos —
  // na prática, pra imagem isso quase sempre resolve na primeira checagem.
  //
  // Achado em 16/09/2026: o padrão de 60s aqui, somado ao tempo de criar o
  // container e publicar, deixava praticamente zero folga dentro do limite
  // de 60s da função da Vercel (/api/cron/run, maxDuration=60) — se a espera
  // batesse perto do teto, a Vercel matava a função no meio do caminho,
  // ANTES do catch conseguir marcar erro e mandar e-mail. Resultado: o Story
  // ficava preso em 'publishing' pra sempre (bolinha amarela, sem erro, sem
  // aviso — 2 casos reais na conta "Único Sushi Bar"). Corrigido também com
  // uma trava que recupera reivindicações travadas há mais de 10 min (ver
  // reivindicar_publicacao), mas essa margem aqui reduz a chance de precisar
  // dessa rede de segurança: 40s de espera deixa ~20s de folga real pro
  // resto da função terminar a tempo de registrar o que aconteceu.
  //
  // Em 12/2026 a função passou a poder rodar até 300s (maxDuration=300), então a
  // espera subiu pra 120s — vídeo grande (dezenas de MB) demora mais pro
  // Instagram processar, e com 40s dava "tempo esgotado" à toa.
  await esperarContainerFicarPronto(containerId, params.pageAccessToken, 120_000);

  return publicarContainer(params.igUserId, containerId, params.pageAccessToken);
}

// ---------- Publicação no Feed (foto avulsa ou Reels) ----------
// Cobre uma mídia por post (foto ou Reels), em qualquer conta. Carrossel tem
// suas próprias funções, mais abaixo.

interface CriarContainerFeedParams {
  igUserId: string;
  pageAccessToken: string;
  mediaUrl: string;
  mediaType: "IMAGE" | "VIDEO" | "REELS";
  caption?: string;
  // Só fazem sentido pra mediaType === "REELS":
  shareToFeed?: boolean; // se também aparece na grade do feed, além da aba Reels
  coverUrl?: string; // capa customizada (opcional — sem isso o Instagram escolhe um frame do vídeo)
  // @ (sem arroba) de quem recebe o convite de collab junto com a publicação.
  colaboradores?: string[];
  // Chamado se o Instagram recusou o convite e o post foi criado SEM collab.
  aoRecusarColaboradores?: (motivo: string) => void;
}

// Cria o container do post (POST /{ig-user}/media). Com colaboradores, tenta
// primeiro COM o convite de collab; se o Instagram recusar (usuário digitado
// errado, conta que não aceita convites...), tenta de novo SEM o convite — o
// post nunca fica preso por causa do collab (pedido do Victor em 11/12/2026).
// Quem chamou é avisado por `aoRecusarColaboradores` pra mandar e-mail. Se
// também falhar sem o convite, o erro é de verdade e sobe normalmente.
async function criarContainerComColaboradores(
  igUserId: string,
  params: Record<string, string>,
  colaboradores?: string[],
  aoRecusarColaboradores?: (motivo: string) => void
): Promise<string> {
  const caminho = `/${igUserId}/media`;
  if (!colaboradores || colaboradores.length === 0) {
    const json = await graphFetch(caminho, params, "POST");
    return json.id as string;
  }
  try {
    const json = await graphFetch(caminho, { ...params, collaborators: JSON.stringify(colaboradores) }, "POST");
    return json.id as string;
  } catch (err) {
    if (!(err instanceof MetaApiError)) throw err;
    const json = await graphFetch(caminho, params, "POST");
    aoRecusarColaboradores?.(err.message);
    return json.id as string;
  }
}

export async function criarContainerDeFeed({
  igUserId,
  pageAccessToken,
  mediaUrl,
  mediaType,
  caption,
  shareToFeed,
  coverUrl,
  colaboradores,
  aoRecusarColaboradores,
}: CriarContainerFeedParams): Promise<string> {
  const params: Record<string, string> = {
    access_token: pageAccessToken,
  };

  if (mediaType === "REELS") {
    params.media_type = "REELS";
    params.video_url = mediaUrl;
    params.share_to_feed = shareToFeed ? "true" : "false";
    if (coverUrl) params.cover_url = coverUrl;
  } else if (mediaType === "VIDEO") {
    // Sem media_type=STORIES nem =REELS, um vídeo com video_url vira um post
    // de vídeo comum no feed.
    params.media_type = "VIDEO";
    params.video_url = mediaUrl;
  } else {
    params.image_url = mediaUrl;
  }

  if (caption) params.caption = caption;

  return criarContainerComColaboradores(igUserId, params, colaboradores, aoRecusarColaboradores);
}

export async function publicarPostFeed(params: CriarContainerFeedParams): Promise<string> {
  const containerId = await criarContainerDeFeed(params);

  // Reels costuma ser um vídeo maior/mais longo que Story ou vídeo de feed
  // comum — o processamento do Meta demora mais, então dá um tempo maior
  // antes de desistir (o padrão de 60s às vezes não é suficiente).
  const timeoutMs = params.mediaType === "REELS" ? 180_000 : 60_000;
  await esperarContainerFicarPronto(containerId, params.pageAccessToken, timeoutMs);

  return publicarContainer(params.igUserId, containerId, params.pageAccessToken);
}

// ---------- Publicação de Carrossel (2 a 10 itens, foto e/ou vídeo) ----------
// Padrão de 3 etapas exigido pelo Instagram: um container por item (marcado
// como is_carousel_item, cada um precisa terminar de processar sozinho),
// depois um container "pai" (media_type=CAROUSEL) referenciando os ids dos
// itens, só então publicar o pai.

interface CriarItemCarrosselParams {
  igUserId: string;
  pageAccessToken: string;
  mediaUrl: string;
  mediaType: "IMAGE" | "VIDEO";
}

async function criarContainerDeItemCarrossel({
  igUserId,
  pageAccessToken,
  mediaUrl,
  mediaType,
}: CriarItemCarrosselParams): Promise<string> {
  const params: Record<string, string> = {
    access_token: pageAccessToken,
    is_carousel_item: "true",
  };

  if (mediaType === "VIDEO") {
    params.media_type = "VIDEO";
    params.video_url = mediaUrl;
  } else {
    params.image_url = mediaUrl;
  }

  const json = await graphFetch(`/${igUserId}/media`, params, "POST");
  return json.id as string;
}

interface PublicarCarrosselParams {
  igUserId: string;
  pageAccessToken: string;
  itens: { mediaUrl: string; mediaType: "IMAGE" | "VIDEO" }[];
  caption?: string;
  colaboradores?: string[];
  aoRecusarColaboradores?: (motivo: string) => void;
}

export async function publicarPostCarrossel({
  igUserId,
  pageAccessToken,
  itens,
  caption,
  colaboradores,
  aoRecusarColaboradores,
}: PublicarCarrosselParams): Promise<string> {
  // Cria um container por item e espera CADA UM ficar pronto antes de seguir
  // pro próximo — o Instagram exige que todo item já esteja processado antes
  // de aceitar o container "pai" do carrossel que os referencia.
  const childrenIds: string[] = [];
  for (const item of itens) {
    const itemId = await criarContainerDeItemCarrossel({
      igUserId,
      pageAccessToken,
      mediaUrl: item.mediaUrl,
      mediaType: item.mediaType,
    });
    const timeoutMs = item.mediaType === "VIDEO" ? 120_000 : 60_000;
    await esperarContainerFicarPronto(itemId, pageAccessToken, timeoutMs);
    childrenIds.push(itemId);
  }

  const params: Record<string, string> = {
    media_type: "CAROUSEL",
    children: childrenIds.join(","),
    access_token: pageAccessToken,
  };
  if (caption) params.caption = caption;
  // No carrossel o convite vai no container "pai", não nos itens.
  const containerId = await criarContainerComColaboradores(igUserId, params, colaboradores, aoRecusarColaboradores);

  await esperarContainerFicarPronto(containerId, pageAccessToken);
  return publicarContainer(igUserId, containerId, pageAccessToken);
}

// ---------- Cross-post pro Feed da Página do Facebook ----------
// Best-effort, sempre chamado DEPOIS de já ter publicado no Instagram com
// sucesso — usa o mesmo page_id/page_access_token que a conta já guarda
// desde a conexão inicial, sem precisar de nenhuma permissão nova. Stories
// não tem suporte aqui (a API de Stories de Página não é confiável pra
// publicação de terceiros); carrossel só funciona se todos os itens forem
// foto (álbum de várias fotos) — com vídeo no meio, lança MetaApiError e
// quem chamou trata isso como falha do cross-post, sem afetar o post do
// Instagram que já saiu.

async function publicarFotoNaPagina(pageId: string, pageAccessToken: string, mediaUrl: string, caption?: string) {
  const params: Record<string, string> = { url: mediaUrl, access_token: pageAccessToken };
  if (caption) params.caption = caption;
  const json = await graphFetch(`/${pageId}/photos`, params, "POST");
  return (json.post_id as string | undefined) ?? (json.id as string);
}

async function publicarVideoNaPagina(pageId: string, pageAccessToken: string, mediaUrl: string, caption?: string) {
  const params: Record<string, string> = { file_url: mediaUrl, access_token: pageAccessToken };
  if (caption) params.description = caption;
  const json = await graphFetch(`/${pageId}/videos`, params, "POST");
  return json.id as string;
}

async function publicarAlbumNaPagina(
  pageId: string,
  pageAccessToken: string,
  itens: { mediaUrl: string; mediaType: "IMAGE" | "VIDEO" }[],
  caption?: string
) {
  if (itens.some((i) => i.mediaType === "VIDEO")) {
    throw new MetaApiError("Cross-post de carrossel com vídeo misturado com foto não é suportado.");
  }

  const fbids: string[] = [];
  for (const item of itens) {
    const json = await graphFetch(
      `/${pageId}/photos`,
      { url: item.mediaUrl, published: "false", access_token: pageAccessToken },
      "POST"
    );
    fbids.push(json.id as string);
  }

  const params: Record<string, string> = {
    attached_media: JSON.stringify(fbids.map((id) => ({ media_fbid: id }))),
    access_token: pageAccessToken,
  };
  if (caption) params.message = caption;

  const json = await graphFetch(`/${pageId}/feed`, params, "POST");
  return json.id as string;
}

interface CrossPostNaPaginaParams {
  pageId: string;
  pageAccessToken: string;
  mediaType: "IMAGE" | "VIDEO" | "REELS" | "CAROUSEL";
  itens: { mediaUrl: string; mediaType: "IMAGE" | "VIDEO" }[];
  caption?: string;
}

export async function publicarCrossPostNaPagina({
  pageId,
  pageAccessToken,
  mediaType,
  itens,
  caption,
}: CrossPostNaPaginaParams): Promise<string> {
  if (mediaType === "CAROUSEL") {
    return publicarAlbumNaPagina(pageId, pageAccessToken, itens, caption);
  }
  if (mediaType === "VIDEO" || mediaType === "REELS") {
    return publicarVideoNaPagina(pageId, pageAccessToken, itens[0].mediaUrl, caption);
  }
  return publicarFotoNaPagina(pageId, pageAccessToken, itens[0].mediaUrl, caption);
}

// ---------- Cross-post dos Stories pra Página do Facebook ----------
// API de Stories de Página da Meta (photo_stories / video_stories), usada só
// depois do Story do Instagram já ter saído. Foto: sobe a imagem sem publicar
// e transforma em Story. Vídeo: 3 fases (start, upload por URL, finish).

interface StoryNaPaginaParams {
  pageId: string;
  pageAccessToken: string;
  mediaUrl: string;
  mediaType: "IMAGE" | "VIDEO";
}

export async function publicarStoryNaPagina({ pageId, pageAccessToken, mediaUrl, mediaType }: StoryNaPaginaParams): Promise<string> {
  if (mediaType === "IMAGE") {
    const foto = await graphFetch(
      `/${pageId}/photos`,
      { url: mediaUrl, published: "false", access_token: pageAccessToken },
      "POST"
    );
    const story = await graphFetch(`/${pageId}/photo_stories`, { photo_id: foto.id as string, access_token: pageAccessToken }, "POST");
    return (story.post_id as string | undefined) ?? (foto.id as string);
  }

  const inicio = await graphFetch(`/${pageId}/video_stories`, { upload_phase: "start", access_token: pageAccessToken }, "POST");
  const videoId = inicio.video_id as string;

  const envio = await fetch(inicio.upload_url as string, {
    method: "POST",
    headers: { Authorization: `OAuth ${abrirChave(pageAccessToken)}`, file_url: mediaUrl },
    cache: "no-store",
  });
  const envioJson = await envio.json().catch(() => null);
  if (!envio.ok || envioJson?.success === false) {
    throw new MetaApiError(envioJson?.debug_info?.message || envioJson?.error?.message || `Falha no envio do vídeo pro Facebook (HTTP ${envio.status})`, envioJson);
  }

  const fim = await graphFetch(
    `/${pageId}/video_stories`,
    { video_id: videoId, upload_phase: "finish", access_token: pageAccessToken },
    "POST"
  );
  return (fim.post_id as string | undefined) ?? videoId;
}

export { MetaApiError };

import { createAdminClient } from "@/lib/supabase/admin";
import type { Escopo } from "./chaves";
import { ErroDeUso, ehId } from "./consultas";
import { resolverContas } from "./contas";
import { FERRAMENTAS_ESCRITA } from "./escrita";
import { FERRAMENTAS } from "./ferramentas";
import { copiarArteParaStory, enviarMidiaPorUrl } from "./midia";

// Executa UMA ferramenta pelo nome. Usado pelo servidor MCP, pelo lote e pela
// rota REST /api/agente/ferramentas/{nome}: a regra é a mesma nos três.

export type Contexto = { escopo: Escopo; origem: string; auth: string; chaveId: string; chaveNome: string };
export type Resultado = { ok: boolean; dados: unknown };
type Args = Record<string, unknown>;
type Admin = ReturnType<typeof createAdminClient>;

const SO_LEITURA = "Esta chave é só de leitura. Crie uma chave de controle total em Mais > Acesso para agentes.";

export const UPLOAD_URL = {
  name: "enviar_midia_por_url",
  description: "Baixa uma foto/vídeo de um link https público e guarda, devolvendo {url, path, mediaType}. Só é preciso para reaproveitar o mesmo arquivo depois: as ferramentas de post/Story já aceitam midia: {link}.",
  inputSchema: { type: "object" as const, properties: { url: { type: "string" }, bucket: { type: "string", enum: ["feed-media", "story-media"] }, pasta: { type: "string", description: "Ex.: feed/ID_DA_CONTA ou story/ID_DA_CONTA" } }, required: ["url", "bucket", "pasta"], additionalProperties: false },
};

const MAX_LOTE = 30;
const PARAR_LOTE_MS = 200_000; // a função vive 300s; o que faltar é devolvido como não executado

export const LOTE = {
  name: "executar_em_lote",
  description: `Executa várias ferramentas em UMA chamada, na ordem (até ${MAX_LOTE}). Ideal para agendar vários Stories, fechar vários dias ou fazer várias consultas de uma vez. Cada ação devolve seu próprio resultado; por padrão uma falha não interrompe as seguintes.`,
  inputSchema: {
    type: "object" as const,
    properties: {
      acoes: { type: "array", items: { type: "object", properties: { ferramenta: { type: "string" }, argumentos: { type: "object" } }, required: ["ferramenta"] } },
      parar_no_erro: { type: "boolean", description: "true = para na primeira falha. Padrão false." },
    },
    required: ["acoes"],
    additionalProperties: false,
  },
};

// midia: {link} => baixa e guarda; devolve o que foi guardado para limpar se a ação falhar.
async function guardarLinks(admin: Admin, nome: string, args: Args): Promise<{ args: Args; guardados: { bucket: string; path: string }[] }> {
  const doFeed = nome === "criar_post_feed" || nome === "editar_post_feed";
  const bucket = doFeed ? "feed-media" : "story-media";
  const dono = [args.conta_id, args.categoria_id, args.slot_id, Array.isArray(args.conta_ids) ? args.conta_ids[0] : null].find((v) => ehId(v)) ?? "geral";
  const pasta = `${doFeed ? "feed" : nome.includes("story_engine") ? "ciclo" : nome.includes("weather") ? "weather" : nome.includes("semana") ? "semana" : "unico"}/${dono}`;
  const guardados: { bucket: string; path: string }[] = [];
  const um = async (m: unknown) => {
    const o = (m && typeof m === "object" ? m : {}) as Args;
    if (typeof o.link !== "string" || !o.link.trim()) return m;
    const r = await enviarMidiaPorUrl(admin, { url: o.link.trim(), bucket, pasta });
    guardados.push({ bucket, path: r.path });
    return { url: r.url, path: r.path, tipo: r.mediaType };
  };
  const novo = { ...args };
  try {
    if (args.midia) novo.midia = await um(args.midia);
    if (Array.isArray(args.midias)) {
      if (args.midias.length > 30) throw new ErroDeUso("Envie no máximo 30 arquivos por vez.");
      // 3 por vez: rápido sem estourar a memória. A ordem do carrossel é mantida.
      const saida: unknown[] = [];
      for (let i = 0; i < args.midias.length; i += 3) {
        const partes = await Promise.allSettled(args.midias.slice(i, i + 3).map(um));
        const ruim = partes.find((p) => p.status === "rejected") as PromiseRejectedResult | undefined;
        if (ruim) throw ruim.reason;
        saida.push(...partes.map((p) => (p as PromiseFulfilledResult<unknown>).value));
      }
      novo.midias = saida;
    }
  } catch (e) {
    await limpar(admin, guardados);
    throw e;
  }
  return { args: novo, guardados };
}

async function limpar(admin: Admin, guardados: { bucket: string; path: string }[]) {
  for (const g of guardados) await admin.storage.from(g.bucket).remove([g.path]).catch(() => null);
}

// Editar post do Feed mandando só o que muda: o resto vem do post atual.
async function completarPostFeed(admin: Admin, args: Args): Promise<Args> {
  if (!ehId(args.post_id)) throw new ErroDeUso("Id inválido.");
  const { data, error } = await admin.from("feed_posts").select("status, caption, scheduled_at, colaboradores, feed_post_accounts(account_id)").eq("id", args.post_id).maybeSingle();
  if (error) throw new ErroDeUso("Não consegui ler o post agora. Tente de novo.");
  if (!data) throw new ErroDeUso("Post não encontrado (veja ver_posts_feed).");
  const p = data as { status: string; caption: string | null; scheduled_at: string; colaboradores: string[] | null; feed_post_accounts: { account_id: string }[] };
  if (p.status === "error" && !args.data_hora && args.publicar_agora !== true) {
    throw new ErroDeUso("Esse post deu erro e já passou do horário. Informe data_hora (no futuro) ou publicar_agora=true.");
  }
  return {
    ...args,
    legenda: args.legenda ?? p.caption ?? "",
    data_hora: args.data_hora ?? new Date(p.scheduled_at).toISOString(),
    colaboradores: args.colaboradores ?? p.colaboradores ?? [],
    conta_ids: args.conta_ids ?? p.feed_post_accounts.map((c) => c.account_id),
  };
}

async function escrever(nome: string, entrada: Args, ctx: Contexto): Promise<Resultado> {
  const admin = createAdminClient();
  if (nome === UPLOAD_URL.name) {
    const r = await enviarMidiaPorUrl(admin, { url: String(entrada.url ?? ""), bucket: String(entrada.bucket ?? ""), pasta: String(entrada.pasta ?? "") });
    await admin.from("agent_api_log").insert({ key_id: ctx.chaveId, chave_nome: ctx.chaveNome, metodo: "POST", caminho: "/api/agente/upload-url" });
    return { ok: true, dados: r };
  }

  let args = nome === "editar_post_feed" ? await completarPostFeed(admin, entrada) : entrada;
  if (nome === "agendar_story_data_especial" && !args.midia && !args.arte_id) throw new ErroDeUso("Informe midia ou arte_id.");

  const guardado = await guardarLinks(admin, nome, args);
  args = guardado.args;
  const guardados = guardado.guardados;
  // Agendar Story reaproveitando uma arte do Story Engine: copia o arquivo no Storage.
  if (nome === "agendar_story_data_especial" && args.arte_id && !args.midia) {
    const c = await copiarArteParaStory(admin, String(args.arte_id), String(args.conta_id ?? ""));
    guardados.push({ bucket: "story-media", path: c.path });
    args = { ...args, midia: { url: c.url, path: c.path, tipo: c.mediaType } };
  }

  let c: { metodo: string; caminho: string; corpo?: unknown };
  try {
    c = FERRAMENTAS_ESCRITA.find((x) => x.name === nome)!.montar(args);
  } catch (e) {
    await limpar(admin, guardados);
    throw e;
  }
  // Se a chamada cair no meio não dá pra saber se gravou: nesse caso não apaga nada.
  const r = await fetch(`${ctx.origem}${c.caminho}`, {
    method: c.metodo,
    headers: { Authorization: ctx.auth, "Content-Type": "application/json" },
    body: c.corpo === undefined ? undefined : JSON.stringify(c.corpo),
    cache: "no-store",
  });
  const texto = await r.text();
  let dados: unknown = texto || "Feito.";
  try { dados = JSON.parse(texto); } catch { /* resposta que não é JSON segue como texto */ }
  // Recusado pela validação (4xx): nada foi gravado, então o arquivo não serve a ninguém.
  if (r.status >= 400 && r.status < 500) await limpar(admin, guardados);
  if (!r.ok) return { ok: false, dados: `Erro ${r.status}: ${(dados as { erro?: string })?.erro ?? texto}` };
  return { ok: true, dados: enxugar(dados) };
}

// Miniaturas embutidas (base64) só pesam na conversa do agente.
function enxugar(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(enxugar);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([k]) => k !== "thumbnail_data_url" && k !== "thumbnailDataUrl").map(([k, x]) => [k, enxugar(x)]));
  return v;
}

async function lote(args: Args, ctx: Contexto): Promise<Resultado> {
  const acoes = Array.isArray(args.acoes) ? (args.acoes as { ferramenta?: unknown; argumentos?: unknown }[]) : [];
  if (acoes.length === 0) throw new ErroDeUso("Informe acoes: [{ferramenta, argumentos}].");
  if (acoes.length > MAX_LOTE) throw new ErroDeUso(`No máximo ${MAX_LOTE} ações por lote.`);
  const inicio = Date.now();
  const resultados: { ferramenta: string; ok: boolean; resultado: unknown }[] = [];
  let parou = false;
  const ehLeitura = (a: { ferramenta?: unknown } | undefined) => FERRAMENTAS.some((f) => f.name === a?.ferramenta);
  const rodar = async (a: { ferramenta?: unknown; argumentos?: unknown }) => {
    const ferramenta = String(a?.ferramenta ?? "");
    if (parou || Date.now() - inicio > PARAR_LOTE_MS) {
      return { ferramenta, ok: false, resultado: parou ? "Não executada: parou no erro anterior." : "Não executada: o lote ficou longo demais. Envie de novo só esta parte." };
    }
    const r = ferramenta === LOTE.name ? { ok: false, dados: "Um lote não pode conter outro lote." } : await executarFerramenta(ferramenta, a?.argumentos, ctx);
    return { ferramenta, ok: r?.ok ?? false, resultado: r ? r.dados : "Ferramenta desconhecida." };
  };
  for (let i = 0; i < acoes.length; ) {
    // Consultas seguidas rodam juntas (até 4); ações, sempre uma por vez e na ordem.
    let fim = i + 1;
    while (ehLeitura(acoes[i]) && fim < acoes.length && fim - i < 4 && ehLeitura(acoes[fim])) fim++;
    const parte = await Promise.all(acoes.slice(i, fim).map(rodar));
    resultados.push(...parte);
    if (args.parar_no_erro === true && parte.some((p) => !p.ok)) parou = true;
    i = fim;
  }
  const feitas = resultados.filter((r) => r.ok).length;
  return { ok: feitas > 0, dados: { total: acoes.length, deram_certo: feitas, falharam: acoes.length - feitas, resultados } };
}

// null = ferramenta não existe. Nunca lança erro.
export async function executarFerramenta(nome: string, bruto: unknown, ctx: Contexto): Promise<Resultado | null> {
  const entrada = (bruto && typeof bruto === "object" && !Array.isArray(bruto) ? bruto : {}) as Args;
  const leitura = FERRAMENTAS.find((x) => x.name === nome);
  const escrita = nome === UPLOAD_URL.name || FERRAMENTAS_ESCRITA.some((x) => x.name === nome);
  if (!leitura && !escrita && nome !== LOTE.name) return null;
  if (escrita && ctx.escopo !== "total") return { ok: false, dados: SO_LEITURA };
  try {
    if (nome === LOTE.name) return await lote(entrada, ctx);
    const args = await resolverContas(createAdminClient(), entrada);
    if (leitura) return { ok: true, dados: await leitura.executar(createAdminClient(), args) };
    return await escrever(nome, args, ctx);
  } catch (e) {
    if (e instanceof ErroDeUso || (e instanceof Error && e.message === "Id inválido.")) return { ok: false, dados: (e as Error).message };
    console.error(`[agente] ${nome} falhou:`, e instanceof Error ? e.message : e);
    return { ok: false, dados: leitura ? "Erro ao ler os dados. Tente de novo." : "Não consegui concluir a ação. Confira se ela foi feita antes de repetir." };
  }
}

export function listarFerramentas(escopo: Escopo) {
  return [
    ...FERRAMENTAS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: true } })),
    { ...LOTE, annotations: { readOnlyHint: escopo !== "total" } },
    ...(escopo === "total"
      ? [
          { ...UPLOAD_URL, annotations: { readOnlyHint: false, destructiveHint: false } },
          ...FERRAMENTAS_ESCRITA.map((f) => ({ name: f.name, description: f.description, inputSchema: f.inputSchema, annotations: { readOnlyHint: !!f.leitura, destructiveHint: /^(apagar|limpar)_/.test(f.name) } })),
        ]
      : []),
  ];
}

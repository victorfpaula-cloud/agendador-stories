import { createAdminClient } from "@/lib/supabase/admin";
import { gerarThumbnailServidor } from "@/lib/thumbnailServidor";
import type { TipoMiniatura } from "@/lib/miniatura";

// Miniatura de uma arte como imagem de verdade (antes ia em texto, dentro de cada
// lista, e baixava tudo de novo a cada abertura). O endereço muda quando a arte
// muda (ver urlMiniatura), então o aparelho guarda por 1 ano. Fica atrás do login
// (middleware) e só responde com a miniatura, nunca com o arquivo original.
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const FONTES: Record<TipoMiniatura, { tabela: string; bucket: string }> = {
  semana: { tabela: "schedule_slots", bucket: "story-media" },
  arte: { tabela: "story_ciclo_item", bucket: "story-media" },
  engine: { tabela: "story_ciclo_posts", bucket: "story-media" },
  unico: { tabela: "story_unico_posts", bucket: "story-media" },
  clima: { tabela: "story_weather_itens", bucket: "story-media" },
  feed: { tabela: "feed_post_media", bucket: "feed-media" },
};

const GUARDAR = "private, max-age=31536000, immutable";
const ESPERA_DOWNLOAD_MS = 8_000;

type Linha = { thumbnail_data_url: string | null; media_path: string | null; media_type: string };

export async function GET(_req: Request, props: { params: Promise<{ tipo: string; id: string }> }) {
  const params = await props.params;
  const fonte = Object.hasOwn(FONTES, params.tipo) ? FONTES[params.tipo as TipoMiniatura] : null;
  if (!fonte || !/^[0-9a-f-]{36}$/i.test(params.id)) return semImagem("private, max-age=3600");

  const admin = createAdminClient();
  const { data, error } = await admin
    .from(fonte.tabela)
    .select("thumbnail_data_url, media_path, media_type")
    .eq("id", params.id)
    .maybeSingle();
  // Falha de leitura é passageira: não deixa o aparelho guardar o desenho vazio.
  if (error) return semImagem("no-store");
  if (!data) return semImagem("private, max-age=300");

  const linha = data as Linha;
  const imagem = decodificar(linha.thumbnail_data_url ?? (await gerarQueFaltava(admin, fonte, linha)));
  if (!imagem) return semImagem("private, max-age=300");
  return responder(imagem.bytes, imagem.tipo, GUARDAR);
}

// Arte sem miniatura (ex.: agendada por um agente de IA): cria na primeira vez que
// alguém olha e guarda. Só foto; vídeo não dá para abrir no servidor.
async function gerarQueFaltava(admin: ReturnType<typeof createAdminClient>, fonte: { tabela: string; bucket: string }, linha: Linha): Promise<string | null> {
  if (linha.media_type !== "IMAGE" || !linha.media_path) return null;
  try {
    const baixado = await Promise.race([
      admin.storage.from(fonte.bucket).download(linha.media_path),
      new Promise<null>((r) => setTimeout(() => r(null), ESPERA_DOWNLOAD_MS)),
    ]);
    if (!baixado?.data) return null;
    const miniatura = await gerarThumbnailServidor(Buffer.from(await baixado.data.arrayBuffer()));
    if (!miniatura) return null;
    // Pelo caminho do arquivo: os dias do mesmo agendamento dividem a mesma arte.
    await admin.from(fonte.tabela).update({ thumbnail_data_url: miniatura }).eq("media_path", linha.media_path).is("thumbnail_data_url", null);
    return miniatura;
  } catch {
    return null;
  }
}

// Só formatos de foto conhecidos: o texto guardado no banco vem do navegador de
// quem enviou, então nunca é devolvido como HTML/SVG.
function decodificar(dataUrl: string | null): { bytes: Buffer; tipo: string } | null {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? "");
  if (!m) return null;
  const bytes = Buffer.from(m[2], "base64");
  return bytes.length > 0 ? { bytes, tipo: m[1] } : null;
}

const DESENHO_VAZIO = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96"><rect width="96" height="96" fill="#eef1f8"/><g fill="none" stroke="#94a3b8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><rect x="30" y="32" width="36" height="32" rx="5"/><circle cx="41" cy="43" r="3"/><path d="M66 55l-9-9a3 3 0 0 0-4.2 0L34 64"/></g></svg>`
);

// Sempre 200: a tela mostra um quadradinho neutro em vez de imagem quebrada.
function semImagem(cache: string) {
  return responder(DESENHO_VAZIO, "image/svg+xml", cache);
}

function responder(bytes: Buffer, tipo: string, cache: string) {
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": tipo, "Content-Length": String(bytes.length), "Cache-Control": cache, "Content-Security-Policy": "default-src 'none'" },
  });
}

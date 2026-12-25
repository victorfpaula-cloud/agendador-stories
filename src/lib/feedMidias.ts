import type { createAdminClient } from "@/lib/supabase/admin";
import type { FeedMediaType, MediaType } from "@/types/database";
import { ajustarArquivoFeed } from "@/lib/feedProporcao";

type Admin = ReturnType<typeof createAdminClient>;

// Mídia que chega da tela ou de um agente. Na edição, `id` = a que já está no post.
export type MidiaEnviada = { id?: string; url?: string; path?: string; mediaType?: MediaType; thumbnailDataUrl?: string | null };

export const MAX_MIDIAS = 10;

// Tipo decidido só pela quantidade/tipo de arquivo: 1 vídeo vira Reels, 1 foto vira
// post normal, 2 ou mais (qualquer mistura) vira carrossel.
export function tipoDoPost(midias: { mediaType?: MediaType }[]): FeedMediaType {
  return midias.length > 1 ? "CAROUSEL" : midias[0].mediaType === "VIDEO" ? "REELS" : "IMAGE";
}

export function erroDasMidias(midias: MidiaEnviada[]): string | null {
  if (midias.length === 0) return "Envie ao menos uma foto ou vídeo antes de agendar.";
  if (midias.length > MAX_MIDIAS) return `Carrossel aceita no máximo ${MAX_MIDIAS} arquivos.`;
  if (midias.some((m) => !m.id && (!m.url || !m.path || (m.mediaType !== "IMAGE" && m.mediaType !== "VIDEO")))) {
    return "Um ou mais arquivos enviados ficaram incompletos — tente enviar de novo.";
  }
  return null;
}

// Foto fora de 4:5 vira 4:5 centralizada, sem bordas (ver feedProporcao.ts). Troca
// url/path na própria lista e não apaga nada: quem chama limpa `antigos` depois de
// gravar o post, ou `novos` se não conseguiu gravar.
export async function ajustarMidias(admin: Admin, midias: MidiaEnviada[], carrossel: boolean): Promise<{ antigos: string[]; novos: string[] }> {
  const antigos: string[] = [];
  const novos: string[] = [];
  const feitos = new Map<string, { url: string; path: string } | null>(); // a mesma foto duas vezes no carrossel
  for (const m of midias) {
    if (m.mediaType !== "IMAGE" || !m.path) continue;
    const original = m.path;
    if (!feitos.has(original)) feitos.set(original, await ajustarArquivoFeed(admin, original, carrossel));
    const ajustado = feitos.get(original);
    if (!ajustado) continue;
    m.url = ajustado.url;
    m.path = ajustado.path;
    antigos.push(original);
    novos.push(ajustado.path);
  }
  return { antigos, novos };
}

// Apaga do armazenamento só o que nenhuma publicação do Feed usa mais. Nunca lança
// erro: o pior caso é um arquivo esquecido.
export async function apagarArquivosSemUso(admin: Admin, paths: (string | null | undefined)[]): Promise<void> {
  const unicos = Array.from(new Set(paths.filter((p): p is string => !!p)));
  const POR_VEZ = 50; // a lista vai na URL da consulta
  try {
    for (let i = 0; i < unicos.length; i += POR_VEZ) {
      const parte = unicos.slice(i, i + POR_VEZ);
      const { data, error } = await admin.from("feed_post_media").select("media_path").in("media_path", parte);
      if (error) return; // sem conseguir conferir, não apaga nada
      const emUso = new Set(((data ?? []) as { media_path: string | null }[]).map((m) => m.media_path));
      const livres = parte.filter((p) => !emUso.has(p));
      if (livres.length > 0) await admin.storage.from("feed-media").remove(livres);
    }
  } catch {
    // Ver comentário acima.
  }
}

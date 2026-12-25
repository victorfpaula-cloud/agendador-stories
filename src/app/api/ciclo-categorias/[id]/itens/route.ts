import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ajustarParaStory } from "@/lib/storyProporcao";
import type { MediaType } from "@/types/database";

export const maxDuration = 60;

// Sem a miniatura em texto: cada uma tem endereço próprio (/api/miniatura/arte/{id})
// e fica guardada no aparelho. Com 57 artes, a resposta caiu de 672 KB para 1 KB (compactada).
const COLUNAS = "id, category_id, media_url, media_path, media_type, usado_em, vezes_usado, created_at";

// Galeria de uma categoria — usada quando a tela expande uma categoria pra
// gerenciar as imagens dela (a lista de categorias em si não carrega isso
// de cara, só a contagem — ver GET /api/accounts/[id]/ciclo-categorias).
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("story_ciclo_item")
    .select(COLUNAS)
    .eq("category_id", params.id)
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ erro: error.message }, { status: 500 });
  }

  // Marca as imagens cujo arquivo já não existe no Storage (apagado por um
  // erro antigo do motor, corrigido em 05/10/2026) — elas não entram mais no
  // ciclo e o Victor precisa reenviar.
  let existentes: Set<string> | null = null;
  try {
    const { data: arquivos } = await admin.storage.from("story-media").list(`ciclo/${params.id}`, { limit: 1000 });
    if (arquivos) existentes = new Set(arquivos.map((a) => `ciclo/${params.id}/${a.name}`));
  } catch {
    existentes = null;
  }
  const itens = (data ?? []).map((i) => ({
    ...i,
    arquivo_faltando: existentes ? !existentes.has(i.media_path as string) : false,
  }));

  return NextResponse.json({ itens });
}

// Adiciona um ou mais arquivos já enviados ao Storage (ver
// /api/uploads/signed-url) no balde da categoria — mesmo fluxo de upload
// direto do navegador já usado pelo resto do app.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = createAdminClient();
  const categoryId = params.id;

  const { data: categoria } = await admin.from("story_ciclo_categoria").select("id").eq("id", categoryId).maybeSingle();
  if (!categoria) {
    return NextResponse.json({ erro: "Categoria não encontrada." }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  const itens: { url?: string; path?: string; mediaType?: MediaType; thumbnailDataUrl?: string | null }[] = Array.isArray(
    body?.itens
  )
    ? body.itens
    : [];

  if (itens.length === 0) {
    return NextResponse.json({ erro: "Nenhum arquivo enviado." }, { status: 400 });
  }
  if (itens.some((i) => !i.url || !i.path || !i.mediaType)) {
    return NextResponse.json({ erro: "Um ou mais arquivos ficaram incompletos — tente enviar de novo." }, { status: 400 });
  }

  // Foto fora de 9:16 é cortada no centro pra ocupar o Story inteiro.
  for (let i = 0; i < itens.length; i += 3) {
    await Promise.all(
      itens.slice(i, i + 3).map(async (it) => {
        if (it.mediaType !== "IMAGE" || !it.path) return;
        const ajustado = await ajustarParaStory(admin, it.path);
        if (ajustado) {
          it.url = ajustado.url;
          it.path = ajustado.path;
          it.thumbnailDataUrl = ajustado.thumbnailDataUrl;
        }
      })
    );
  }

  const linhas = itens.map((i) => ({
    category_id: categoryId,
    media_url: i.url,
    media_path: i.path,
    media_type: i.mediaType,
    thumbnail_data_url: i.thumbnailDataUrl ?? null,
  }));

  const { data, error } = await admin.from("story_ciclo_item").insert(linhas).select(COLUNAS);

  if (error) {
    return NextResponse.json({ erro: error.message }, { status: 500 });
  }
  // A cópia de segurança dos arquivos novos é feita pela rodada de 30 em 30 min
  // (ver backupCiclo.ts), pra não deixar o envio lento.

  return NextResponse.json({ itens: data ?? [] });
}

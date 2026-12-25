import { createAdminClient } from "@/lib/supabase/admin";
import type { StoryCicloCategoria } from "@/types/database";
import ComoFunciona from "@/components/ui/ComoFunciona";
import CicloClient, { type CategoriaComHorarios, type Contagem, type Previa } from "./CicloClient";

// Story Engine: banco de imagens/vídeos por categoria, que gira sem repetir.
// Módulo isolado do AutoFeed — tabelas, rotas e crons próprios, sem nenhum
// ponto de contato por baixo dos panos (ver src/lib para os dois robôs:
// /api/cron/gerar-stories-ciclo e /api/cron/publicar-stories-ciclo).
export const dynamic = "force-dynamic";

export default async function StoryEnginePage(props: { params: Promise<{ id: string }>; searchParams: Promise<{ nova?: string; t?: string; abrir?: string }> }) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const admin = createAdminClient();

  const { data: categorias, error } = await admin
    .from("story_ciclo_categoria")
    .select("*, story_ciclo_horario(*)")
    .eq("account_id", params.id)
    .order("created_at", { ascending: true });

  const categoriaIds = ((categorias ?? []) as StoryCicloCategoria[]).map((c) => c.id);
  const contagens: Record<string, Contagem> = {};
  const previas: Record<string, Previa[]> = {};
  for (const id of categoriaIds) {
    contagens[id] = { total: 0, usadas: 0 };
    previas[id] = [];
  }

  if (categoriaIds.length > 0) {
    // Na ordem da fila (nunca usada primeiro), de 1000 em 1000: é o teto do Supabase
    // por leitura, e sem isso a contagem ficaria errada em contas grandes.
    const LOTE = 1000;
    for (let de = 0; ; de += LOTE) {
      const { data: itens } = await admin
        .from("story_ciclo_item")
        .select("id, category_id, usado_em, media_url")
        .in("category_id", categoriaIds)
        .order("usado_em", { ascending: true, nullsFirst: true })
        .order("id", { ascending: true })
        .range(de, de + LOTE - 1);

      for (const item of (itens ?? []) as { id: string; category_id: string; usado_em: string | null; media_url: string }[]) {
        if (!contagens[item.category_id]) continue;
        contagens[item.category_id].total += 1;
        if (item.usado_em) contagens[item.category_id].usadas += 1;
        if (previas[item.category_id].length < 3) previas[item.category_id].push({ id: item.id, media_url: item.media_url });
      }
      if ((itens ?? []).length < LOTE) break;
    }
  }

  return (
    <div className="space-y-4">
      <ComoFunciona>
        Você cria categorias e coloca as fotos e vídeos. O sistema publica uma por horário, sempre a que está há mais tempo sem uso, e recomeça
        sozinho quando acabam. Toque em uma categoria para ver as artes, os dias e os horários.
      </ComoFunciona>

      {error && (
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          Não consegui carregar as categorias ({error.message}).
        </div>
      )}

      <CicloClient
        key={searchParams.nova === "1" ? searchParams.t ?? "nova" : `lista-${searchParams.abrir ?? ""}`}
        accountId={params.id}
        initialCategorias={(categorias ?? []) as CategoriaComHorarios[]}
        initialContagens={contagens}
        previas={previas}
        abrirInicial={categoriaIds.includes(searchParams.abrir ?? "") ? searchParams.abrir : undefined}
        abrirNovaInicial={searchParams.nova === "1"}
      />
    </div>
  );
}

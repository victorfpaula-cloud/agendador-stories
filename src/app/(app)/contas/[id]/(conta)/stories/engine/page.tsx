import { createAdminClient } from "@/lib/supabase/admin";
import type { StoryCicloCategoria } from "@/types/database";
import CicloClient, { type CategoriaComHorarios, type Contagem } from "./CicloClient";

// Story Engine: banco de imagens/vídeos por categoria, que gira sem repetir.
// Módulo isolado do AutoFeed — tabelas, rotas e crons próprios, sem nenhum
// ponto de contato por baixo dos panos (ver src/lib para os dois robôs:
// /api/cron/gerar-stories-ciclo e /api/cron/publicar-stories-ciclo).
export const dynamic = "force-dynamic";

export default async function StoryEnginePage({ params, searchParams }: { params: { id: string }; searchParams: { nova?: string; t?: string } }) {
  const admin = createAdminClient();

  const { data: categorias, error } = await admin
    .from("story_ciclo_categoria")
    .select("*, story_ciclo_horario(*)")
    .eq("account_id", params.id)
    .order("created_at", { ascending: true });

  const categoriaIds = ((categorias ?? []) as StoryCicloCategoria[]).map((c) => c.id);
  const contagens: Record<string, Contagem> = {};
  for (const id of categoriaIds) contagens[id] = { total: 0, usadas: 0 };

  if (categoriaIds.length > 0) {
    const { data: itens } = await admin
      .from("story_ciclo_item")
      .select("category_id, usado_em")
      .in("category_id", categoriaIds);

    for (const item of (itens ?? []) as { category_id: string; usado_em: string | null }[]) {
      if (!contagens[item.category_id]) continue;
      contagens[item.category_id].total += 1;
      if (item.usado_em) contagens[item.category_id].usadas += 1;
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-brand-50 px-4 py-3 text-sm text-slate-700">
        <strong className="text-brand-700">Como funciona.</strong> Você cria categorias e coloca as fotos e vídeos. O sistema publica uma por horário,
        sempre a que está há mais tempo sem uso, e recomeça sozinho quando acabam.
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          Não consegui carregar as categorias ({error.message}).
        </div>
      )}

      <CicloClient
        key={searchParams.nova === "1" ? searchParams.t ?? "nova" : "lista"}
        accountId={params.id}
        initialCategorias={(categorias ?? []) as CategoriaComHorarios[]}
        initialContagens={contagens}
        abrirNovaInicial={searchParams.nova === "1"}
      />
    </div>
  );
}

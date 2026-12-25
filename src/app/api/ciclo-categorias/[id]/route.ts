import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { lerPeriodo, valeNoDia, type Periodo } from "@/lib/periodo";
import { removerDoBackup } from "@/lib/backupCiclo";

function normalizarDiasSemana(valor: unknown): number[] | null {
  if (!Array.isArray(valor)) return null;
  const dias = valor.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v >= 1 && v <= 7);
  return Array.from(new Set(dias)).sort();
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = createAdminClient();

  const body = await req.json().catch(() => null);
  const patch: Record<string, unknown> = {};

  if (typeof body?.nome === "string") {
    const nome = body.nome.trim();
    if (!nome) return NextResponse.json({ erro: "O nome não pode ficar em branco." }, { status: 400 });
    patch.nome = nome;
  }

  if (body?.diasSemana !== undefined) {
    const dias = normalizarDiasSemana(body.diasSemana);
    if (!dias || dias.length === 0) {
      return NextResponse.json({ erro: "Marca pelo menos um dia da semana." }, { status: 400 });
    }
    patch.dias_semana = dias;
  }

  if (typeof body?.ativa === "boolean") {
    patch.ativa = body.ativa;
  }

  const periodo = lerPeriodo(body);
  if (periodo.erro) return NextResponse.json({ erro: periodo.erro }, { status: 400 });
  Object.assign(patch, periodo.patch);

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ erro: "Nada pra atualizar." }, { status: 400 });
  }

  const { data, error } = await admin
    .from("story_ciclo_categoria")
    .update(patch)
    .eq("id", params.id)
    .select("*, story_ciclo_horario(*)")
    .single();

  if (error?.code === "23514") {
    return NextResponse.json({ erro: "A data de início precisa ser antes da data de fim." }, { status: 400 });
  }
  if (error) {
    return NextResponse.json({ erro: error.message }, { status: 500 });
  }
  if (Object.keys(periodo.patch).length > 0) await cancelarForaDoPeriodo(admin, params.id, data as Periodo);
  return NextResponse.json({ categoria: data });
}

// O robô prepara os Stories do dia com antecedência. Se o período mudou e o dia
// ficou de fora, tira da fila o que ainda não começou e devolve a arte pro
// rodízio. Voltando o período, a próxima geração (30 min) prepara de novo.
async function cancelarForaDoPeriodo(admin: ReturnType<typeof createAdminClient>, categoriaId: string, periodo: Periodo) {
  const { data } = await admin.from("story_ciclo_posts").select("id, dia, item_id").eq("category_id", categoriaId).eq("status", "pending");
  for (const p of (data ?? []) as { id: string; dia: string; item_id: string | null }[]) {
    if (valeNoDia(periodo, p.dia)) continue;
    const { data: tirado } = await admin.from("story_ciclo_posts").delete().eq("id", p.id).eq("status", "pending").select("id");
    if (tirado && tirado.length > 0 && p.item_id) await admin.from("story_ciclo_item").update({ usado_em: null }).eq("id", p.item_id);
  }
}

// Apaga a categoria inteira — horários e itens do balde saem junto (cascade
// no banco). Os arquivos no Storage são apagados aqui, um por um, melhor
// esforço (o pior caso, se algo falhar, é um arquivo órfão no bucket).
export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = createAdminClient();

  const { data: itens } = await admin.from("story_ciclo_item").select("media_path").eq("category_id", params.id);

  const { error } = await admin.from("story_ciclo_categoria").delete().eq("id", params.id);
  if (error) {
    return NextResponse.json({ erro: error.message }, { status: 500 });
  }

  const paths = ((itens ?? []) as { media_path: string }[]).map((i) => i.media_path).filter(Boolean);
  if (paths.length > 0) {
    try {
      await admin.storage.from("story-media").remove(paths);
    } catch {
      // Ignorado de propósito — ver comentário acima.
    }
    await removerDoBackup(admin, paths);
  }

  return NextResponse.json({ ok: true });
}

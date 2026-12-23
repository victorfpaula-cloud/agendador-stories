import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MENSAGEM_DIA_FECHADO } from "@/lib/diasFechados";

// Edita os dias que ainda não saíram de um Agendamento Único: horário (HH:MM) e/ou
// "sai mesmo com o dia fechado". O que já foi publicado não muda.
export async function PATCH(req: NextRequest, { params }: { params: { grupoId: string } }) {
  if (!/^[0-9a-f-]{36}$/i.test(params.grupoId)) return NextResponse.json({ erro: "Agendamento inválido." }, { status: 400 });
  const body = await req.json().catch(() => null);
  const hora = body?.hora === undefined ? null : String(body.hora);
  const ignorar = typeof body?.ignorarDiaFechado === "boolean" ? body.ignorarDiaFechado : null;
  if (hora === null && ignorar === null) return NextResponse.json({ erro: "Informe hora e/ou ignorarDiaFechado." }, { status: 400 });
  if (hora !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return NextResponse.json({ erro: "Horário inválido (use HH:MM)." }, { status: 400 });

  const admin = createAdminClient();
  const { data: pendentes } = await admin
    .from("story_unico_posts")
    .select("id, account_id, dia")
    .eq("grupo_id", params.grupoId)
    .eq("status", "pending");
  const lista = (pendentes ?? []) as { id: string; account_id: string; dia: string }[];
  if (lista.length === 0) return NextResponse.json({ erro: "Nada para editar: esse agendamento não existe ou já foi publicado." }, { status: 404 });

  const novos = lista.map((l) => ({ ...l, quando: hora ? new Date(`${l.dia}T${hora}:00-03:00`).toISOString() : null }));
  if (hora && novos.some((n) => new Date(n.quando!).getTime() <= Date.now())) {
    return NextResponse.json({ erro: "O novo horário precisa ser no futuro." }, { status: 400 });
  }
  if (hora && body?.permitirDuplicado !== true) {
    const { data: outros } = await admin
      .from("story_unico_posts")
      .select("grupo_id")
      .eq("account_id", lista[0].account_id)
      .in("scheduled_at", novos.map((n) => n.quando!))
      .neq("grupo_id", params.grupoId)
      .in("status", ["pending", "publishing", "success"]);
    if (outros && outros.length > 0) {
      return NextResponse.json({ erro: `Já existe outro Story de data especial desta conta nesse horário (grupo ${(outros[0] as { grupo_id: string }).grupo_id}).` }, { status: 409 });
    }
  }

  for (const n of novos) {
    const patch: Record<string, unknown> = {};
    if (n.quando) patch.scheduled_at = n.quando;
    if (ignorar !== null) patch.ignora_dia_fechado = ignorar;
    const { error } = await admin.from("story_unico_posts").update(patch).eq("id", n.id).eq("status", "pending");
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
  }
  const { data: linhas } = await admin.from("story_unico_posts").select("id, dia, scheduled_at, status, ignora_dia_fechado").eq("grupo_id", params.grupoId).order("dia");
  return NextResponse.json({ linhas: linhas ?? [] });
}

// Cancela os dias que ainda não saíram de um Agendamento Único (o que já foi publicado fica).
export async function DELETE(_req: NextRequest, { params }: { params: { grupoId: string } }) {
  const admin = createAdminClient();
  const { data: pendentes } = await admin
    .from("story_unico_posts")
    .select("id, media_path")
    .eq("grupo_id", params.grupoId)
    .eq("status", "pending");
  if (pendentes && pendentes.length > 0) {
    await admin.from("story_unico_posts").delete().in("id", pendentes.map((p) => p.id));
  }
  // Dia que falhou ainda precisa da arte (o aviso manda publicar à mão).
  const { data: restantes, error: erroRestantes } = await admin.from("story_unico_posts").select("status, error_message").eq("grupo_id", params.grupoId);
  const emUso =
    !!erroRestantes ||
    ((restantes ?? []) as { status: string; error_message: string | null }[]).some(
      (l) => l.status === "pending" || l.status === "publishing" || (l.status === "error" && l.error_message !== MENSAGEM_DIA_FECHADO)
    );
  const path = pendentes?.[0]?.media_path;
  if (path && !emUso) {
    await admin.storage.from("story-media").remove([path]);
    await admin.from("story_unico_posts").update({ media_url: null, media_path: null }).eq("grupo_id", params.grupoId);
  }
  return NextResponse.json({ ok: true });
}

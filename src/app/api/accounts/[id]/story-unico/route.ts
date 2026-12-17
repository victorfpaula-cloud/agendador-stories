import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";

// Teto de dias de um agendamento por período (de uma data até outra).
const MAX_DIAS_PERIODO = 60;

// O JavaScript "corrige" datas impossíveis (30/02 vira 02/03) em vez de
// recusar — então confere que a data volta igual depois de convertida.
function dataExiste(aaaaMmDd: string): boolean {
  const d = new Date(`${aaaaMmDd}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === aaaaMmDd;
}

// Agendamento Único: uma mídia, uma data/horário inicial e 1–7 dias seguidos
// — ou, por período (pedido do Victor em 11/12/2026), da data inicial até uma
// data final ("ate"), todos os dias no mesmo horário.
// Cria uma linha por dia (mesmo grupo), publicadas por executarPublicarStoriesUnico.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => null);
  const data = String(body?.data ?? "");
  const hora = String(body?.hora ?? "");
  const ate = body?.ate ? String(body.ate) : null;
  let dias = Number(body?.dias);
  const m = body?.media as { url?: string; path?: string; mediaType?: string; thumbnailDataUrl?: string | null } | undefined;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !dataExiste(data) || !/^\d{2}:\d{2}$/.test(hora)) {
    return NextResponse.json({ erro: "Escolha a data e o horário." }, { status: 400 });
  }
  if (ate !== null) {
    // Por período: os dias vêm da diferença entre a data inicial e a final.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ate) || !dataExiste(ate)) {
      return NextResponse.json({ erro: "Escolha a data final do período." }, { status: 400 });
    }
    const dif = (Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${data}T12:00:00Z`)) / 86_400_000;
    if (Number.isNaN(dif) || dif < 0) {
      return NextResponse.json({ erro: "A data final precisa ser igual ou depois da data inicial." }, { status: 400 });
    }
    dias = Math.round(dif) + 1;
    if (dias > MAX_DIAS_PERIODO) {
      return NextResponse.json({ erro: `O período pode ter no máximo ${MAX_DIAS_PERIODO} dias.` }, { status: 400 });
    }
  } else if (!Number.isInteger(dias) || dias < 1 || dias > 7) {
    return NextResponse.json({ erro: "Escolha de 1 a 7 dias." }, { status: 400 });
  }
  if (!m?.url || !m.path || (m.mediaType !== "IMAGE" && m.mediaType !== "VIDEO")) {
    return NextResponse.json({ erro: "Envie a mídia do Story." }, { status: 400 });
  }

  // Horário de São Paulo (UTC-3, sem horário de verão).
  const inicio = new Date(`${data}T${hora}:00-03:00`);
  if (Number.isNaN(inicio.getTime()) || inicio.getTime() <= Date.now()) {
    return NextResponse.json({ erro: "A data/horário do primeiro Story precisa ser no futuro." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: conta } = await admin.from("accounts").select("id").eq("id", params.id).maybeSingle();
  if (!conta) return NextResponse.json({ erro: "Conta não encontrada." }, { status: 404 });

  const grupoId = randomUUID();
  const linhas = Array.from({ length: dias }, (_, i) => {
    const d = new Date(`${data}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    const dia = d.toISOString().slice(0, 10);
    return {
      grupo_id: grupoId,
      account_id: params.id,
      dia,
      scheduled_at: new Date(`${dia}T${hora}:00-03:00`).toISOString(),
      media_url: m.url,
      media_path: m.path,
      media_type: m.mediaType,
      thumbnail_data_url: m.thumbnailDataUrl ?? null,
      ignora_dia_fechado: body?.ignorarDiaFechado === true,
    };
  });

  // Anti-duplicidade: já existe Story de data especial desta conta no mesmo dia e horário?
  // (protege contra repetir a chamada depois de uma falha no meio). Para agendar mesmo
  // assim, envie permitirDuplicado: true.
  if (body?.permitirDuplicado !== true) {
    const { data: existentes } = await admin
      .from("story_unico_posts")
      .select("grupo_id, dia, scheduled_at")
      .eq("account_id", params.id)
      .in("scheduled_at", linhas.map((l) => l.scheduled_at))
      .in("status", ["pending", "publishing", "success"]);
    if (existentes && existentes.length > 0) {
      const e = existentes[0] as { grupo_id: string; dia: string; scheduled_at: string };
      const [a, m, d] = e.dia.split("-");
      return NextResponse.json(
        { erro: `Já existe um Story de data especial desta conta em ${d}/${m}/${a} às ${hora} (grupo ${e.grupo_id}). Edite ou apague esse, ou envie permitirDuplicado para agendar mesmo assim.`, grupoId: e.grupo_id },
        { status: 409 }
      );
    }
  }

  const { data: criadas, error } = await admin.from("story_unico_posts").insert(linhas).select("*");
  if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
  return NextResponse.json({ linhas: criadas });
}

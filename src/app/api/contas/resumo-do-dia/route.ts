import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { agoraEmSaoPaulo } from "@/lib/days";
import { calcularResumoSemanal } from "@/lib/resumoDoDia";
import { carregarDiasFechados } from "@/lib/diasFechados";
import { buscarStoryEngineHoje } from "@/lib/storyCicloResumo";

export const dynamic = "force-dynamic";

// Endpoint leve, só de leitura, usado pelo painel de "/contas" pra atualizar
// sozinho o resumo do dia (quantos posts já saíram, quantos deram erro) sem
// precisar recarregar a página inteira. Mesma lógica de cálculo que a página
// já usa no primeiro carregamento — só duas consultas, independente de
// quantas contas existirem. Fica protegido pelo middleware normal (exige
// sessão logada), como qualquer outra rota de API do app.
export async function GET() {
  const admin = createAdminClient();
  const { diaSemanaIso, dataISO } = agoraEmSaoPaulo();

  // Consultas em paralelo (antes uma depois da outra).
  const [{ data: contas }, { data: slotsHojeData }, { data: logsHojeData }, storyEngineHoje, fechados] =
    await Promise.all([
      admin.from("accounts").select("id"),
      admin.from("schedule_slots").select("id, account_id").eq("day_of_week", diaSemanaIso).eq("is_active", true),
      admin.from("publish_log").select("account_id, slot_id, status").eq("scheduled_for", dataISO),
      buscarStoryEngineHoje(admin, diaSemanaIso, dataISO),
      carregarDiasFechados(admin, [dataISO]),
    ]);

  const resumo = calcularResumoSemanal(
    ((contas ?? []) as { id: string }[]).map((c) => c.id),
    (slotsHojeData ?? []) as { id: string; account_id: string }[],
    (logsHojeData ?? []) as { account_id: string | null; slot_id: string | null; status: string }[],
    fechados,
    dataISO
  );

  return NextResponse.json({ diaHoje: diaSemanaIso, resumo, storyEngineHoje });
}

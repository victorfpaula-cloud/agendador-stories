import type { createAdminClient } from "@/lib/supabase/admin";
import { agoraEmSaoPaulo } from "@/lib/days";
import { carregarDiasFechados } from "@/lib/diasFechados";
import { calcularResumoSemanal } from "@/lib/resumoDoDia";
import { buscarStoryEngineHoje } from "@/lib/storyCicloResumo";

// Progresso de hoje de UMA conta (mesma conta que a lista de contas faz pra
// todas): Stories da semana fixa + Story Engine. Só leitura.
export async function buscarResumoDaConta(admin: ReturnType<typeof createAdminClient>, contaId: string) {
  const { diaSemanaIso, dataISO } = agoraEmSaoPaulo();

  const [{ data: slots }, { data: logs }, engineHoje, fechados] = await Promise.all([
    admin.from("schedule_slots").select("id, account_id").eq("account_id", contaId).eq("day_of_week", diaSemanaIso).eq("is_active", true),
    admin.from("publish_log").select("account_id, slot_id, status").eq("account_id", contaId).eq("scheduled_for", dataISO),
    buscarStoryEngineHoje(admin, diaSemanaIso, dataISO),
    carregarDiasFechados(admin, [dataISO]),
  ]);

  const resumo = calcularResumoSemanal(
    [contaId],
    (slots ?? []) as { id: string; account_id: string }[],
    (logs ?? []) as { account_id: string | null; slot_id: string | null; status: string }[],
    fechados,
    dataISO
  )[contaId] ?? { total: 0, postados: 0, erros: 0, fechado: false };

  return { resumo, engine: engineHoje[contaId], diaSemanaIso, dataISO };
}

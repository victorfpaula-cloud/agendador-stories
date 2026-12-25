import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { agoraEmSaoPaulo } from "@/lib/days";
import { chaveDiaFechado, exigirDiasFechados } from "@/lib/diasFechados";
import { explicarErro } from "@/lib/explicarErro";
import { COLUNAS_DO_UNICO } from "@/lib/storyUnico";

const JA_ESTA: Record<string, string> = {
  pending: "Esse Story já está na fila para sair.",
  publishing: "Esse Story está saindo agora.",
  success: "Esse Story já saiu.",
};

// "Tentar de novo" num Story de data especial que deu erro: o dia `dia` do
// agendamento volta para a fila agora (sai em até 5 min). Se parou no meio, pode já
// estar no ar: aí só com `confirmar: true`.
export async function POST(req: NextRequest, props: { params: Promise<{ grupoId: string }> }) {
  const params = await props.params;
  const admin = createAdminClient();
  const body = await req.json().catch(() => null);
  const recusar = (erro: string, status = 409, extra = {}) => NextResponse.json({ erro, ...extra }, { status });

  const dia = String(body?.dia ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return recusar("Informe o dia (AAAA-MM-DD).", 400);

  const { data, error } = await admin
    .from("story_unico_posts")
    .select("id, account_id, status, error_message, media_url, ignora_dia_fechado, accounts(name, is_active)")
    .eq("grupo_id", params.grupoId)
    .eq("dia", dia)
    .maybeSingle();
  if (error || !data) return recusar("Não encontrei esse Story.", 404);
  const story = data as unknown as {
    id: string; account_id: string; status: string; error_message: string | null; media_url: string | null; ignora_dia_fechado: boolean;
    accounts: { name: string; is_active: boolean } | null;
  };
  if (story.status !== "error") return recusar(JA_ESTA[story.status] ?? "Esse Story não está com erro.");
  if (!story.media_url) return recusar("A arte deste Story não está mais guardada. Agende de novo em Datas especiais.");
  if (!story.accounts?.is_active) return recusar(`Não dá para tentar agora: ${story.accounts?.name.trim() ?? "a conta"} está pausada.`);

  const hoje = agoraEmSaoPaulo().dataISO;
  if (!story.ignora_dia_fechado) {
    try {
      const fechados = await exigirDiasFechados(admin, [hoje]);
      if (fechados.has(chaveDiaFechado(story.account_id, hoje))) return recusar(`Não dá para tentar agora: ${story.accounts.name.trim()} está com o dia de hoje fechado.`);
    } catch {
      return recusar("Não consegui conferir os dias fechados agora. Tente de novo.", 503);
    }
  }
  if (body?.confirmar !== true && explicarErro(story.error_message)?.motivo === "travou_no_meio") {
    return recusar("Esse Story parou no meio e pode ter saído. Confira no Instagram e confirme que quer publicar de novo.", 409, { precisaConfirmar: true });
  }

  const { data: voltou, error: erroGravar } = await admin
    .from("story_unico_posts")
    .update({ status: "pending", dia: hoje, scheduled_at: new Date().toISOString(), tentativas: 0, error_message: null, reivindicado_em: null })
    .eq("id", story.id)
    .eq("status", "error")
    .select("id");
  // Um agendamento tem no máximo um Story por dia.
  if (erroGravar?.code === "23505") return recusar("Este agendamento já tem outro Story marcado para hoje.");
  if (erroGravar) return recusar(erroGravar.message, 500);
  if (!voltou || voltou.length === 0) return recusar("Esse Story mudou agora. Atualize a página para ver como ficou.");

  const { data: linhas } = await admin.from("story_unico_posts").select(COLUNAS_DO_UNICO).eq("grupo_id", params.grupoId).order("dia");
  return NextResponse.json({ linhas: linhas ?? [] });
}

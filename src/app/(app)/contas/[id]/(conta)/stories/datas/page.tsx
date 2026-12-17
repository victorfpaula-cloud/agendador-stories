import { createAdminClient } from "@/lib/supabase/admin";
import DatasEspeciais, { type UnicoLinha } from "./AgendamentoUnico";

// Datas especiais (antes "Agendamento Único"): um Story em um dia, vários dias seguidos ou um período.
export const dynamic = "force-dynamic";

export default async function DatasEspeciaisPage({ params }: { params: { id: string } }) {
  const admin = createAdminClient();

  // Agendamento Único: dias ainda por sair (ou com erro) de cada agendamento.
  const { data: unicos } = await admin
    .from("story_unico_posts")
    .select("id, grupo_id, dia, scheduled_at, status, error_message, thumbnail_data_url, ignora_dia_fechado")
    .eq("account_id", params.id)
    .in("status", ["pending", "publishing", "error", "success"])
    .gte("scheduled_at", new Date(Date.now() - 3 * 86_400_000).toISOString())
    .order("scheduled_at", { ascending: true });

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-brand-50 px-4 py-3 text-sm text-slate-700">
        <strong className="text-brand-700">Como funciona.</strong> Escolha uma foto ou vídeo e a data. O Story sai uma vez por dia no mesmo horário e
        depois para. Dá para repetir por alguns dias seguidos ou por um período, do dia tal até o dia tal.
      </div>
      <DatasEspeciais accountId={params.id} unicosIniciais={(unicos ?? []) as UnicoLinha[]} />
    </div>
  );
}

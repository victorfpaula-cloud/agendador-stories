import { createAdminClient } from "@/lib/supabase/admin";
import ComoFunciona from "@/components/ui/ComoFunciona";
import DatasEspeciais, { type UnicoLinha } from "./AgendamentoUnico";

// Datas especiais (antes "Agendamento Único"): um Story em um dia, vários dias seguidos ou um período.
export const dynamic = "force-dynamic";

export default async function DatasEspeciaisPage({ params, searchParams }: { params: { id: string }; searchParams: { novo?: string; t?: string } }) {
  const admin = createAdminClient();

  // Agendamento Único: dias ainda por sair (ou com erro) de cada agendamento.
  const { data: unicos } = await admin
    .from("story_unico_posts")
    .select("id, grupo_id, dia, scheduled_at, status, error_message, media_url, media_type, ignora_dia_fechado")
    .eq("account_id", params.id)
    .in("status", ["pending", "publishing", "error", "success"])
    .gte("scheduled_at", new Date(Date.now() - 3 * 86_400_000).toISOString())
    .order("scheduled_at", { ascending: true });

  return (
    <div className="space-y-4">
      <ComoFunciona>
        Escolha uma foto ou vídeo e a data. O Story sai uma vez por dia no mesmo horário e depois para. Dá para repetir por alguns dias seguidos ou
        por um período, do dia tal até o dia tal. Toque em Editar para mudar a arte, o horário ou os dias.
      </ComoFunciona>
      <DatasEspeciais
        key={searchParams.novo === "1" ? searchParams.t ?? "novo" : "lista"}
        accountId={params.id}
        unicosIniciais={(unicos ?? []) as UnicoLinha[]}
        abrirNovo={searchParams.novo === "1"}
      />
    </div>
  );
}

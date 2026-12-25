import { createAdminClient } from "@/lib/supabase/admin";
import { COLUNAS_DO_UNICO } from "@/lib/storyUnico";
import ComoFunciona from "@/components/ui/ComoFunciona";
import DatasEspeciais, { type UnicoLinha } from "./AgendamentoUnico";

// Datas especiais (antes "Agendamento Único"): um Story em um dia, vários dias seguidos ou um período.
export const dynamic = "force-dynamic";

export default async function DatasEspeciaisPage(props: { params: Promise<{ id: string }>; searchParams: Promise<{ novo?: string; t?: string }> }) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const admin = createAdminClient();

  // Agendamento Único: dias ainda por sair (ou com erro) de cada agendamento.
  const [{ data: unicos }, { data: conta }] = await Promise.all([
    admin
      .from("story_unico_posts")
      .select(COLUNAS_DO_UNICO)
      .eq("account_id", params.id)
      .in("status", ["pending", "publishing", "error", "success"])
      .gte("scheduled_at", new Date(Date.now() - 3 * 86_400_000).toISOString())
      .order("scheduled_at", { ascending: true }),
    admin.from("accounts").select("ig_username").eq("id", params.id).maybeSingle(),
  ]);

  return (
    <div className="space-y-4">
      <ComoFunciona>
        Escolha uma foto ou vídeo e a data. O Story sai uma vez por dia no mesmo horário e depois para. Dá para repetir por alguns dias seguidos ou
        por um período, do dia tal até o dia tal. Toque em Editar para mudar a arte, o horário ou os dias.
      </ComoFunciona>
      <DatasEspeciais
        key={searchParams.novo === "1" ? searchParams.t ?? "novo" : "lista"}
        accountId={params.id}
        usuario={conta?.ig_username ?? null}
        unicosIniciais={(unicos ?? []) as UnicoLinha[]}
        abrirNovo={searchParams.novo === "1"}
      />
    </div>
  );
}

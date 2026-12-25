import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import type { DriveConfig, DriveExecucao } from "@/types/database";
import ComoFunciona from "@/components/ui/ComoFunciona";
import { IconeSetaEsquerda } from "@/components/ui/Icones";
import DriveConfigClient from "./DriveConfigClient";

// Drive automático (antes "AutoFeed"): a automação vale só pra essa conta
// (drive_config tem uma linha por account_id). O robô roda 1x por dia (ver
// supabase/drive-cron.sql) pra cada conta configurada e registra o resultado em
// `drive_execucoes`, mostrado embaixo do formulário. Se algo aqui quebrar, não
// afeta as outras contas nem o motor de publicação.
export const dynamic = "force-dynamic";

export default async function DriveDaContaPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = createAdminClient();

  const { data: config, error } = await admin
    .from("drive_config")
    .select("*")
    .eq("account_id", params.id)
    .maybeSingle();

  const { data: ultimaExecucao } = await admin
    .from("drive_execucoes")
    .select("*")
    .eq("account_id", params.id)
    .order("executado_em", { ascending: false })
    .limit(1)
    .maybeSingle();

  return (
    <div className="space-y-4">
      <Link href={`/contas/${params.id}/feed`} className="-ml-2 inline-flex min-h-[44px] items-center gap-1 rounded-xl px-2 text-sm font-medium text-slate-500 hover:text-slate-700">
        <IconeSetaEsquerda className="h-4 w-4" />
        Feed
      </Link>

      <ComoFunciona>
        O robô confere a pasta do dia uma vez por dia (às 11h) e cria o post automaticamente para esta conta. O Facebook também pode receber o post:
        ligue em Ajustes.
      </ComoFunciona>

      {error && (
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          Não consegui ler a configuração ({error.message}).
        </div>
      )}

      <DriveConfigClient
        accountId={params.id}
        initialConfig={(config as DriveConfig) ?? null}
        ultimaExecucao={(ultimaExecucao as DriveExecucao) ?? null}
      />
    </div>
  );
}

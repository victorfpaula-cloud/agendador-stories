import { NextRequest, NextResponse } from "next/server";
import { AUTOSTORY_ATIVO } from "@/lib/funcoesEmStandby";
import { createAdminClient } from "@/lib/supabase/admin";
import { executarPublicarStoriesDrive } from "@/lib/engines/publicarStoriesDrive";

// Motor de publicação do Story Automático via Drive (AutoStory) — a lógica
// de verdade vive em src/lib/engines/publicarStoriesDrive.ts (compartilhada
// com o cron combinado /api/cron/publicar-tudo, que é quem o pg_cron chama
// de 5 em 5 min de verdade). Esta rota continua existindo pra debug/retry
// manual isolado.
export const dynamic = "force-dynamic";
// 300s (era 60s): vídeos grandes demoram pro Instagram processar; com 60s a Vercel
// matava a função no meio e o post ficava preso em 'publicando'.
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  return executar(req);
}

export async function POST(req: NextRequest) {
  return executar(req);
}

async function executar(req: NextRequest) {
  const segredoEsperado = process.env.CRON_SECRET;
  const segredoRecebido = req.headers.get("x-cron-secret");

  if (!segredoEsperado || segredoRecebido !== segredoEsperado) {
    return NextResponse.json({ erro: "Não autorizado." }, { status: 401 });
  }

  if (!AUTOSTORY_ATIVO) return NextResponse.json({ standby: true });
  const admin = createAdminClient();
  const resultado = await executarPublicarStoriesDrive(admin);
  return NextResponse.json(resultado);
}

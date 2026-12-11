import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { executarPublicarFeed } from "@/lib/engines/publicarFeed";

// Motor de publicação do módulo de Publicações (feed/Reels/carrossel) — a
// lógica de verdade vive em src/lib/engines/publicarFeed.ts (compartilhada
// com o cron combinado /api/cron/publicar-tudo, que é quem o pg_cron chama
// de 5 em 5 min de verdade). Esta rota continua existindo pra debug/retry
// manual isolado.
export const dynamic = "force-dynamic";
// Mesmo tempo da rota combinada: o motor do feed assume até 300s (ver publicarFeed.ts).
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

  const admin = createAdminClient();
  const resultado = await executarPublicarFeed(admin);
  return NextResponse.json(resultado);
}

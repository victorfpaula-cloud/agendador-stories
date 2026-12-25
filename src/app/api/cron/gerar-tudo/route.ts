import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { registrarBatimento } from "@/lib/batimento";
import { conferirConexoes } from "@/lib/conexao";
import { registrarSaude } from "@/lib/saudeMotores";
import { executarGeracaoStoriesCiclo } from "@/lib/storyCicloGeracao";

// Chamada de 30 em 30 min que gera o conteúdo novo do Story Engine (sorteia
// a próxima imagem de cada categoria e cria o Story do horário). Lógica em
// src/lib/storyCicloGeracao.ts. Uma vez por dia aproveita a rodada para conferir a
// conexão de cada conta com o Instagram (src/lib/conexao.ts).
export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

  async function comSeguranca<T>(nome: string, fn: () => Promise<T>): Promise<T | { erro: string }> {
    try {
      return await fn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro desconhecido";
      return { erro: `Falha inesperada em ${nome}: ${msg}` };
    }
  }

  const storiesCiclo = await comSeguranca("Story Engine", () => executarGeracaoStoriesCiclo(admin));

  // Motor que falhou por inteiro: log + e-mail se repetir (2 rodadas), e 500 em
  // vez de 200 pra falha não passar despercebida.
  const houveFalha = await registrarSaude(admin, { "Geração do Story Engine": storiesCiclo }, 2);
  await registrarBatimento(admin, "rodada: gerar-tudo");

  // Por último, para nunca atrasar a geração.
  const conexoes = await comSeguranca("a conferência das conexões", () => conferirConexoes(admin));
  const falhaNasConexoes = await registrarSaude(admin, { "Conferência das conexões": conexoes }, 4);

  return NextResponse.json({ storiesCiclo, conexoes }, { status: houveFalha || falhaNasConexoes ? 500 : 200 });
}

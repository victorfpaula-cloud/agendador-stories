import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { registrarBatimento } from "@/lib/batimento";
import { registrarSaude } from "@/lib/saudeMotores";
import { executarPublicarStoriesSemanal } from "@/lib/engines/publicarStoriesSemanal";
import { executarPublicarFeed } from "@/lib/engines/publicarFeed";
import { executarPublicarStoriesCiclo } from "@/lib/engines/publicarStoriesCiclo";
import { executarPublicarStoriesUnico } from "@/lib/engines/publicarStoriesUnico";
import { executarStoryWeather } from "@/lib/engines/publicarStoryWeather";

// Chamada única que roda os motores de publicação (Stories semanal, Feed,
// Story Engine, Agendamento Único e Stories do clima) dentro da MESMA execução da função —
// substitui 5 crons separados de 5 em 5 min (cada um acordando sua própria
// função na Vercel) por 1 só, cortando bastante o "Fluid Active CPU" gasto
// com inicialização repetida (achado por Victor em 25/09/2026, olhando o
// gráfico de uso na Vercel).
//
// Isso NÃO junta os módulos entre si — cada motor continua 100% isolado
// (tabelas, lógica, e-mails próprios, ver src/lib/engines/*), só o jeito
// como são disparados que virou um só. Se um motor falhar, os outros
// continuam rodando normalmente (cada bloco tem seu try/catch próprio).
// As rotas individuais (/api/cron/run, /publicar-feed, etc.) continuam
// existindo, só não são mais chamadas pelo pg_cron — ainda servem pra
// debug/retry manual isolado.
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

  const admin = createAdminClient();

  async function comSeguranca<T>(nome: string, fn: () => Promise<T>): Promise<T | { erro: string }> {
    try {
      return await fn();
    } catch (err) {
      // Um motor com erro inesperado não pode derrubar os outros.
      const msg = err instanceof Error ? err.message : "Erro desconhecido";
      return { erro: `Falha inesperada em ${nome}: ${msg}` };
    }
  }

  const [storiesSemanal, feed, storiesCiclo, storiesUnico, storyWeather] = await Promise.all([
    comSeguranca("Stories semanal", () => executarPublicarStoriesSemanal(admin)),
    comSeguranca("AutoFeed", () => executarPublicarFeed(admin)),
    comSeguranca("Story Engine", () => executarPublicarStoriesCiclo(admin)),
    comSeguranca("Agendamento Único", () => executarPublicarStoriesUnico(admin)),
    comSeguranca("Story Weather", () => executarStoryWeather(admin)),
  ]);

  // Motor que falhou por inteiro: log + e-mail se repetir (3 rodadas), e 500 em
  // vez de 200 pra falha não passar despercebida.
  const houveFalha = await registrarSaude(admin, {
    "Stories da semana fixa": storiesSemanal,
    Feed: feed,
    "Story Engine": storiesCiclo,
    "Datas especiais": storiesUnico,
    "Story Weather": storyWeather,
  }, 3);
  await registrarBatimento(admin, "rodada: publicar-tudo");

  return NextResponse.json({ storiesSemanal, feed, storiesCiclo, storiesUnico, storyWeather }, { status: houveFalha ? 500 : 200 });
}

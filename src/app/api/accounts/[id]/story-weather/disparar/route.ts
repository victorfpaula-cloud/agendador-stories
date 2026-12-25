import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { dispararStoryWeatherManual } from "@/lib/engines/publicarStoryWeather";

// Publicar o Story pode esperar o Instagram processar o vídeo.
export const maxDuration = 300;

// "Disparar agora": publica um Story do Story Weather na hora, do tipo pedido
// (chuva, calor ou frio). As regras de segurança estão em
// dispararStoryWeatherManual (anti-repetição de 3h, conta pausada, dia fechado).
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const corpo = await req.json().catch(() => null);
  const tipo = corpo?.tipo;
  if (tipo !== "chuva" && tipo !== "calor" && tipo !== "frio") {
    return NextResponse.json({ erro: "Tipo inválido." }, { status: 400 });
  }
  const resultado = await dispararStoryWeatherManual(createAdminClient(), params.id, tipo);
  if (!resultado.ok) return NextResponse.json({ erro: resultado.erro }, { status: resultado.status });
  return NextResponse.json({ ok: true, tipo: resultado.tipo });
}

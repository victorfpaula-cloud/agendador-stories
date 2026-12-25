import { NextResponse } from "next/server";
import { conferirSaude } from "@/lib/batimento";
import { createAdminClient } from "@/lib/supabase/admin";

// O app está no ar e publicando? Aberta de propósito, para o vigia de fora
// (.github/workflows/vigia.yml): só diz "ok" ou qual é o problema, nada das contas.
export const dynamic = "force-dynamic";

export async function GET() {
  const { problema } = await conferirSaude(createAdminClient());
  return NextResponse.json(problema ? { ok: false, problema } : { ok: true }, {
    status: problema ? 503 : 200,
    // 30 s guardada na borda: muita visita não vira muita consulta no banco.
    headers: { "Cache-Control": problema ? "no-store" : "public, max-age=0, s-maxage=30" },
  });
}

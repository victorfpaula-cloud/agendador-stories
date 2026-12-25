import type { createAdminClient } from "@/lib/supabase/admin";

// Sinal de vida dos motores. Motor parado não avisa que parou, então cada rodada anota
// a hora em que terminou e quem confere fica do lado de fora: a rota /api/cron/vigia
// (chamada pela Vercel, não pelo Supabase) e o vigia do GitHub, que lê /api/saude.
type Admin = ReturnType<typeof createAdminClient>;

// Minutos sem nenhuma rodada para considerar parado (rodam a cada 5 e a cada 30).
const MOTORES = { "rodada: publicar-tudo": 20, "rodada: gerar-tudo": 100 } as const;
export type Rodada = keyof typeof MOTORES;

export async function registrarBatimento(admin: Admin, motor: Rodada) {
  try {
    await admin.from("motor_saude").upsert({ motor, atualizado_em: new Date().toISOString() });
  } catch {
    // É só o sinal de vida: não pode atrapalhar a publicação.
  }
}

export type Saude = { problema: null } | { problema: "banco_fora" } | { problema: "publicacoes_paradas"; desde: string };

export async function conferirSaude(admin: Admin): Promise<Saude> {
  const { data, error } = await admin
    .from("motor_saude")
    .select("motor, atualizado_em")
    .in("motor", Object.keys(MOTORES))
    .then((r) => r, (e) => ({ data: null, error: e }));
  if (error) return { problema: "banco_fora" };
  const parados = ((data ?? []) as { motor: Rodada; atualizado_em: string }[])
    .filter((m) => Date.now() - Date.parse(m.atualizado_em) > MOTORES[m.motor] * 60_000)
    .map((m) => m.atualizado_em)
    .sort();
  return parados.length > 0 ? { problema: "publicacoes_paradas", desde: parados[0] } : { problema: null };
}

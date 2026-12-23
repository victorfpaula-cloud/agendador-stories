import type { createAdminClient } from "@/lib/supabase/admin";

// Cópia de segurança das imagens do Story Engine: cada arquivo de
// story-media ganha uma cópia no bucket privado story-backup (mesmo caminho).
// Se o original sumir por qualquer motivo, é restaurado de lá.
type Admin = ReturnType<typeof createAdminClient>;

const BUCKET = "story-media";
const BACKUP = "story-backup";

// Ligado de novo em 23/12/2026, já no plano Pro (em 20/10/2026 foi desligado
// porque as cópias estouraram o 1 GB do plano gratuito). Se um dia o projeto
// voltar pro gratuito, desligue com BACKUP_CICLO=0.
const LIGADO = () => process.env.BACKUP_CICLO !== "0";

// Teto de tempo das cópias por rodada: a função da geração vive 60s.
const ORCAMENTO_COPIAS_MS = 20_000;
const ORCAMENTO_RESTAURO_MS = 10_000;

// Uma cópia que não responde não pode segurar a rodada.
const comLimite = (p: Promise<boolean>, ms: number) => Promise.race([p.catch(() => false), new Promise<boolean>((r) => setTimeout(() => r(false), ms))]);

async function copiarParaBackup(admin: Admin, path: string): Promise<boolean> {
  if (!LIGADO()) return false;
  const { error } = await admin.storage.from(BUCKET).copy(path, path, { destinationBucket: BACKUP });
  return !error;
}

export async function restaurarDoBackup(admin: Admin, path: string): Promise<boolean> {
  const { error } = await admin.storage.from(BACKUP).copy(path, path, { destinationBucket: BUCKET });
  return !error;
}

// Arte excluída de propósito: a cópia vai junto (melhor esforço).
export async function removerDoBackup(admin: Admin, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  try {
    await admin.storage.from(BACKUP).remove(paths);
  } catch {
    // Pior caso: sobra uma cópia sem uso no bucket privado.
  }
}

// Roda ANTES da geração: devolve o que sumiu e tem cópia (normalmente nada).
export async function restaurarPerdidos(admin: Admin): Promise<number> {
  let restaurados = 0;
  if (!LIGADO()) return restaurados;
  const inicio = Date.now();
  try {
    const { data: perdidos } = await admin.rpc("itens_ciclo_para_restaurar", { p_limite: 15 });
    for (const r of (perdidos ?? []) as { media_path: string }[]) {
      const resta = ORCAMENTO_RESTAURO_MS - (Date.now() - inicio);
      if (resta <= 0) break;
      if (await comLimite(restaurarDoBackup(admin, r.media_path), resta)) restaurados++;
    }
  } catch {
    // Backup nunca pode atrapalhar a geração dos Stories.
  }
  return restaurados;
}

// Roda DEPOIS da geração, pra nunca atrasar um Story: poucas cópias por vez.
export async function copiarFaltantes(admin: Admin): Promise<number> {
  let copiados = 0;
  if (!LIGADO()) return copiados;
  const inicio = Date.now();
  try {
    const { data: faltam } = await admin.rpc("itens_ciclo_sem_backup", { p_limite: 15 });
    for (const r of (faltam ?? []) as { media_path: string }[]) {
      const resta = ORCAMENTO_COPIAS_MS - (Date.now() - inicio);
      if (resta <= 0) break;
      if (await comLimite(copiarParaBackup(admin, r.media_path), resta)) copiados++;
    }
  } catch {
    // Backup nunca pode atrapalhar a geração dos Stories.
  }
  return copiados;
}

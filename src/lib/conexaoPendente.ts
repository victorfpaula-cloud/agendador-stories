import { randomUUID } from "crypto";
import { cifrarChave } from "@/lib/chaves";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { PendingConnectionPage } from "@/types/database";

type Admin = ReturnType<typeof createAdminClient>;

const VALIDADE_MS = 60 * 60 * 1000;
const vencimento = () => new Date(Date.now() - VALIDADE_MS).toISOString();

// Guarda as Páginas encontradas (com o token de cada uma) até a pessoa escolher
// qual conectar, por no máximo 1 hora. Devolve o caminho da tela de escolha.
export async function guardarConexaoPendente(admin: Admin, paginas: PendingConnectionPage[]): Promise<string> {
  const id = randomUUID();
  const payload = paginas.map((p) => ({ ...p, page_access_token: cifrarChave(p.page_access_token) }));
  const { error } = await admin.from("pending_connections").insert({ id, payload });
  if (error) throw new Error(`Não consegui guardar a lista de contas: ${error.message}`);
  await apagarConexoesVencidas(admin);
  return `/contas/conectar?pid=${id}`;
}

// Lista vencida guarda chave de acesso à toa (a conferência diária também chama).
export async function apagarConexoesVencidas(admin: Admin) {
  await admin.from("pending_connections").delete().lt("created_at", vencimento());
}

// null = o link venceu ou não existe.
export async function lerConexaoPendente(admin: Admin, id: string): Promise<PendingConnectionPage[] | null> {
  const { data } = await admin.from("pending_connections").select("payload").eq("id", id).gte("created_at", vencimento()).maybeSingle();
  return (data?.payload as PendingConnectionPage[] | undefined) ?? null;
}

import { randomUUID } from "crypto";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { PendingConnectionPage } from "@/types/database";

type Admin = ReturnType<typeof createAdminClient>;

const VALIDADE_MS = 60 * 60 * 1000;

// Guarda as Páginas encontradas (com o token de cada uma) até a pessoa escolher
// qual conectar, por no máximo 1 hora. Devolve o caminho da tela de escolha.
export async function guardarConexaoPendente(admin: Admin, paginas: PendingConnectionPage[]): Promise<string> {
  const id = randomUUID();
  const { error } = await admin.from("pending_connections").insert({ id, payload: paginas });
  if (error) throw new Error(`Não consegui guardar a lista de contas: ${error.message}`);
  await admin.from("pending_connections").delete().lt("created_at", new Date(Date.now() - VALIDADE_MS).toISOString());
  return `/contas/conectar?pid=${id}`;
}

// null = o link venceu ou não existe.
export async function lerConexaoPendente(admin: Admin, id: string): Promise<PendingConnectionPage[] | null> {
  const { data } = await admin.from("pending_connections").select("payload").eq("id", id).maybeSingle();
  return (data?.payload as PendingConnectionPage[] | undefined) ?? null;
}

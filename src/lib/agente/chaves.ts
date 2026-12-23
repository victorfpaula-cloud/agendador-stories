import { createHash, randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Chaves de acesso para agentes de IA. O valor completo só existe na hora de
// criar; no banco fica apenas o hash SHA-256. Cada chamada à API de agentes
// confere a chave aqui. Chave 'leitura' só consulta; chave 'total' também faz o que o app faz
// (ver middleware e ferramentas de escrita do MCP).

export const hashChave = (chave: string) => createHash("sha256").update(chave).digest("hex");

export function gerarChave(): { chave: string; prefixo: string; hash: string } {
  const chave = `sb_${randomBytes(24).toString("hex")}`;
  return { chave, prefixo: chave.slice(0, 7), hash: hashChave(chave) };
}

export type Escopo = "leitura" | "total";
export type ChaveValida = { ok: true; id: string; nome: string; escopo: Escopo } | { ok: false; resposta: NextResponse };

function negado(): ChaveValida {
  return { ok: false, resposta: NextResponse.json({ erro: "Chave de acesso ausente, inválida ou revogada." }, { status: 401, headers: { "WWW-Authenticate": "Bearer" } }) };
}

// Aceita "Authorization: Bearer sb_..." ou o cabeçalho "x-api-key".
export async function validarChave(req: Request): Promise<ChaveValida> {
  const auth = req.headers.get("authorization") ?? "";
  const chave = (auth.toLowerCase().startsWith("bearer ") ? auth.slice(7) : req.headers.get("x-api-key") ?? "").trim();
  if (!/^sb_[0-9a-f]{48}$/.test(chave)) return negado();

  const admin = createAdminClient();
  const { data, error } = await admin.from("agent_api_keys").select("id, nome, escopo, ultimo_uso").eq("key_hash", hashChave(chave)).is("revogada_em", null).maybeSingle();
  // Falha nossa não é chave inválida: o agente deve tentar de novo.
  if (error) return { ok: false, resposta: NextResponse.json({ erro: "Não consegui conferir a chave agora. Tente de novo." }, { status: 503 }) };
  if (!data) return negado();

  // Marca o último uso no máximo uma vez por minuto (sem travar a resposta).
  const ultimo = data.ultimo_uso ? new Date(data.ultimo_uso).getTime() : 0;
  if (Date.now() - ultimo > 60_000) {
    await admin.from("agent_api_keys").update({ ultimo_uso: new Date().toISOString() }).eq("id", data.id);
  }
  return { ok: true, id: data.id, nome: data.nome, escopo: data.escopo === "total" ? "total" : "leitura" };
}

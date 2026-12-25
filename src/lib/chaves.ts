import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "crypto";

// Chaves de acesso do Instagram guardadas no banco. Vão cifradas (AES-256-GCM): quem
// abrir ou copiar o banco não consegue publicar pelas contas. O segredo que abre sai do
// FACEBOOK_APP_SECRET, que só existe na Vercel.
//
// A chave circula cifrada pelo código inteiro; só lib/meta.ts abre, na hora de falar com
// a Meta. Se o segredo mudar, nenhuma abre: a conferência das conexões percebe e pega
// chaves novas sozinha (lib/conexao.ts).
const PREFIXO = "enc:v1:";

export class ChaveNaoAbre extends Error {
  constructor() {
    super("A chave de acesso (access token) desta conta não abriu. Reconecte a conta.");
    this.name = "ChaveNaoAbre";
  }
}

let ultima: { segredo: string; mestra: Buffer } | undefined;

function chaveMestra(): Buffer | null {
  const segredo = process.env.FACEBOOK_APP_SECRET ?? "";
  if (segredo.length < 32) return null; // sem um segredo de verdade, cifrar seria enfeite
  if (ultima?.segredo !== segredo) ultima = { segredo, mestra: Buffer.from(hkdfSync("sha256", segredo, "social-base", "chaves das contas", 32)) };
  return ultima.mestra;
}

export const estaCifrada = (chave: string) => chave.startsWith(PREFIXO);

export function cifrarChave(chave: string): string {
  const mestra = chaveMestra();
  if (!mestra || estaCifrada(chave)) return chave;
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", mestra, iv);
  const corpo = Buffer.concat([c.update(chave, "utf8"), c.final()]);
  return PREFIXO + Buffer.concat([iv, c.getAuthTag(), corpo]).toString("base64url");
}

export function abrirChave(chave: string): string {
  if (!estaCifrada(chave)) return chave;
  const mestra = chaveMestra();
  if (!mestra) throw new ChaveNaoAbre();
  try {
    const b = Buffer.from(chave.slice(PREFIXO.length), "base64url");
    const d = createDecipheriv("aes-256-gcm", mestra, b.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    throw new ChaveNaoAbre();
  }
}

export function chaveAbre(chave: string): boolean {
  try {
    abrirChave(chave);
    return true;
  } catch {
    return false;
  }
}

// Chamada às rotas do próprio app, a partir das telas. Trata os casos em que a
// resposta não é o JSON esperado (ex.: a sessão expirou e o servidor devolveu a
// página de login): sem isso a tela ficava travada em "Salvando…" sem avisar nada.
// Em erro, lança ErroDaApi com a mensagem em português, o código e o corpo da resposta.
export class ErroDaApi extends Error {
  constructor(message: string, public status: number, public dados: Record<string, unknown> = {}) {
    super(message);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function chamarApi(input: string, init?: RequestInit): Promise<any> {
  let res: Response;
  try {
    res = await fetch(input, init);
  } catch {
    throw new Error("Sem conexão com o servidor. Verifique sua internet e tente de novo.");
  }

  if (res.status === 401 || res.redirected || res.url.includes("/login")) {
    throw new Error("Sua sessão expirou. Atualize a página e faça login de novo.");
  }

  let json = null;
  try {
    json = await res.json();
  } catch {
    throw new Error("O servidor respondeu de um jeito inesperado. Atualize a página e tente de novo.");
  }

  if (!res.ok) throw new ErroDaApi(json?.erro || "Ocorreu um erro. Tente novamente.", res.status, json ?? {});
  return json;
}

// Atalho para enviar JSON.
export function corpoJson(metodo: "POST" | "PATCH" | "PUT" | "DELETE", corpo: unknown): RequestInit {
  return { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) };
}

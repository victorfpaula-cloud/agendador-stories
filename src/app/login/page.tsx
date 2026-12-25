"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { autenticador, lerToken, ROTA_SEM_CODIGO } from "@/lib/acesso";

// Pesado (metade da tela): vem depois que o formulário já apareceu.
const autenticacao = () => import("@/lib/supabase/client").then((m) => m.createSupabaseBrowserClient().auth);

const SEM_RESPOSTA = "Não consegui falar com o servidor. Confira a internet e tente de novo.";
const CAMPO = "mb-4 h-11 w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";
const CAMPO_CODIGO = "mb-4 h-14 w-full rounded-xl border border-slate-300 px-3 text-center text-2xl font-semibold tracking-[0.3em] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";
const BOTAO = "min-h-[48px] w-full rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60";
const LINK = "min-h-[44px] w-full text-sm font-medium text-brand-600 hover:underline disabled:opacity-60";

// senha > codigo (só com a verificação em duas etapas ligada) > email (perdeu o autenticador)
type Etapa = "senha" | "codigo" | "email";

export default function LoginPage() {
  const router = useRouter();
  const [etapa, setEtapa] = useState<Etapa>("senha");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [fator, setFator] = useState("");
  const [codigo, setCodigo] = useState("");
  const [enviado, setEnviado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  const mudar = useCallback((para: Etapa, aviso: string | null = null) => {
    setEtapa(para);
    setCodigo("");
    setEnviado(false);
    setErro(aviso);
  }, []);

  useEffect(() => {
    // Deu a senha e recarregou a página antes do código: continua de onde parou.
    autenticacao()
      .then(async (auth) => {
        const { session } = (await auth.getSession()).data;
        const ligado = session && autenticador(session.user);
        if (!ligado || lerToken(session.access_token)?.comCodigo) return;
        setFator(ligado.id);
        mudar("codigo");
      })
      .catch(() => null);
  }, [mudar]);

  // Toda ação passa por aqui: um pedido por vez, e sem internet nunca vira "senha errada".
  async function tentar(acao: () => Promise<void>) {
    if (carregando) return;
    setErro(null);
    setCarregando(true);
    try {
      await acao();
    } catch {
      setErro(SEM_RESPOSTA);
    } finally {
      setCarregando(false);
    }
  }

  function entrou() {
    router.push("/hoje");
    router.refresh();
  }

  const comSenha = () =>
    tentar(async () => {
      const { data, error } = await (await autenticacao()).signInWithPassword({ email, password: senha });
      if (error) {
        setErro(error.status && error.status < 500 ? "E-mail ou senha inválidos." : SEM_RESPOSTA);
        return;
      }
      const ligado = autenticador(data.user);
      if (!ligado) return entrou();
      setFator(ligado.id);
      mudar("codigo");
    });

  const comCodigo = (digitado: string) =>
    tentar(async () => {
      const { error } = await (await autenticacao()).mfa.challengeAndVerify({ factorId: fator, code: digitado });
      if (!error) return entrou();
      setCodigo("");
      if (error.status === 401 || error.status === 403 || error.status === 404) return mudar("senha", "Sua entrada expirou. Digite a senha de novo.");
      setErro(error.status === 429 ? "Muitas tentativas. Espere um minuto e tente de novo." : error.status && error.status < 500 ? "Código errado ou vencido. Digite o que está aparecendo agora." : SEM_RESPOSTA);
    });

  const semAutenticador = (corpo: { codigo?: string }) =>
    tentar(async () => {
      const r = await fetch(ROTA_SEM_CODIGO, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
      const j = (await r.json().catch(() => ({}))) as { erro?: string };
      if (r.status === 401) return mudar("senha", "Sua entrada expirou. Digite a senha de novo.");
      if (!r.ok) return setErro(j.erro ?? SEM_RESPOSTA);
      if (corpo.codigo) return entrou();
      setEnviado(true);
    });

  const voltar = () =>
    tentar(async () => {
      await (await autenticacao()).signOut({ scope: "local" });
      setSenha("");
      mudar("senha");
    });

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (etapa === "senha") return comSenha();
    if (etapa === "codigo") return comCodigo(codigo);
    return semAutenticador(enviado ? { codigo } : {});
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <form onSubmit={enviar} className="w-full max-w-sm rounded-xl2 bg-white p-8 shadow-sm ring-1 ring-slate-200">
        <h1 className="mb-1 text-xl font-semibold tracking-tight text-ink">Social <span className="text-brand-600">Base</span></h1>

        {etapa === "senha" && (
          <>
            <p className="mb-6 text-sm text-slate-500">Entre para gerenciar suas publicações.</p>
            <label htmlFor="email" className="mb-1 block text-sm font-medium text-slate-700">E-mail</label>
            <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={CAMPO} />
            <label htmlFor="senha" className="mb-1 block text-sm font-medium text-slate-700">Senha</label>
            <input id="senha" type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} className={CAMPO} />
          </>
        )}

        {etapa === "codigo" && (
          <>
            <p className="mb-6 text-sm text-slate-500">Falta o código. Abra o app Senhas (ou o seu autenticador) e digite os 6 números do Social Base.</p>
            <label htmlFor="codigo" className="mb-1 block text-sm font-medium text-slate-700">Código de 6 números</label>
            <input
              id="codigo"
              key="codigo"
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              pattern="[0-9]{6}"
              maxLength={6}
              value={codigo}
              onChange={(e) => {
                const so = e.target.value.replace(/\D/g, "").slice(0, 6);
                setCodigo(so);
                if (so.length === 6 && so !== codigo) comCodigo(so);
              }}
              className={CAMPO_CODIGO}
            />
          </>
        )}

        {etapa === "email" && (
          <>
            <p className="mb-6 text-sm text-slate-500">
              {enviado
                ? "Mandei um código para o e-mail que recebe os avisos do app. Se não chegar em alguns minutos, olhe o spam."
                : "Perdeu o celular ou apagou o autenticador? Mando um código para o e-mail que recebe os avisos do app. Ao entrar com ele, a verificação em duas etapas é desligada; depois é só ligar de novo."}
            </p>
            {enviado && (
              <>
                <label htmlFor="codigo-email" className="mb-1 block text-sm font-medium text-slate-700">Código do e-mail</label>
                <input id="codigo-email" key="email" autoFocus autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} required maxLength={14} value={codigo} onChange={(e) => setCodigo(e.target.value)} className={CAMPO_CODIGO.replace("text-2xl", "text-lg").replace("tracking-[0.3em]", "tracking-widest")} />
              </>
            )}
          </>
        )}

        {erro && <p role="alert" className="mb-4 text-sm text-red-600">{erro}</p>}

        <button type="submit" disabled={carregando} className={BOTAO}>
          {etapa === "email" && !enviado ? (carregando ? "Enviando..." : "Mandar o código por e-mail") : carregando ? "Entrando..." : "Entrar"}
        </button>

        {etapa === "senha" && (
          <p className="mt-4 text-xs text-slate-400">
            O usuário admin é criado direto no painel do Supabase (Authentication → Users → Add user).
          </p>
        )}
        {etapa !== "senha" && (
          <div className="mt-3">
            {etapa === "codigo" && <button type="button" disabled={carregando} onClick={() => mudar("email")} className={LINK}>Perdi o acesso ao código</button>}
            {etapa === "email" && <button type="button" disabled={carregando} onClick={() => mudar("codigo")} className={LINK}>Achei o autenticador</button>}
            <button type="button" disabled={carregando} onClick={voltar} className={LINK}>Voltar</button>
          </div>
        )}
      </form>
    </main>
  );
}

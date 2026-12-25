"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Sheet from "@/components/ui/Sheet";
import { autenticador } from "@/lib/acesso";

// Verificação em duas etapas (opcional): além da senha, um código do celular. Quem confere
// é o próprio Supabase; o middleware só deixa passar quem deu o código.
const autenticacao = () => import("@/lib/supabase/client").then((m) => m.createSupabaseBrowserClient().auth);

const FALHOU = "Não consegui falar com o servidor. Confira a internet e tente de novo.";
const PRINCIPAL = "flex min-h-[48px] w-full items-center justify-center rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60";
const SECUNDARIO = "flex min-h-[48px] w-full items-center justify-center rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";

type Cadastro = { id: string; qr: string; chave: string; link: string };
type Tela = "abrindo" | "desligada" | "cadastro" | "ligou" | "ligada" | "desligar";

export default function DuasEtapas({ ligada }: { ligada: boolean }) {
  const router = useRouter();
  const [aberta, setAberta] = useState(false);
  const [tela, setTela] = useState<Tela>("abrindo");
  const [fator, setFator] = useState("");
  const [cadastro, setCadastro] = useState<Cadastro | null>(null);
  const [codigo, setCodigo] = useState("");
  const [copiada, setCopiada] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [mudou, setMudou] = useState(false);

  async function tentar(acao: () => Promise<void>) {
    if (ocupado) return;
    setOcupado(true);
    setErro(null);
    try {
      await acao();
    } catch {
      setErro(FALHOU);
    } finally {
      setOcupado(false);
    }
  }

  function abrir() {
    setAberta(true);
    setTela("abrindo");
    setCodigo("");
    setCadastro(null);
    setCopiada(false);
    tentar(async () => {
      const { data, error } = await (await autenticacao()).getUser();
      if (error) return setErro(error.status && error.status < 500 ? "Sua entrada expirou. Saia e entre de novo." : FALHOU);
      const ligado = autenticador(data.user);
      setFator(ligado?.id ?? "");
      setTela(ligado ? "ligada" : "desligada");
    });
  }

  function fechar() {
    if (ocupado) return;
    setAberta(false);
    setErro(null);
    if (mudou) router.refresh(); // só ao fechar: atualizar antes fecharia a janela
    setMudou(false);
  }

  const comecar = () =>
    tentar(async () => {
      const auth = await autenticacao();
      // Cadastros começados e não terminados: sobra que não vale nada.
      const { data: antes } = await auth.mfa.listFactors();
      for (const f of antes?.all ?? []) if (f.factor_type === "totp" && f.status !== "verified") await auth.mfa.unenroll({ factorId: f.id });
      const { data, error } = await auth.mfa.enroll({ factorType: "totp", issuer: "Social Base" });
      if (error) return setErro(error.status && error.status < 500 ? `O Supabase não deixou ligar: ${error.message}` : FALHOU);
      setCadastro({ id: data.id, qr: data.totp.qr_code, chave: data.totp.secret, link: data.totp.uri });
      setTela("cadastro");
    });

  const ligar = (digitado: string) =>
    tentar(async () => {
      const { error } = await (await autenticacao()).mfa.challengeAndVerify({ factorId: cadastro!.id, code: digitado });
      if (error) {
        setCodigo("");
        return setErro(error.status === 429 ? "Muitas tentativas. Espere um minuto e tente de novo." : error.status && error.status < 500 ? "Código errado ou vencido. Digite o que está aparecendo agora." : FALHOU);
      }
      setTela("ligou");
      setMudou(true);
    });

  const desligar = () =>
    tentar(async () => {
      const auth = await autenticacao();
      const { error } = await auth.mfa.unenroll({ factorId: fator });
      if (error) return setErro(error.status && error.status < 500 ? "Para desligar, saia e entre de novo com o código." : FALHOU);
      await auth.refreshSession();
      setTela("desligada");
      setMudou(true);
    });

  return (
    <>
      <button type="button" onClick={abrir} className="flex min-h-[44px] w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-ink">Verificação em duas etapas</span>
          <span className="block text-xs text-slate-500">Além da senha, pede um código do seu celular.</span>
        </span>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${ligada ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{ligada ? "Ligada" : "Desligada"}</span>
      </button>

      <Sheet aberta={aberta} onFechar={fechar} titulo="Verificação em duas etapas">
        {tela === "abrindo" && !erro && <p className="py-6 text-center text-sm text-slate-500">Conferindo…</p>}

        {tela === "desligada" && (
          <>
            <p className="mb-3 text-sm text-slate-600">Hoje, quem descobrir a sua senha entra no app. Com isto ligado, também precisa de um código que só aparece no seu celular.</p>
            <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-slate-600">
              <li>O código só é pedido quando você entra de novo, não todo dia.</li>
              <li>Ao ligar, e sempre que entrar com o código, os outros aparelhos e apps em que você usa este mesmo login pedem a senha de novo.</li>
              <li>Perdeu o celular? Dá para entrar com um código mandado para o seu e-mail.</li>
            </ul>
            <button type="button" onClick={comecar} disabled={ocupado} className={PRINCIPAL}>{ocupado ? "Preparando…" : "Começar"}</button>
          </>
        )}

        {tela === "cadastro" && cadastro && (
          <form onSubmit={(e) => { e.preventDefault(); ligar(codigo); }}>
            <p className="mb-2 text-sm font-semibold text-ink">1. Guarde no seu celular</p>
            <a href={cadastro.link} className={`${SECUNDARIO} mb-2 md:hidden`}>Abrir no app Senhas</a>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cadastro.qr} alt="QR code para o app autenticador" width={200} height={200} className="mx-auto mb-2 hidden md:block" />
            <p className="mb-2 hidden text-center text-xs text-slate-500 md:block">Aponte a câmera do celular para o código.</p>
            <button
              type="button"
              onClick={async () => { try { await navigator.clipboard.writeText(cadastro.chave); setCopiada(true); } catch { /* dá para copiar à mão */ } }}
              className="mb-4 w-full rounded-xl bg-slate-100 px-3 py-2.5 text-left text-xs text-slate-600"
            >
              {copiada ? "Chave copiada. Cole no seu autenticador." : "Usa outro autenticador? Toque para copiar a chave:"}
              <span className="mt-1 block break-all font-mono text-ink">{cadastro.chave}</span>
            </button>
            <label htmlFor="codigo-2fa" className="mb-2 block text-sm font-semibold text-ink">2. Digite os 6 números que apareceram</label>
            <input
              id="codigo-2fa"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              pattern="[0-9]{6}"
              maxLength={6}
              value={codigo}
              onChange={(e) => {
                const so = e.target.value.replace(/\D/g, "").slice(0, 6);
                setCodigo(so);
                if (so.length === 6 && so !== codigo) ligar(so);
              }}
              className="mb-3 h-14 w-full rounded-xl border border-slate-200 px-3 text-center text-2xl font-semibold tracking-[0.3em] text-ink"
            />
            <button type="submit" disabled={ocupado} className={PRINCIPAL}>{ocupado ? "Conferindo…" : "Ligar"}</button>
          </form>
        )}

        {tela === "ligou" && (
          <>
            <p className="mb-4 text-sm text-slate-600"><strong className="text-ink">Pronto, está ligada.</strong> Na próxima vez que entrar, o app pede a senha e o código.</p>
            <button type="button" onClick={fechar} className={PRINCIPAL}>Entendi</button>
          </>
        )}

        {tela === "ligada" && (
          <>
            <p className="mb-4 text-sm text-slate-600"><strong className="text-ink">Está ligada.</strong> Ao entrar, o app pede a senha e o código do seu celular. Trocou de celular? Desligue e ligue de novo.</p>
            <button type="button" onClick={() => setTela("desligar")} className={SECUNDARIO}>Desligar</button>
          </>
        )}

        {tela === "desligar" && (
          <>
            <p className="mb-4 text-sm text-slate-600">Desligar mesmo? Só a senha volta a bastar para entrar.</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setTela("ligada")} disabled={ocupado} className={SECUNDARIO}>Cancelar</button>
              <button type="button" onClick={desligar} disabled={ocupado} className={PRINCIPAL}>{ocupado ? "Desligando…" : "Sim, desligar"}</button>
            </div>
          </>
        )}

        {erro && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{erro}</p>}
      </Sheet>
    </>
  );
}

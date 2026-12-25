"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

// Pesado (metade da tela): vem depois que o formulário já apareceu.
const carregarSupabase = () => import("@/lib/supabase/client");

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  useEffect(() => {
    carregarSupabase().catch(() => null);
  }, []);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setCarregando(true);
    try {
      const { createSupabaseBrowserClient } = await carregarSupabase();
      const { error } = await createSupabaseBrowserClient().auth.signInWithPassword({ email, password: senha });
      if (error) {
        // Sem internet também cai aqui: não dizer que a senha está errada.
        setErro(error.status && error.status < 500 ? "E-mail ou senha inválidos." : "Não consegui falar com o servidor. Confira a internet e tente de novo.");
        return;
      }
      router.push("/hoje");
      router.refresh();
    } catch {
      setErro("Não consegui falar com o servidor. Confira a internet e tente de novo.");
    } finally {
      setCarregando(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <form
        onSubmit={entrar}
        className="w-full max-w-sm rounded-xl2 bg-white p-8 shadow-sm ring-1 ring-slate-200"
      >
        <h1 className="mb-1 text-xl font-semibold tracking-tight text-ink">Social <span className="text-brand-600">Base</span></h1>
        <p className="mb-6 text-sm text-slate-500">Entre para gerenciar suas publicações.</p>

        <label className="mb-1 block text-sm font-medium text-slate-700">E-mail</label>
        <input
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mb-4 h-11 w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
        />

        <label className="mb-1 block text-sm font-medium text-slate-700">Senha</label>
        <input
          type="password"
          autoComplete="current-password"
          required
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          className="mb-4 h-11 w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
        />

        {erro && <p className="mb-4 text-sm text-red-600">{erro}</p>}

        <button
          type="submit"
          disabled={carregando}
          className="min-h-[48px] w-full rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
        >
          {carregando ? "Entrando..." : "Entrar"}
        </button>

        <p className="mt-4 text-xs text-slate-400">
          O usuário admin é criado direto no painel do Supabase (Authentication → Users → Add user).
        </p>
      </form>
    </main>
  );
}

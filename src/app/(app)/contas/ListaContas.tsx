"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { ContaPublica as Account } from "@/types/database";
import Avatar from "@/components/ui/Avatar";
import Pill from "@/components/ui/Pill";
import ProgressoDoDia, { type ResumoDoDia, type ResumoStoryEngine } from "@/components/conta/ProgressoDoDia";
import { IconeMaisSinal } from "@/components/ui/Icones";

export type { ResumoDoDia, ResumoStoryEngine };

// Intervalo do "recheck" automático do resumo do dia. Não é tempo real de
// verdade (o servidor não avisa o navegador na hora que publica) — é um
// polling simples: a cada 90s, se a aba estiver visível, busca os números
// atualizados. É pouquíssimo processamento (uma consulta leve) e cobre bem
// o caso de uso: deixar a tela aberta e ver os números subindo sozinhos ao
// longo do dia, sem precisar dar refresh manual.
const INTERVALO_RESUMO_MS = 90_000;

// Mesmo padrão de tratamento de erro usado no resto do app: evita travar
// silenciosamente se a sessão expirou ou o servidor respondeu algo inesperado.
async function chamarApi(input: string, init?: RequestInit) {
  let res: Response;
  try {
    res = await fetch(input, init);
  } catch {
    throw new Error("Sem conexão com o servidor. Verifique sua internet e tente de novo.");
  }

  if (res.status === 401 || res.redirected || res.url.includes("/login")) {
    throw new Error("Sua sessão expirou. Atualize a página e faça login de novo.");
  }

  let json: any = null;
  try {
    json = await res.json();
  } catch {
    throw new Error("O servidor respondeu de um jeito inesperado. Atualize a página e tente de novo.");
  }

  if (!res.ok) {
    throw new Error(json?.erro || "Ocorreu um erro. Tente novamente.");
  }

  return json;
}

export default function ListaContas({
  initialContas,
  diaHoje,
  resumoHoje,
  storyEngineHoje,
}: {
  initialContas: Account[];
  diaHoje: number;
  resumoHoje: Record<string, ResumoDoDia>;
  storyEngineHoje: Record<string, ResumoStoryEngine>;
}) {
  const contas = initialContas;
  const [diaAtual, setDiaAtual] = useState(diaHoje);
  const [resumoAtual, setResumoAtual] = useState<Record<string, ResumoDoDia>>(resumoHoje);
  const [storyEngineAtual, setStoryEngineAtual] = useState<Record<string, ResumoStoryEngine>>(storyEngineHoje);
  // Começa com as fotos que o servidor já mandou (guardadas no nosso Storage).
  const [avatares, setAvatares] = useState<Record<string, string | null>>(() =>
    Object.fromEntries(initialContas.map((c) => [c.id, c.avatar_url ?? null]))
  );

  // Ativas primeiro (em ordem alfabética), pausadas por último.
  const contasOrdenadas = [...contas].sort(
    (a, b) => Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name, "pt-BR")
  );

  // Recheck automático do resumo do dia, só enquanto a aba está visível — e já
  // busca de novo assim que a aba volta a ficar visível.
  useEffect(() => {
    let cancelado = false;

    async function buscarResumo() {
      if (document.visibilityState !== "visible") return;
      try {
        const json = await chamarApi("/api/contas/resumo-do-dia");
        if (cancelado) return;
        setResumoAtual(json.resumo);
        setStoryEngineAtual(json.storyEngineHoje);
        setDiaAtual(json.diaHoje);
      } catch {
        // Falha silenciosa: é só um recheck em segundo plano, tenta de novo no próximo ciclo.
      }
    }

    const intervalo = setInterval(buscarResumo, INTERVALO_RESUMO_MS);
    document.addEventListener("visibilitychange", buscarResumo);

    return () => {
      cancelado = true;
      clearInterval(intervalo);
      document.removeEventListener("visibilitychange", buscarResumo);
    };
  }, []);

  // Busca as fotos de perfil só depois que a tela já apareceu (cada uma exige
  // uma chamada à Graph API do Meta, que é lenta demais pra travar o primeiro
  // carregamento). Até chegar a resposta, cada card mostra a inicial do nome.
  useEffect(() => {
    let cancelado = false;

    // Só consulta se alguma conta ainda não tem a foto guardada, ou a cópia
    // tem mais de 30 dias. Com todas em dia, abrir a tela não faz nenhuma
    // chamada extra.
    const TRINTA_DIAS = 30 * 24 * 60 * 60 * 1000;
    const precisaAtualizar = initialContas.some(
      (c) =>
        !c.avatar_atualizado_em ||
        Date.now() - new Date(c.avatar_atualizado_em).getTime() > TRINTA_DIAS ||
        (!!c.avatar_url && !c.avatar_url.includes("/storage/v1/object/public/"))
    );
    if (!precisaAtualizar) return;

    chamarApi("/api/contas/avatares")
      .then((json) => {
        if (!cancelado) setAvatares(json.avatares);
      })
      .catch(() => {
        // Sem foto de perfil por enquanto não é um erro que precise avisar o usuário.
      });

    return () => {
      cancelado = true;
    };
  }, []);

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {contasOrdenadas.map((conta) => (
        <Link
          key={conta.id}
          href={`/contas/${conta.id}`}
          className={`group block rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 transition hover:ring-brand-300 ${conta.is_active ? "" : "opacity-70"}`}
        >
          <div className="flex items-center gap-3">
            <Avatar nome={conta.name} url={avatares[conta.id] ?? null} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-ink group-hover:text-brand-700">{conta.name}</p>
              <p className="truncate text-sm text-slate-500">{conta.ig_username ? `@${conta.ig_username}` : "Instagram conectado"}</p>
            </div>
            {conta.is_active ? <Pill tom="ok">Ativa</Pill> : <Pill tom="pausado">Pausada</Pill>}
          </div>
          <ProgressoDoDia
            resumo={resumoAtual[conta.id] ?? { total: 0, postados: 0, erros: 0 }}
            engine={storyEngineAtual[conta.id]}
            diaHoje={diaAtual}
            pausada={!conta.is_active}
          />
        </Link>
      ))}

      <a
        href="/api/accounts/connect"
        className="flex min-h-[7rem] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 p-5 text-slate-500 transition hover:border-brand-400 hover:text-brand-600"
      >
        <IconeMaisSinal className="mb-1 h-6 w-6" />
        <span className="text-sm font-semibold">Adicionar conta</span>
      </a>
    </div>
  );
}

"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Atualiza os dados da tela de tempos em tempos enquanto ela está visível
// (a cada 90 s, e ao voltar pra aba) — assim o dia vai se preenchendo sem
// precisar recarregar. Não grava nada: só pede ao servidor os dados de novo.
export default function AtualizaSozinho({ intervaloMs = 90_000 }: { intervaloMs?: number }) {
  const router = useRouter();

  useEffect(() => {
    function atualizar() {
      if (document.visibilityState === "visible") router.refresh();
    }
    const id = setInterval(atualizar, intervaloMs);
    document.addEventListener("visibilitychange", atualizar);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", atualizar);
    };
  }, [router, intervaloMs]);

  return null;
}

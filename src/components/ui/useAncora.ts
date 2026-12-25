"use client";

import { useEffect, useState } from "react";

// Rola até o item que está no endereço (ex.: #slot-123) e diz qual é, para a tela
// destacar. O :target do CSS não serve: a navegação do Next não o atualiza.
export function useAncora(): string | null {
  const [alvo, setAlvo] = useState<string | null>(null);
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;
    setAlvo(id);
    document.getElementById(id)?.scrollIntoView({ block: "center" });
  }, []);
  return alvo;
}

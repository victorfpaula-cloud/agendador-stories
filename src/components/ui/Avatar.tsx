"use client";

import { useState } from "react";
import { cx } from "./cx";

const CORES = ["bg-brand-600", "bg-violet-600", "bg-cyan-600", "bg-pink-600", "bg-emerald-600", "bg-amber-600"];

function corDoNome(nome: string): string {
  let h = 0;
  for (let i = 0; i < nome.length; i++) h = (h * 31 + nome.charCodeAt(i)) >>> 0;
  return CORES[h % CORES.length];
}

// Foto de perfil da conta; se não tiver (ou falhar ao carregar), mostra a inicial do nome.
export default function Avatar({
  nome,
  url,
  tamanho = "md",
  className,
}: {
  nome: string;
  url?: string | null;
  tamanho?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const [falhou, setFalhou] = useState(false);
  const dim = { xs: "h-6 w-6 text-[10px] rounded-lg", sm: "h-8 w-8 text-xs rounded-xl", md: "h-11 w-11 text-base rounded-2xl", lg: "h-14 w-14 text-xl rounded-2xl" }[tamanho];

  if (url && !falhou) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt={nome}
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        onError={() => setFalhou(true)}
        className={cx("shrink-0 object-cover ring-1 ring-slate-200", dim, className)}
      />
    );
  }
  return (
    <div className={cx("flex shrink-0 items-center justify-center font-semibold text-white", dim, corDoNome(nome), className)} aria-hidden="true">
      {nome.trim().charAt(0).toUpperCase() || "?"}
    </div>
  );
}

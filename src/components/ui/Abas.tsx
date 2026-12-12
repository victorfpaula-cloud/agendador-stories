"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./cx";

export type ItemDeAba = {
  href: string;
  rotulo: string;
  // Caminhos que também deixam a aba marcada (além do próprio href).
  tambem?: string[];
  // true = só marca quando o endereço é exatamente o href (ex.: o "Resumo").
  exata?: boolean;
};

function estaAtiva(pathname: string, item: ItemDeAba): boolean {
  if (item.exata) return pathname === item.href;
  return [item.href, ...(item.tambem ?? [])].some((h) => pathname === h || pathname.startsWith(h + "/"));
}

// Abas em forma de links: "segmentado" (barra cinza com a aba ativa branca) ou
// "chips" (pílulas roláveis, para sub-áreas).
export default function Abas({ itens, variante = "segmentado" }: { itens: ItemDeAba[]; variante?: "segmentado" | "chips" }) {
  const pathname = usePathname() ?? "";

  if (variante === "chips") {
    return (
      <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Sub-áreas">
        {itens.map((item) => {
          const ativa = estaAtiva(pathname, item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={ativa ? "page" : undefined}
              className={cx(
                "shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-sm font-semibold transition",
                ativa ? "border-ink bg-ink text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
              )}
            >
              {item.rotulo}
            </Link>
          );
        })}
      </nav>
    );
  }

  return (
    <nav className="flex gap-0.5 rounded-2xl bg-slate-200/70 p-1" aria-label="Áreas da conta">
      {itens.map((item) => {
        const ativa = estaAtiva(pathname, item);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={ativa ? "page" : undefined}
            className={cx(
              "flex-1 rounded-xl px-2 py-2 text-center text-sm font-semibold transition",
              ativa ? "bg-white text-ink shadow-sm" : "text-slate-500 hover:text-slate-700"
            )}
          >
            {item.rotulo}
          </Link>
        );
      })}
    </nav>
  );
}

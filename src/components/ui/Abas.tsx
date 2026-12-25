"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./cx";

export type ItemDeAba = {
  href: string;
  rotulo: string;
  // Versão curta para o celular (os chips precisam caber todos na tela).
  curto?: string;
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
      <nav className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:gap-2 [&::-webkit-scrollbar]:hidden" aria-label="Sub-áreas">
        {itens.map((item) => {
          const ativa = estaAtiva(pathname, item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={ativa ? "page" : undefined}
              aria-label={item.rotulo}
              className={cx(
                "flex min-h-[44px] flex-auto items-center justify-center whitespace-nowrap rounded-full border px-2.5 text-[13px] font-semibold transition sm:flex-none sm:px-4 sm:text-sm",
                ativa ? "border-ink bg-ink text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
              )}
            >
              {item.curto ? (
                <>
                  <span className="sm:hidden">{item.curto}</span>
                  <span className="hidden sm:inline">{item.rotulo}</span>
                </>
              ) : (
                item.rotulo
              )}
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
              "flex min-h-[44px] flex-1 items-center justify-center rounded-xl px-2 text-sm font-semibold transition",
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

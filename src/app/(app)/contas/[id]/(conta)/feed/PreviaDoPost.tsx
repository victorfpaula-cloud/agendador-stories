"use client";

import { useState } from "react";
import Avatar from "@/components/ui/Avatar";
import { IconeSetaDireita, IconeSetaEsquerda } from "@/components/ui/Icones";
import { cx } from "@/components/ui/cx";
import type { Midias } from "./midias";

// "Ver prévia": como o post vai ficar no Instagram, já com a legenda. Mostra um arquivo
// por vez (dez fotos inteiras juntas derrubam o Safari do iPhone), com o mesmo corte que
// o app faz antes de publicar: carrossel sai todo em 4:5; foto sozinha só é cortada se
// for mais em pé que isso; Reels vai em pé, de tela cheia.
const MAIS_EM_PE = 4 / 5;
const MAIS_LARGA = 1.91;
const LEGENDA_CURTA = 125; // onde o Instagram corta e mostra "mais"

type Props = { midias: Midias; conta: { name: string; ig_username: string | null } | undefined; legenda: string };

export default function PreviaDoPost(props: Props) {
  const [aberta, setAberta] = useState(false);
  if (props.midias.itens.length === 0) return null;
  return (
    <div>
      <button type="button" onClick={() => setAberta((a) => !a)} aria-expanded={aberta} className="min-h-[44px] w-full rounded-xl border border-slate-200 px-4 text-sm font-semibold text-brand-700 hover:bg-brand-50">
        {aberta ? "Esconder prévia" : "Ver prévia"}
      </button>
      {aberta && <Previa {...props} />}
    </div>
  );
}

function Previa({ midias, conta, legenda }: Props) {
  const { itens, indice } = midias;
  const [proporcoes, setProporcoes] = useState<Record<string, number>>({});
  const [inteira, setInteira] = useState(false);
  const item = itens[indice];

  const usuario = conta?.ig_username ?? conta?.name.trim() ?? "sua conta";
  const carrossel = itens.length > 1;
  const reels = !carrossel && item.video;
  const proporcao = carrossel ? MAIS_EM_PE : reels ? 9 / 16 : Math.min(MAIS_LARGA, Math.max(MAIS_EM_PE, proporcoes[item.chave] ?? MAIS_EM_PE));
  const letras = Array.from(legenda.trim());
  const cortada = !inteira && letras.length > LEGENDA_CURTA;
  const seta = "absolute top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-ink shadow";

  return (
    <div className="mt-2 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <Avatar nome={usuario} tamanho="sm" />
        <span className="min-w-0 truncate text-sm font-semibold text-ink">{usuario}</span>
      </div>
      <div className={cx("relative mx-auto bg-slate-100", reels && "max-w-[16rem]")} style={{ aspectRatio: proporcao }}>
        {item.url === null ? (
          <p className="flex h-full items-center justify-center px-6 text-center text-sm text-slate-500">O arquivo deste post não está mais guardado.</p>
        ) : item.video ? (
          <video key={item.chave} src={item.url} poster={item.mini ?? undefined} controls playsInline preload="metadata" className="h-full w-full object-cover" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={item.chave}
            src={item.url}
            alt=""
            onLoad={(e) => {
              const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
              if (w && h) setProporcoes((atual) => ({ ...atual, [item.chave]: w / h }));
            }}
            className="h-full w-full object-cover"
          />
        )}
        {carrossel && (
          <>
            <span className="absolute right-2 top-2 rounded-full bg-ink/70 px-2 py-0.5 text-xs font-medium tabular-nums text-white">
              {indice + 1}/{itens.length}
            </span>
            {indice > 0 && (
              <button type="button" aria-label="Item anterior" onClick={() => midias.escolher(itens[indice - 1].chave)} className={cx(seta, "left-2")}>
                <IconeSetaEsquerda className="h-5 w-5" />
              </button>
            )}
            {indice < itens.length - 1 && (
              <button type="button" aria-label="Próximo item" onClick={() => midias.escolher(itens[indice + 1].chave)} className={cx(seta, "right-2")}>
                <IconeSetaDireita className="h-5 w-5" />
              </button>
            )}
          </>
        )}
      </div>
      {letras.length > 0 && (
        <p className="whitespace-pre-wrap break-words px-3 pb-1 pt-2.5 text-sm text-slate-800">
          <strong className="font-semibold text-ink">{usuario}</strong> {cortada ? `${letras.slice(0, LEGENDA_CURTA).join("").trimEnd()}… ` : letras.join("")}
          {cortada && (
            <button type="button" onClick={() => setInteira(true)} data-toque-livre className="text-slate-500">
              mais
            </button>
          )}
        </p>
      )}
      <p className="px-3 pb-3 pt-1 text-xs text-slate-400">Prévia aproximada{reels ? ". O Reels ocupa a tela toda no Instagram" : ""}.</p>
    </div>
  );
}

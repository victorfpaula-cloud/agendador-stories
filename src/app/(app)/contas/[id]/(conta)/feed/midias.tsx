"use client";

import { useEffect, useRef, useState } from "react";
import { IconeFoto, IconeMaisSinal, IconeSetaDireita, IconeSetaEsquerda } from "@/components/ui/Icones";
import { cx } from "@/components/ui/cx";
import { prepararImagem } from "@/lib/imagemCliente";
import { gerarThumbnail } from "@/lib/thumbnail";
import { enviarMidiaDireto } from "@/lib/uploadDireto";

// As fotos e vídeos de um post, no Novo post e na edição: escolher, mudar a ordem,
// trocar e tirar. Na tela só aparecem miniaturas pequenas; o arquivo grande abre um
// por vez, na prévia (dez fotos inteiras juntas derrubam o Safari do iPhone).
const MAX_MIDIAS = 10;

export type ItemDeMidia = {
  chave: string;
  id?: string; // já está no post (edição)
  arquivo?: File; // escolhido agora
  url: string | null; // arquivo inteiro, para a prévia
  mini: string | null | undefined; // undefined = ainda gerando; null = o aparelho não abriu
  video: boolean;
};

export type Midias = ReturnType<typeof useMidias>;

export function useMidias(iniciais: ItemDeMidia[] = []) {
  const [itens, setItens] = useState<ItemDeMidia[]>(iniciais);
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const contador = useRef(0);
  const abertas = useRef<string[]>([]);
  useEffect(() => {
    const lista = abertas.current;
    return () => lista.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const indice = Math.max(0, itens.findIndex((i) => i.chave === escolhida));

  // `noLugarDe`: troca aquele item; sem isso, entra no fim da fila.
  async function acrescentar(arquivos: File[], noLugarDe?: string) {
    const validos = arquivos.filter((a) => a.type.startsWith("image/") || a.type.startsWith("video/"));
    const vagas = noLugarDe ? 1 : MAX_MIDIAS - itens.length;
    const novos = validos.slice(0, vagas).map((arquivo): ItemDeMidia & { arquivo: File } => {
      const url = URL.createObjectURL(arquivo);
      abertas.current.push(url);
      return { chave: `novo-${++contador.current}`, arquivo, url, mini: undefined, video: arquivo.type.startsWith("video/") };
    });
    setAviso(
      validos.length < arquivos.length
        ? "Só entram fotos e vídeos: o resto ficou de fora."
        : validos.length > vagas
          ? `O carrossel aceita até ${MAX_MIDIAS} arquivos: os que passaram ficaram de fora.`
          : null
    );
    if (novos.length === 0) return;
    setItens((atual) => (noLugarDe ? atual.flatMap((i) => (i.chave === noLugarDe ? novos : [i])) : [...atual, ...novos]));
    setEscolhida(novos[0].chave);
    for (const novo of novos) {
      const mini = await miniaturaDe(novo.arquivo);
      setItens((atual) => atual.map((i) => (i.chave === novo.chave ? { ...i, mini } : i)));
    }
  }

  function mover(passo: 1 | -1) {
    const destino = indice + passo;
    if (destino < 0 || destino >= itens.length) return;
    setEscolhida(itens[indice].chave);
    setItens((atual) => {
      const nova = [...atual];
      [nova[indice], nova[destino]] = [nova[destino], nova[indice]];
      return nova;
    });
  }

  function tirar() {
    const resto = itens.filter((_, i) => i !== indice);
    setItens((atual) => atual.filter((i) => i.chave !== itens[indice].chave));
    setEscolhida(resto[Math.min(indice, resto.length - 1)]?.chave ?? null);
    setAviso(null);
  }

  function limpar() {
    abertas.current.splice(0).forEach((u) => URL.revokeObjectURL(u));
    setItens([]);
    setEscolhida(null);
    setAviso(null);
  }

  return { itens, indice, aviso, escolher: setEscolhida, acrescentar, mover, tirar, limpar };
}

// Com limite de tempo: o Safari às vezes nunca responde a um vídeo.
function miniaturaDe(arquivo: File): Promise<string | null> {
  return Promise.race([gerarThumbnail(arquivo), new Promise<null>((r) => setTimeout(() => r(null), 10_000))]);
}

// Sobe os arquivos novos, um por vez e na ordem, e devolve a lista que a API espera
// em `media`. O que já estava no post vai só com o id.
export async function enviarMidias(itens: ItemDeMidia[], aoAvancar: (texto: string) => void) {
  const novos = itens.filter((i) => i.arquivo).length;
  const media: ({ id: string } | { url: string; path: string; mediaType: string; thumbnailDataUrl: string | null })[] = [];
  let n = 0;
  for (const item of itens) {
    if (!item.arquivo) {
      media.push({ id: item.id! });
      continue;
    }
    aoAvancar(novos > 1 ? `Enviando arquivo ${++n} de ${novos}…` : "Enviando mídia…");
    const arquivoFinal = await prepararImagem(item.arquivo);
    const enviada = await enviarMidiaDireto(arquivoFinal, { bucket: "feed-media", pasta: "manual" });
    media.push({ ...enviada, thumbnailDataUrl: item.mini ?? (await miniaturaDe(arquivoFinal)) });
  }
  return media;
}

// Mesma regra do servidor: 1 vídeo vira Reels, 1 foto vira post, 2 ou mais viram carrossel.
export function tipoDetectado(itens: ItemDeMidia[]): string {
  if (itens.length > 1) return `Carrossel (${itens.length} itens)`;
  return itens[0]?.video ? "Reels" : "Post no feed";
}

function SeletorDeArquivo({ varios, desabilitado, onEscolher, className, children }: { varios: boolean; desabilitado: boolean; onEscolher: (arquivos: File[]) => void; className: string; children: React.ReactNode }) {
  return (
    <label className={cx("cursor-pointer focus-within:ring-2 focus-within:ring-brand-500", desabilitado && "pointer-events-none opacity-60", className)}>
      {children}
      <input
        type="file"
        accept="image/*,video/*"
        multiple={varios}
        disabled={desabilitado}
        className="sr-only"
        onChange={(e) => {
          const arquivos = Array.from(e.target.files ?? []);
          e.target.value = ""; // deixa escolher o mesmo arquivo outra vez
          if (arquivos.length > 0) onEscolher(arquivos);
        }}
      />
    </label>
  );
}

const BOTAO = "inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium hover:bg-slate-50 disabled:opacity-40";

export function EscolherMidias({ midias, desabilitado }: { midias: Midias; desabilitado: boolean }) {
  const { itens, indice } = midias;
  const atual = itens[indice];

  if (itens.length === 0) {
    return (
      <div>
        <span className="mb-1 block text-xs font-medium text-slate-500">Fotos ou vídeo</span>
        <SeletorDeArquivo
          varios
          desabilitado={desabilitado}
          onEscolher={(a) => midias.acrescentar(a)}
          className="flex min-h-[112px] flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-brand-300 bg-brand-50 px-4 text-center hover:bg-brand-100"
        >
          <IconeFoto className="h-6 w-6 text-brand-600" />
          <span className="text-sm font-semibold text-brand-700">Escolher fotos ou vídeo</span>
          <span className="text-xs text-slate-500">1 vídeo vira Reels, 1 foto vira post, 2 ou mais viram carrossel</span>
        </SeletorDeArquivo>
        {midias.aviso && <p className="mt-1.5 text-xs text-amber-700">{midias.aviso}</p>}
      </div>
    );
  }

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500">Fotos ou vídeo</span>
        <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700">{tipoDetectado(itens)}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {itens.map((item, i) => (
          <button
            key={item.chave}
            type="button"
            onClick={() => midias.escolher(item.chave)}
            aria-pressed={i === indice}
            aria-label={`${item.video ? "Vídeo" : "Foto"} ${i + 1} de ${itens.length}`}
            className={cx("relative h-20 w-16 overflow-hidden rounded-xl bg-slate-100", i === indice ? "ring-2 ring-brand-600 ring-offset-2" : "ring-1 ring-slate-200")}
          >
            {item.mini ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.mini} alt="" decoding="async" className="h-full w-full object-cover" />
            ) : (
              <span className={cx("flex h-full w-full items-center justify-center text-slate-400", item.mini === undefined && "animate-pulse bg-slate-200")}>
                <IconeFoto className="h-5 w-5" />
              </span>
            )}
            {itens.length > 1 && (
              <span className="absolute left-1 top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-ink/75 px-1 text-[11px] font-semibold tabular-nums text-white">{i + 1}</span>
            )}
            {item.video && <span className="absolute bottom-1 left-1 rounded bg-ink/75 px-1 text-[10px] font-medium text-white">Vídeo</span>}
          </button>
        ))}
        {itens.length < MAX_MIDIAS && (
          <SeletorDeArquivo
            varios
            desabilitado={desabilitado}
            onEscolher={(a) => midias.acrescentar(a)}
            className="flex h-20 w-16 flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 text-slate-500 hover:bg-slate-50"
          >
            <IconeMaisSinal className="h-5 w-5" />
            <span className="text-[11px] font-medium">Mais</span>
          </SeletorDeArquivo>
        )}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {itens.length > 1 && (
          <>
            <button type="button" onClick={() => midias.mover(-1)} disabled={desabilitado || indice === 0} aria-label="Mover para antes" className={cx(BOTAO, "w-11 px-0 text-slate-700")}>
              <IconeSetaEsquerda className="h-5 w-5" />
            </button>
            <button type="button" onClick={() => midias.mover(1)} disabled={desabilitado || indice === itens.length - 1} aria-label="Mover para depois" className={cx(BOTAO, "w-11 px-0 text-slate-700")}>
              <IconeSetaDireita className="h-5 w-5" />
            </button>
          </>
        )}
        <SeletorDeArquivo varios={false} desabilitado={desabilitado} onEscolher={(a) => midias.acrescentar(a, atual.chave)} className={cx(BOTAO, "text-slate-700")}>
          Trocar
        </SeletorDeArquivo>
        <button type="button" onClick={midias.tirar} disabled={desabilitado} className={cx(BOTAO, "text-red-600")}>
          Tirar
        </button>
        {itens.length > 1 && <span className="text-xs text-slate-500">{indice + 1} de {itens.length}</span>}
      </div>
      {atual.mini === null && (
        <p className="mt-1.5 text-xs text-amber-700">
          {atual.video ? "Não consegui abrir este vídeo aqui para mostrar a imagem dele." : "Não consegui abrir esta foto aqui. Se for HEIC, salve como JPG: o Instagram pode recusar."}
        </p>
      )}
      {midias.aviso && <p className="mt-1.5 text-xs text-amber-700">{midias.aviso}</p>}
    </div>
  );
}

import { cx } from "./cx";
import { IconeStoryEngine } from "./Icones";

// Quadradinho com a arte (sempre a miniatura, nunca o arquivo original: ver
// lib/miniatura.ts). Sem endereço = a arte ainda vai ser escolhida pelo Story Engine.
// O tamanho vem de fora, em `className`.
export default function Miniatura({ url, video, className }: { url: string | null | undefined; video?: boolean; className?: string }) {
  if (!url) {
    return (
      <span title="A arte ainda vai ser escolhida" className={cx("flex shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-400", className)}>
        <IconeStoryEngine className="h-5 w-5" />
      </span>
    );
  }
  return (
    <span className={cx("relative block shrink-0 overflow-hidden rounded-lg bg-slate-100", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
      {video && (
        <span className="absolute bottom-1 left-1 flex h-4 w-4 items-center justify-center rounded-full bg-ink/70 text-white">
          <svg viewBox="0 0 10 10" className="h-2 w-2" fill="currentColor" aria-hidden="true">
            <path d="M2.5 1.5v7l6-3.5z" />
          </svg>
        </span>
      )}
    </span>
  );
}

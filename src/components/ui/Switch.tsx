"use client";

import { cx } from "./cx";

// Interruptor acessível (liga/desliga). Quem usa controla o estado.
export default function Switch({
  ligado,
  onChange,
  desabilitado,
  rotulo,
}: {
  ligado: boolean;
  onChange: (valor: boolean) => void;
  desabilitado?: boolean;
  rotulo: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligado}
      aria-label={rotulo}
      disabled={desabilitado}
      onClick={() => onChange(!ligado)}
      className={cx(
        // O after invisível estica a área do toque para 44 px sem mudar o desenho.
        "relative h-7 w-12 shrink-0 rounded-full transition-colors after:absolute after:-inset-x-1 after:-inset-y-2 after:content-[''] disabled:opacity-60",
        ligado ? "bg-green-500" : "bg-slate-300"
      )}
    >
      <span
        aria-hidden="true"
        className={cx(
          "absolute left-[3px] top-[3px] h-[22px] w-[22px] rounded-full bg-white shadow transition-transform",
          ligado && "translate-x-5"
        )}
      />
    </button>
  );
}

// Ícones de traço (24x24), todos no mesmo estilo. Usados na navegação e nos cartões.
type Props = { className?: string };

function Base({ className, children }: Props & { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {children}
    </svg>
  );
}

export const IconeHoje = (p: Props) => (
  <Base {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v2M12 19v2M5 12H3M21 12h-2M6.3 6.3 4.9 4.9M19.1 19.1l-1.4-1.4M17.7 6.3l1.4-1.4M4.9 19.1l1.4-1.4" />
  </Base>
);
export const IconeContas = (p: Props) => (
  <Base {...p}>
    <rect x="3" y="4" width="18" height="16" rx="4" />
    <circle cx="9" cy="11" r="2.4" />
    <path d="M5.5 17c.6-1.9 2-2.8 3.5-2.8s2.9.9 3.5 2.8M15 9.5h3M15 13h3" />
  </Base>
);
export const IconeCalendario = (p: Props) => (
  <Base {...p}>
    <rect x="3.5" y="5" width="17" height="15.5" rx="3.5" />
    <path d="M8 3v4M16 3v4M3.5 10h17" />
  </Base>
);
export const IconeResultados = (p: Props) => (
  <Base {...p}>
    <path d="M4 20h16" />
    <rect x="5.5" y="11" width="3.2" height="6.5" rx="1" />
    <rect x="10.4" y="6" width="3.2" height="11.5" rx="1" />
    <rect x="15.3" y="9" width="3.2" height="8.5" rx="1" />
  </Base>
);
export const IconeMais = (p: Props) => (
  <Base {...p}>
    <circle cx="5.5" cy="12" r="1.5" />
    <circle cx="12" cy="12" r="1.5" />
    <circle cx="18.5" cy="12" r="1.5" />
  </Base>
);
export const IconeMaisSinal = (p: Props) => (
  <Base {...p}>
    <path d="M12 5v14M5 12h14" />
  </Base>
);
export const IconeSair = (p: Props) => (
  <Base {...p}>
    <path d="M10 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20H10M15 8l4 4-4 4M19 12H9" />
  </Base>
);
export const IconeSetaDireita = (p: Props) => (
  <Base {...p}>
    <path d="M9 5l7 7-7 7" />
  </Base>
);
export const IconeSetaEsquerda = (p: Props) => (
  <Base {...p}>
    <path d="M15 5l-7 7 7 7" />
  </Base>
);
export const IconeFoto = (p: Props) => (
  <Base {...p}>
    <rect x="3" y="4" width="18" height="16" rx="3.5" />
    <circle cx="9" cy="10" r="1.8" />
    <path d="M4 18l5-5 4 4 3-3 4 4" />
  </Base>
);
export const IconeRelatorio = (p: Props) => (
  <Base {...p}>
    <path d="M4 20V10M10 20V4M16 20v-7M21 20H3" />
  </Base>
);
export const IconeLink = (p: Props) => (
  <Base {...p}>
    <path d="M10 14a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1-1" />
  </Base>
);
export const IconeStoryEngine = (p: Props) => (
  <Base {...p}>
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </Base>
);
export const IconeLixeira = (p: Props) => (
  <Base {...p}>
    <path d="M4.5 7h15M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7M6.5 7l.8 11.2A2 2 0 0 0 9.3 20h5.4a2 2 0 0 0 2-1.8L17.5 7M10.5 11v5M13.5 11v5" />
  </Base>
);
export const IconeSetaBaixo = (p: Props) => (
  <Base {...p}>
    <path d="M5 9l7 7 7-7" />
  </Base>
);
export const IconeLapis = (p: Props) => (
  <Base {...p}>
    <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />
  </Base>
);

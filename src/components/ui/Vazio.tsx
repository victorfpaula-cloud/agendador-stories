// Estado vazio: o que aparecerá aqui e o que fazer.
export default function Vazio({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white/60 p-8 text-center text-sm text-slate-500">
      {children}
    </div>
  );
}

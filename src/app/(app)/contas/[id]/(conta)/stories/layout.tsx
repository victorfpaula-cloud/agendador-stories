import Abas from "@/components/ui/Abas";

// Sub-áreas de Stories: Story Engine, Semana fixa, Datas especiais e Clima.
export default function LayoutStories({ children, params }: { children: React.ReactNode; params: { id: string } }) {
  const base = `/contas/${params.id}/stories`;
  return (
    <div className="space-y-4">
      <Abas
        variante="chips"
        itens={[
          { href: `${base}/engine`, rotulo: "Story Engine" },
          { href: `${base}/semana`, rotulo: "Semana fixa" },
          { href: `${base}/datas`, rotulo: "Datas especiais", curto: "Datas" },
          { href: `${base}/clima`, rotulo: "Clima" },
        ]}
      />
      {children}
    </div>
  );
}

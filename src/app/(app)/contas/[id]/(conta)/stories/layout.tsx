import Abas from "@/components/ui/Abas";

// Sub-áreas de Stories: Story Engine, Semana fixa, Datas especiais e Clima.
export default async function LayoutStories(props: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const params = await props.params;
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
      {props.children}
    </div>
  );
}

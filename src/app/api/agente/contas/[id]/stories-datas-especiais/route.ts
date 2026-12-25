import { responderLeitura } from "@/lib/agente/rota";
import { verStoriesDatasEspeciais } from "@/lib/agente/consultas";

export const dynamic = "force-dynamic";
export const GET = async (req: Request, props: { params: Promise<{ id: string }> }) => {
  const params = await props.params;
  return responderLeitura(req, (a) => verStoriesDatasEspeciais(a, params.id));
};

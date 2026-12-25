import { responderLeitura } from "@/lib/agente/rota";
import { verFeedRecente } from "@/lib/agente/consultas";

export const dynamic = "force-dynamic";
export const GET = async (req: Request, props: { params: Promise<{ id: string }> }) => {
  const params = await props.params;
  const limite = Number(new URL(req.url).searchParams.get("limite")) || undefined;
  return responderLeitura(req, (a) => verFeedRecente(a, params.id, limite));
};

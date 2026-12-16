import { responderLeitura } from "@/lib/agente/rota";
import { verDia } from "@/lib/agente/consultas";

export const dynamic = "force-dynamic";
export const GET = (req: Request) => {
  const q = new URL(req.url).searchParams;
  return responderLeitura(req, (a) => verDia(a, { dia: q.get("dia") ?? undefined, contaId: q.get("conta_id") ?? undefined }));
};

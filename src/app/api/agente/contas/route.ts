import { responderLeitura } from "@/lib/agente/rota";
import { listarContas } from "@/lib/agente/consultas";

export const dynamic = "force-dynamic";
export const GET = (req: Request) => responderLeitura(req, (a) => listarContas(a));

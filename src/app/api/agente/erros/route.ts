import { responderLeitura } from "@/lib/agente/rota";
import { verErros } from "@/lib/agente/consultas";

export const dynamic = "force-dynamic";
export const GET = (req: Request) => responderLeitura(req, (a) => verErros(a));

import { redirect } from "next/navigation";

// Endereço antigo (Publicações): agora é Feed.
export default function PublicacoesAntigo({ params }: { params: { id: string } }) {
  redirect(`/contas/${params.id}/feed`);
}

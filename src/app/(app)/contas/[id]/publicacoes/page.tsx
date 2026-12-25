import { redirect } from "next/navigation";

// Endereço antigo (Publicações): agora é Feed.
export default async function PublicacoesAntigo(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  redirect(`/contas/${params.id}/feed`);
}

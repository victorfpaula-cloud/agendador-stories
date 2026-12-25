import { redirect } from "next/navigation";

// Endereço antigo (AutoFeed): agora é Feed > Drive automático.
export default async function AutoFeedAntigo(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  redirect(`/contas/${params.id}/feed/drive`);
}

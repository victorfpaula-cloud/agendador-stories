import { redirect } from "next/navigation";

// Endereço antigo (AutoFeed): agora é Feed > Drive automático.
export default function AutoFeedAntigo({ params }: { params: { id: string } }) {
  redirect(`/contas/${params.id}/feed/drive`);
}

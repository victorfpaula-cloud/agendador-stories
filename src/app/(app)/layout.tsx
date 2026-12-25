import { createAdminClient } from "@/lib/supabase/admin";
import AppShell from "@/components/shell/AppShell";
import type { ContaDoMenu } from "@/components/shell/ContextoContas";

// Casca de todas as telas logadas (menu + barra inferior). O login fica fora.
// Só lê o necessário pro botão "+" e pra troca de conta (id, nome, @, ativa, foto) — nunca o token.
export const dynamic = "force-dynamic";

export default async function LayoutDoApp({ children }: { children: React.ReactNode }) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("accounts")
    .select("id, name, ig_username, is_active, avatar_url")
    .order("name", { ascending: true });

  return <AppShell contas={(data ?? []) as ContaDoMenu[]}>{children}</AppShell>;
}

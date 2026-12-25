// Quem pode entrar. Só para o servidor (middleware e rotas): importar isto numa tela
// mandaria o e-mail para o navegador.
//
// O projeto do Supabase é compartilhado com outros apps (existe, por
// exemplo, um usuário revisor do ShoppingHub), então estar logado não basta
// — só entra quem está nessa lista. ADMIN_EMAILS (separado por vírgula) na
// Vercel troca a lista; sem ela vale o padrão abaixo.
export function emailsPermitidos(): string[] {
  const lista = process.env.ADMIN_EMAILS ? process.env.ADMIN_EMAILS.split(",") : ["victorfpaula@gmail.com"];
  return lista.map((e) => e.trim().toLowerCase()).filter(Boolean);
}

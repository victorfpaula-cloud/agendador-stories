// Envio de e-mail via Resend (REST API pura, sem SDK — mesmo estilo já
// usado no projeto pra falar com o Meta e o Google Drive, ver meta.ts e
// drive.ts). Usado só pra avisar quando uma publicação (Story ou Feed)
// falha, pra dar tempo de publicar manualmente.
//
// Nunca lança erro: se as variáveis de ambiente não estiverem configuradas
// (RESEND_API_KEY / ALERT_EMAIL), ou o envio falhar por qualquer motivo,
// quem chama segue normalmente — um aviso que não chegou nunca pode ser
// motivo pra travar ou confundir o status de uma publicação real.
const RESEND_API_URL = "https://api.resend.com/emails";

export async function enviarEmail({
  assunto,
  corpo,
  html,
  anexos,
  chaveUnica,
}: {
  assunto: string;
  corpo: string;
  html?: string;
  // conteudo em base64 (ver relatório mensal, um PDF por conta)
  anexos?: { nome: string; conteudo: string }[];
  // Dois pedidos com a mesma chave em 24 h viram um e-mail só (quem garante é o Resend).
  chaveUnica?: string;
}) {
  const apiKey = process.env.RESEND_API_KEY;
  const destinatario = process.env.ALERT_EMAIL;

  if (!apiKey || !destinatario) return false;

  try {
    const res = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(chaveUnica ? { "Idempotency-Key": chaveUnica } : {}),
      },
      body: JSON.stringify({
        // Remetente padrão do Resend — funciona sem precisar configurar
        // domínio próprio nenhum, é suficiente pra mandar um aviso pra você
        // mesmo.
        from: "Agendador de Stories <onboarding@resend.dev>",
        to: [destinatario],
        subject: assunto,
        text: corpo,
        ...(html ? { html } : {}),
        ...(anexos && anexos.length > 0 ? { attachments: anexos.map((a) => ({ filename: a.nome, content: a.conteudo })) } : {}),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    return res.ok;
  } catch {
    // Ignorado de propósito — ver comentário no topo do arquivo. Quem quiser
    // saber se chegou (ex: relatório manual) olha o boolean devolvido.
    return false;
  }
}

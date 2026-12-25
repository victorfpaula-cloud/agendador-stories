// Extrai o texto de um PDF — usado pelo sub-módulo do Drive (passo 7) pra
// pegar a legenda do post automático do dia. Victor confirmou que os PDFs
// da pasta do dia são digitais (tipo texto do Word, não foto/scan de
// papel), então um leitor de PDF padrão já entrega o texto certinho
// (incluindo acentuação), sem precisar de OCR.
export async function extrairTextoPdf(buffer: Buffer): Promise<string> {
  // Import dinâmico: só carrega a biblioteca quando essa função roda de
  // verdade (dentro do cron), nunca no momento em que o Next.js empacota o
  // projeto pra build.
  const pdfParse = (await import("pdf-parse")).default;
  // Uma cópia só dele: este leitor se perde quando o PDF divide a memória com outros dados, o que
  // o Node 24 faz com quase todo arquivo menor que 32 KB (dava erro e a legenda saía vazia).
  const resultado = await pdfParse(new Uint8Array(buffer));
  return (resultado.text || "").trim();
}

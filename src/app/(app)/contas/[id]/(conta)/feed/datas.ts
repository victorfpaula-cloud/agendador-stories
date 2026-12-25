// Datas do Feed, sempre no fuso de São Paulo: é o que o motor usa para decidir o que
// já está na hora.
export function formatarDataHora(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

// "2026-08-29T17:00:00.000Z" -> "2026-08-29T14:00", o formato do CampoDataHora.
export function paraCampoDataHora(iso: string): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

// Caminho de volta: o que está no campo é sempre horário de São Paulo, mesmo
// se o aparelho estiver em outro fuso.
export function deCampoDataHora(valor: string): Date {
  return new Date(`${valor}:00-03:00`);
}

// Confere o "quando" dos formulários. Devolve o erro para mostrar, ou nulo.
export function erroDoHorario(dataHora: string, publicarAgora: boolean): string | null {
  if (publicarAgora) return null;
  if (!dataHora) return "Escolha a data e o horário, ou ligue \"Publicar agora\".";
  const quando = deCampoDataHora(dataHora).getTime();
  return Number.isNaN(quando) || quando <= Date.now() ? "A data/horário do agendamento precisa ser no futuro." : null;
}

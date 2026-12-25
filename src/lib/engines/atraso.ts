// Limite de atraso dos motores. Se tudo ficar parado e voltar horas depois, o que
// passou muito do horário não sai fora de hora: vira erro, com a arte guardada, e a
// pessoa decide se ainda quer publicar.
export const TOLERANCIA_ATRASO_MS = 2 * 60 * 60 * 1000;
export const MENSAGEM_ATRASO = "Passou mais de 2 horas do horário — não foi publicado fora de hora.";

export const passouDoHorario = (agendadoPara: string) => Date.now() - new Date(agendadoPara).getTime() > TOLERANCIA_ATRASO_MS;

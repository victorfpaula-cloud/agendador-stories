// A função da Vercel morre aos 300s. Em vez de começar um item que pode ser
// cortado no meio, o motor para de pegar itens novos: o que sobrou continua na
// fila e sai na próxima rodada, 5 min depois.
export const PARAR_STORIES_MS = 150_000; // um Story espera no máximo ~2 min
export const PARAR_FEED_MS = 90_000; // um Reels espera até 3 min

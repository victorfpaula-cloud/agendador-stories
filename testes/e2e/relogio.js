'use strict';
// Adianta o relógio de um processo Node (E2E_ADIANTA_MS), para rodar os testes como se fosse outra hora do dia.
// Quem calcula é o paralelo.sh (E2E_HORA=23:58): o banco falso, o app e os testes precisam andar juntos.
const adianta = Number(process.env.E2E_ADIANTA_MS || 0);
if (adianta) {
  const Real = Date;
  globalThis.Date = new Proxy(Real, {
    construct: (t, args, novo) => Reflect.construct(t, args.length ? args : [t.now() + adianta], novo),
    apply: (t) => new t(t.now() + adianta).toString(),
    get: (t, chave) => (chave === 'now' ? () => t.now() + adianta : Reflect.get(t, chave)),
  });
}

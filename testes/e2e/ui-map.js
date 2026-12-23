'use strict';
// ============================================================================================================================
//  UI MAP — the ONLY place where the UI suite knows about routes, visible labels and locators.
//  When the UI is redesigned: edit this file (routes + texts + locators), then re-run `node run.js <url> --suite ui`.
//  Every flow in suites/ui.js goes through `loc.*` / `texts.*` / `routes.*` — no selectors live anywhere else.
//  Locators are functions of (page | parent-locator, ...args) returning Playwright locators.
// ============================================================================================================================

const re = (s) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

module.exports = {
  viewports: { mobile: { width: 390, height: 844 }, desktop: { width: 1280, height: 900 } },

  // --------------------------------------------------------------------------------------------------------------- routes
  routes: {
    login: '/login',
    contas: '/contas',
    conta: (id) => `/contas/${id}`,                       // weekly Stories grid + Agendamento Único
    publicacoes: (id) => `/contas/${id}/publicacoes`,    // feed / reels / carousel scheduling
    autofeed: (id) => `/contas/${id}/publicacoes/drive`, // AutoFeed (Drive) config
    storyEngine: (id) => `/contas/${id}/stories-ciclo`,  // categories, horarios, gallery + Story Weather
    relatorio: (id, mes, feed = 1) => `/contas/${id}/relatorio${mes ? `?mes=${mes}&feed=${feed}` : ''}`,
    conectar: '/contas/conectar',
    conectarInvalid: '/contas/conectar?pid=00000000-0000-4000-8000-000000000000',
  },

  // --------------------------------------------------------------------------------------------------------------- smoke pages
  // key -> { route(acc), expect(acc) -> list of strings/regexes that must be visible, auth: false for public pages }
  // acc = { id, name, ig, active }
  smoke: [
    { key: 'login', auth: false, route: () => '/login', expect: () => ['Agendador de Stories', 'Entrar', 'E-mail', 'Senha'], once: true },
    { key: 'contas', route: () => '/contas', once: true, expect: (acc, all) => ['Suas contas', 'Adicionar conta', 'Sair', ...all.map((a) => a.name), 'pausada'] },
    { key: 'conta-stories', route: (a) => `/contas/${a.id}`, expect: (a) => [a.name, 'rotina semanal de Stories', 'Gerar relatório', 'Reconectar', 'Segunda-feira', 'Domingo', 'Agendamento Único', 'Dias fechados', 'Stories também no Facebook', 'Publicações', 'AutoFeed', 'Story Engine'] },
    { key: 'publicacoes', route: (a) => `/contas/${a.id}/publicacoes`, expect: (a) => [a.name, 'Nova publicação', 'Agendadas', 'Cross-post pro Facebook', 'Agendar publicação', 'Publicar agora', 'Escolher data e horário'] },
    { key: 'autofeed', route: (a) => `/contas/${a.id}/publicacoes/drive`, expect: (a) => [a.name, 'Pasta-mãe do Drive', 'Horário de publicação', 'Salvar configuração', 'Última verificação do Drive'] },
    { key: 'story-engine', route: (a) => `/contas/${a.id}/stories-ciclo`, expect: (a) => [a.name, 'Story Engine', 'Story Weather', 'Nova categoria'] },
    { key: 'relatorio', route: (a, mes) => `/contas/${a.id}/relatorio?mes=${mes}`, expect: (a) => ['Baixar PDF', 'Enviar por e-mail', `Voltar pra ${a.name.trim()}`] },
    { key: 'conectar-invalido', route: () => '/contas/conectar?pid=00000000-0000-4000-8000-000000000000', once: true, expect: () => ['expirou'] },
  ],
  // extra texts that only exist for accounts with fixture data (checked for the active account only)
  smokeDataTexts: {
    'conta-stories': ['Promoções da semana', 'Feriado local', 'Agendamentos únicos'],
    'publicacoes': ['Bolo de cenoura', 'Agendado', 'Carrossel · 3 itens', 'Reels', 'Collab com @parceiro.padaria'],
    'story-engine': ['Promoções da semana', 'Bastidores da cozinha', 'Especial de Natal (pausada)', 'Pausada', 'Desligado · São Paulo — SP'],
    'autofeed': ['Nenhuma pasta encontrada pra esse dia'],
  },

  // Console/page errors we deliberately tolerate (each one is reported as INFO with its count — never silently dropped).
  ignoreConsole: [
    // e.g. /Failed to load resource: the server responded with a status of 404/ — add here only with a reason
  ],

  // --------------------------------------------------------------------------------------------------------------- texts used by flows
  texts: {
    pausadaBadge: 'pausada',
    erroReconectar: 'Token de acesso não configurado no servidor.',
    agendadaOk: 'Publicação agendada com sucesso!',
    agendadoUnicoOk: 'Agendado! Aparece na lista abaixo.',
    relatorioEmailErro: 'RESEND_API_KEY',
    loginErro: 'E-mail ou senha inválidos.',
    configSalva: 'Configuração salva',
    colabInvalido: 'não parece um usuário',
  },
  credentials: { email: 'victorfpaula@gmail.com', password: 'senha-teste', wrongPassword: 'errada' },

  // --------------------------------------------------------------------------------------------------------------- locators
  loc: {
    // ---- shared
    tab: (p, label) => p.getByRole('link', { name: label, exact: true }),
    toggleFacebook: (p) => p.getByTitle(/clique pra (ligar|desligar)/),
    facebookOn: (btn) => btn.getAttribute('title').then((t) => /^Ligado/.test(t || '')),

    // ---- login
    loginEmail: (p) => p.locator('input[type=email]'),
    loginPassword: (p) => p.locator('input[type=password]'),
    loginSubmit: (p) => p.getByRole('button', { name: 'Entrar' }),
    logout: (p) => p.getByRole('button', { name: 'Sair' }),

    // ---- /contas (account cards)
    contaCard: (p, nome) => p.locator('div').filter({ has: p.getByRole('link', { name: re(nome) }) }).filter({ has: p.getByRole('button', { name: /^(Pausar|Retomar)$/ }) }).last(),
    contaPausar: (card) => card.getByRole('button', { name: 'Pausar', exact: true }),
    contaRetomar: (card) => card.getByRole('button', { name: 'Retomar', exact: true }),
    contaReconectar: (card) => card.getByRole('button', { name: 'Reconectar', exact: true }),
    contaExcluir: (card) => card.getByRole('button', { name: 'Excluir', exact: true }),
    contaLink: (p, nome) => p.getByRole('link', { name: re(nome) }),

    // ---- Story Engine
    novaCategoria: (p) => p.getByRole('button', { name: /Nova categoria/ }),
    nomeCategoriaInput: (p) => p.getByPlaceholder('Ex: Almoço'),
    criarCategoria: (p) => p.getByRole('button', { name: 'Criar', exact: true }),
    // card = innermost div holding the category-name button AND the "Dias da semana" label
    categoriaCard: (p, nome) => p.locator('div').filter({ has: p.getByRole('button', { name: nome, exact: true }) }).filter({ has: p.getByText('Dias da semana') }).last(),
    categoriaInterruptor: (card) => card.getByTitle(/Categoria (ligada|pausada)/),
    categoriaPausadaTexto: (card) => card.getByText(/Pausada — o robô não publica/),
    categoriaDia: (card, curto) => card.getByRole('button', { name: curto, exact: true }),
    categoriaHorarioInput: (card) => card.locator('input[type=time]'),
    categoriaAddHorario: (card) => card.getByRole('button', { name: '+ horário' }),
    categoriaHorarioChip: (card, hhmm) => card.getByRole('button', { name: hhmm, exact: true }),
    categoriaHorarioApagar: (chip) => chip.locator('xpath=..').getByTitle('Apagar'),
    categoriaApagar: (card) => card.getByRole('button', { name: 'Apagar', exact: true }),
    categoriaGaleriaBtn: (card) => card.getByRole('button', { name: /Ver \/ gerenciar imagens|Esconder galeria/ }),
    categoriaFileInput: (card) => card.locator('input[type=file]'),
    categoriaThumbs: (card) => card.locator('img'),
    categoriaItemRemover: (card) => card.getByTitle('Remover'),
    galeriaTexto: 'Adicionar imagens/vídeos',

    // ---- Story Weather
    weatherHeader: (p) => p.getByRole('button', { name: /Story Weather/ }),
    weatherSelectMaxChuva: (p) => p.locator('select').filter({ has: p.locator('option[value="3"]') }).first(),
    weatherCalorInput: (p) => p.locator('input[type=number][min="25"]'),

    // ---- weekly grid (conta page)
    diaSection: (p, label) => p.locator('section').filter({ has: p.getByRole('heading', { name: label }) }),
    addHorarioBtn: (section) => section.getByRole('button', { name: '+ Adicionar horário' }),
    // empty "new slot" rows = rows that have a Salvar button; row = parent of that button
    novaLinhas: (section) => section.getByRole('button', { name: 'Salvar', exact: true }).locator('xpath=..'),
    linhaTime: (linha) => linha.locator('input[type=time]'),
    linhaFile: (linha) => linha.locator('input[type=file]'),
    linhaSalvar: (linha) => linha.getByRole('button', { name: 'Salvar', exact: true }),
    // saved rows = rows that have a Remover button
    slotLinhas: (section) => section.getByRole('button', { name: 'Remover', exact: true }).locator('xpath=..'),

    // ---- Agendamento Único
    unicoSection: (p) => p.locator('section').filter({ has: p.getByRole('heading', { name: 'Agendamento Único' }) }),
    unicoFile: (s) => s.locator('input[type=file]'),
    unicoModoDias: (s) => s.getByRole('button', { name: 'Dias seguidos' }),
    unicoModoPeriodo: (s) => s.getByRole('button', { name: 'Por período' }),
    unicoData: (s) => s.locator('input[type=date]').first(),
    unicoHora: (s) => s.locator('input[type=time]'),
    unicoAte: (s) => s.locator('input[type=date]').nth(1),
    unicoDiasSelect: (s) => s.locator('select'),
    unicoAgendar: (s) => s.getByRole('button', { name: 'Agendar', exact: true }),
    // cancel button of the group that lists a day chip like "15/12" (ddmm)
    unicoCancelar: (s, ddmm) => s.locator('div').filter({ has: s.page().getByRole('button', { name: 'cancelar' }) }).filter({ hasText: ddmm }).last().getByRole('button', { name: 'cancelar' }),
    unicoLabelData: 'Data',
    unicoLabelDe: 'De (data inicial)',
    unicoLabelAte: 'Até (data final, inclusive)',

    // ---- Dias fechados
    diasFechadosAbrir: (p) => p.getByRole('button', { name: /Marcar dia fechado/ }),
    diasFechadosMotivo: (p) => p.getByPlaceholder(/Motivo/),
    diasFechadosData: (p) => p.getByPlaceholder(/Motivo/).locator('xpath=..').locator('input[type=date]'),
    diasFechadosMarcar: (p) => p.getByPlaceholder(/Motivo/).locator('xpath=..').getByRole('button', { name: 'Marcar', exact: true }),
    diasFechadosReabrir: (p) => p.getByLabel('Reabrir esse dia'),

    // ---- Gerar relatório
    gerarRelatorioBtn: (p) => p.getByRole('button', { name: 'Gerar relatório', exact: true }),
    gerarRelatorioDialog: (p) => p.getByRole('dialog', { name: 'Gerar relatório' }),
    gerarRelatorioSomenteStories: (dlg) => dlg.getByRole('radio', { name: /Somente Stories/ }),
    gerarRelatorioConfirmar: (dlg) => dlg.getByRole('button', { name: 'Gerar', exact: true }),
    relatorioEnviarEmail: (p) => p.getByRole('button', { name: 'Enviar por e-mail' }),
    relatorioBaixarPdf: (p) => p.getByRole('link', { name: 'Baixar PDF' }),

    // ---- Publicações (feed)
    pubFile: (p) => p.locator('input[type=file]').first(),
    pubCaption: (p) => p.getByPlaceholder('Legenda do post (opcional)').first(),
    pubColaboradores: (p) => p.getByPlaceholder(/@usuario/).first(),
    pubContaCheckbox: (p, nome) => p.getByRole('checkbox', { name: re(nome) }),
    pubAbrirData: (p) => p.getByRole('button', { name: /Escolher data e horário/ }),
    pubDia: (p) => p.getByLabel('Dia', { exact: true }),
    pubHorario: (p) => p.getByLabel('Horário', { exact: true }),
    pubDataOk: (p) => p.getByRole('button', { name: 'OK', exact: true }),
    pubAgendar: (p) => p.getByRole('button', { name: 'Agendar publicação' }),
    pubSucessoDialog: (p) => p.getByRole('dialog'),
    pubCard: (p, caption) => p.locator('div').filter({ hasText: caption }).filter({ has: p.getByRole('button', { name: 'Editar' }) }).last(),
    pubEditar: (card) => card.getByRole('button', { name: 'Editar', exact: true }),
    pubExcluir: (card) => card.getByRole('button', { name: 'Excluir', exact: true }),
    pubEditForm: (p) => p.locator('div').filter({ hasText: 'A mídia não dá pra trocar por aqui' }).filter({ has: p.getByRole('button', { name: 'Salvar', exact: true }) }).last(),
    pubEditCaption: (form) => form.getByPlaceholder('Legenda do post (opcional)'),
    pubEditSalvar: (form) => form.getByRole('button', { name: 'Salvar', exact: true }),

    // ---- AutoFeed
    driveHorario: (p) => p.locator('input[type=time]'),
    driveSalvar: (p) => p.getByRole('button', { name: 'Salvar configuração' }),
  },
};

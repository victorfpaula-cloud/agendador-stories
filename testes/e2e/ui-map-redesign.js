'use strict';
// UI map for the REDESIGN (Social Base). Starts from the baseline map (ui-map.js) and overrides what changed:
// routes, smoke texts and the locators of the moved/rebuilt controls. Used by suites/ui-redesign.js (run.js picks both when --label redesign).
const base = require('./ui-map');
const re = (s) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

module.exports = {
  ...base,
  // matching of page texts is case-insensitive in the redesign suite (section titles are upper-cased by CSS)
  caseInsensitive: true,

  routes: {
    login: '/login',
    hoje: '/hoje', calendario: '/calendario', mais: '/mais',
    contas: '/contas',
    conta: (id) => `/contas/${id}`,                         // Resumo
    ajustes: (id) => `/contas/${id}/ajustes`,               // connection, pause/delete, FB switches, dias fechados, relatório
    stories: (id) => `/contas/${id}/stories`,               // redirects to stories/engine
    storyEngine: (id) => `/contas/${id}/stories/engine`,
    semana: (id) => `/contas/${id}/stories/semana`,         // weekly grid
    datas: (id) => `/contas/${id}/stories/datas`,           // Agendamento Único
    clima: (id) => `/contas/${id}/stories/clima`,           // Story Weather
    feed: (id) => `/contas/${id}/feed`,
    autofeed: (id) => `/contas/${id}/feed/drive`,
    relatorio: (id, mes, feed = 1) => `/contas/${id}/relatorio${mes ? `?mes=${mes}&feed=${feed}` : ''}`,
    conectar: '/contas/conectar',
    // old routes that must redirect: [old(id), regex of the final path]
    redirects: [
      [(id) => `/contas/${id}/stories`, /\/contas\/[^/]+\/stories\/engine$/],
      [(id) => `/contas/${id}/publicacoes`, /\/contas\/[^/]+\/feed$/],
      [(id) => `/contas/${id}/publicacoes/drive`, /\/contas\/[^/]+\/feed\/drive$/],
      [(id) => `/contas/${id}/stories-ciclo`, /\/contas\/[^/]+\/stories\/engine$/],
    ],
  },

  // key -> { route(acc, mes), expect(acc, all), once?, auth? }
  smoke: [
    { key: 'login', auth: false, once: true, route: () => '/login', expect: () => ['Social Base', 'Entrar', 'E-mail', 'Senha'] },
    { key: 'hoje', once: true, route: () => '/hoje', expect: () => ['Hoje', 'Próximo a sair', 'Novo post', 'Story Weather', 'Reconectar', 'Precisa de você', 'Linha do dia', 'publicados', 'agendados', 'com erro', 'Contas', 'Resultados', 'Mais'] },
    { key: 'resultados', once: true, route: () => '/resultados', expect: () => ['Resultados', 'postados no mês', 'com erro'] },
    { key: 'calendario', once: true, route: () => '/calendario', expect: () => ['Calendário', 'Story Engine', 'Semana fixa', 'Publicado'] },
    { key: 'mais', once: true, route: () => '/mais', expect: (a, all) => ['Mais', 'Relatórios', 'Gerar relatório', 'Conectar uma conta', 'Ver todas as contas', 'Seu acesso', 'Verificação em duas etapas', 'Desligada', 'Sair', ...all.map((x) => x.name)] },
    { key: 'contas', once: true, route: () => '/contas', expect: (a, all) => ['Contas', 'Adicionar conta', 'Ativa', 'Pausada', ...all.map((x) => x.name)] },
    { key: 'conta-resumo', route: (a) => `/contas/${a.id}`, expect: (a) => [a.name, 'Resumo', 'Stories', 'Feed', 'Ajustes', 'Novo post', 'Novo Story', 'Hoje nesta conta'] },
    { key: 'ajustes', route: (a) => `/contas/${a.id}/ajustes`, expect: (a) => [a.name, 'Publicar também no Facebook', 'Stories também no Facebook', 'Feed e Reels também no Facebook', 'Dias fechados', 'Marcar dia fechado', 'Relatório de publicações', 'Gerar relatório', 'Reconectar Instagram', 'Fazer login no Instagram de novo', a.active ? 'Pausar conta' : 'Retomar conta', 'Excluir conta'] },
    { key: 'stories-engine', route: (a) => `/contas/${a.id}/stories/engine`, expect: (a) => [a.name, 'Story Engine', 'Semana fixa', /Datas( especiais)?/, 'Clima', 'Nova categoria'] },
    { key: 'stories-semana', route: (a) => `/contas/${a.id}/stories/semana`, expect: (a) => [a.name, 'Segunda-feira', 'Domingo', 'Adicionar', 'Atualizar'] },
    { key: 'stories-datas', route: (a) => `/contas/${a.id}/stories/datas`, expect: (a) => [a.name, /Novo agendamento|Fechar formulário/, 'Agendados'] },
    { key: 'stories-clima', route: (a) => `/contas/${a.id}/stories/clima`, expect: (a) => [a.name, 'Story Weather'] },
    { key: 'feed', route: (a) => `/contas/${a.id}/feed`, expect: (a) => [a.name, 'Novo post', 'Drive automático'] },
    { key: 'feed-drive', route: (a) => `/contas/${a.id}/feed/drive`, expect: (a) => [a.name, 'Pasta-mãe do Drive', 'Horário de publicação', 'Salvar configuração', 'Última verificação do Drive'] },
    { key: 'relatorio', route: (a, mes) => `/contas/${a.id}/relatorio?mes=${mes}`, expect: (a) => ['Baixar PDF', 'Enviar por e-mail', `Voltar pra ${a.name.trim()}`] },
    { key: 'conectar-invalido', once: true, route: () => '/contas/conectar?pid=00000000-0000-4000-8000-000000000000', expect: () => ['expirou'] },
  ],
  smokeDataTexts: {
    'hoje': ['Dona Baunilha Confeitaria', 'Story Engine', 'Semana fixa', 'Publicado', 'Falhou', 'Mensagem original'],
    'conta-resumo': ['Promoções da semana', 'Bastidores da cozinha', 'Falhou', 'Publicado'],
    'ajustes': ['Feriado local'],
    'stories-engine': ['Promoções da semana', 'Bastidores da cozinha', 'Especial de Natal (pausada)', 'Pausada: não publica nada agora', 'nunca usadas'],
    'stories-semana': ['Promoções da semana', 'Bastidores da cozinha'],
    'stories-datas': ['08:00 · 1 dia', '10:00 · 3 dias', '0 de 3 postados', 'Editar'],
    'stories-clima': ['Desligado · São Paulo — SP'],
    'feed': ['Agendadas', 'Precisam de atenção', 'Publicadas', 'Bolo de cenoura', 'Carrossel · 3 itens', 'Reels', 'Collab com @parceiro.padaria', 'Post que deu erro no Instagram', 'Panetone trufado'],
    'feed-drive': ['Nenhuma pasta encontrada pra esse dia'],
  },
  // the paused account has no data in the fixtures: its pages show empty states instead
  smokeInactiveTexts: {
    'feed': ['Nenhuma publicação ainda'],
    'conta-resumo': ['Pausada'],
    'stories-engine': ['Nenhuma categoria ainda'],
    'stories-semana': ['sem horários'],
    'stories-datas': ['Nada agendado em Datas especiais', 'Dias seguidos', 'Por período'],
  },
  texts: { ...base.texts, pausadaBadge: 'Pausada' },

  loc: {
    ...base.loc,
    // ---- topo da conta: tocar no nome troca de conta
    trocarConta: (p) => p.getByRole('button', { name: /Trocar de conta$/ }),
    trocarContaFolha: (p) => p.getByRole('dialog', { name: 'Trocar de conta' }),

    // ---- Story Engine: cada categoria é uma linha que abre quando você toca
    categoriaCard: (p, nome) => p.locator(`section[data-categoria="${nome}"]`),
    categoriaAbrir: (card) => card.locator('button[aria-expanded]').first(),
    categoriaPausadaTexto: (card) => card.getByText('Pausada: não publica nada agora'),
    categoriaApagar: (card) => card.getByRole('button', { name: 'Apagar categoria', exact: true }),
    galeriaTexto: '+ Adicionar fotos e vídeos',

    // ---- Semana fixa: só os horários usados + botão Adicionar em cada dia
    addHorarioBtn: (section) => section.getByRole('button', { name: /^Adicionar horário: / }),
    novaLinhas: (section) => section.locator('[data-linha-nova]'),
    slotLinhas: (section) => section.locator('[id^="slot-"]'),
    slotLinha: (p, id) => p.locator(`#slot-${id}`),

    // ---- Datas especiais
    unicoSection: (p) => p.locator('section').filter({ has: p.getByRole('button', { name: 'Agendar', exact: true }) }),
    unicoNovo: (p) => p.getByRole('button', { name: 'Novo agendamento' }),
    unicoCartao: (p, grupoId) => p.locator(`#grupo-${grupoId}`),
    unicoEditar: (cartao) => cartao.getByRole('button', { name: 'Editar', exact: true }),
    unicoFolha: (p) => p.getByRole('dialog', { name: 'Editar agendamento' }),
    unicoSalvar: (folha) => folha.getByRole('button', { name: 'Salvar alterações' }),
    unicoCancelar: (folha) => folha.getByRole('button', { name: 'Cancelar agendamento' }),

    criarCategoria: (p) => p.getByPlaceholder('Ex: Almoço').locator('xpath=ancestor::div[1]').getByRole('button', { name: 'Criar', exact: true }),
    // ---- navigation (sidebar on desktop / bottom bar on mobile: both are <nav aria-label="Principal">)
    navLink: (p, label) => p.locator('nav[aria-label="Principal"]:visible').getByRole('link', { name: label }),
    navCriar: (p) => p.getByRole('button', { name: 'Criar' }).locator('visible=true').first(),
    criarDialog: (p) => p.getByRole('dialog', { name: 'Criar' }),
    chip: (p, label) => p.getByRole('link', { name: label, exact: true }),   // Story Engine / Semana fixa / Datas especiais / Clima
    contaTab: (p, label) => p.getByRole('link', { name: label, exact: true }),

    // ---- switches (role=switch + aria-checked + aria-label)
    switchFb: (p, label) => p.getByRole('switch', { name: label }),
    switchOn: (btn) => btn.getAttribute('aria-checked').then((v) => v === 'true'),
    fbStoriesLabel: 'Stories também no Facebook',
    fbFeedLabel: 'Feed e Reels também no Facebook',
    categoriaInterruptor: (card) => card.getByRole('switch', { name: /Categoria (ligada|pausada)/ }),
    categoriaOn: (sw) => sw.getAttribute('aria-checked').then((v) => v === 'true'),

    // ---- /contas/[id]/ajustes (buttons, all with confirm())
    ajReconectar: (p) => p.getByRole('button', { name: /Reconectar Instagram/ }),
    ajPausar: (p) => p.getByRole('button', { name: /Pausar conta/ }),
    ajRetomar: (p) => p.getByRole('button', { name: /Retomar conta/ }),
    ajExcluir: (p) => p.getByRole('button', { name: /Excluir conta/ }),
    ajLoginDeNovo: (p) => p.getByRole('link', { name: /Fazer login no Instagram de novo/ }),

    // ---- /mais
    maisSair: (p) => p.getByRole('button', { name: 'Sair' }),
    maisGerarRelatorio: (p, nome) => p.locator('li, div').filter({ hasText: nome }).filter({ has: p.getByRole('button', { name: 'Gerar relatório' }) }).last().getByRole('button', { name: 'Gerar relatório' }),

    // ---- Feed: "Novo post" opens a sheet (role=dialog name "Novo post")
    pubNovoPost: (p) => p.getByRole('button', { name: 'Novo post' }).first(),
    pubSheet: (p) => p.getByRole('dialog', { name: 'Novo post' }),
    pubFile: (p) => p.getByRole('dialog', { name: 'Novo post' }).locator('input[type=file]').first(),
    pubCaption: (p) => p.getByRole('dialog', { name: 'Novo post' }).getByPlaceholder('Legenda do post (opcional)'),
    pubColaboradores: (p) => p.getByRole('dialog', { name: 'Novo post' }).getByPlaceholder(/@usuario/),
    pubAbrirData: (p) => p.getByRole('dialog', { name: 'Novo post' }).getByRole('button', { name: /Escolher data e horário|Alterar/ }),
    pubDia: (p) => p.getByRole('dialog', { name: 'Novo post' }).getByLabel('Dia', { exact: true }),
    pubHorario: (p) => p.getByRole('dialog', { name: 'Novo post' }).getByLabel('Horário', { exact: true }),
    pubDataOk: (p) => p.getByRole('dialog', { name: 'Novo post' }).getByRole('button', { name: 'OK', exact: true }),
    pubAgendar: (p) => p.getByRole('dialog', { name: 'Novo post' }).getByRole('button', { name: 'Agendar publicação' }),
    pubFechar: (p) => p.getByRole('dialog', { name: 'Novo post' }).getByRole('button', { name: 'Fechar' }),
    pubSucessoOk: (p) => p.getByRole('dialog').filter({ hasText: 'Publicação agendada com sucesso!' }).getByRole('button', { name: 'OK' }),
  },
};

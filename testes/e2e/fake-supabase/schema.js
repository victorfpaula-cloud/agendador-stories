'use strict';
// Schema of the fake database. Derived from supabase/*.sql + src/types/database.ts + usage in src/.
// Column spec: [type, opts]. opts: nn (not null), d (default: value | function name), 
const C = (t, o = {}) => ({ t, ...o });
const uuidPk = C('uuid', { nn: 1, d: 'gen_random_uuid' });
const created = C('timestamptz', { nn: 1, d: 'now' });
const text = (nn) => C('text', nn ? { nn: 1 } : {});

const tables = {
  accounts: {
    cols: {
      id: uuidPk, name: text(1), page_id: text(1), ig_user_id: text(1), ig_username: text(), page_access_token: text(1),
      token_obtained_at: created, is_active: C('bool', { nn: 1, d: true }), created_at: created,
      cross_post_facebook: C('bool', { nn: 1, d: false }), cross_post_facebook_stories: C('bool', { nn: 1, d: false }),
      avatar_url: text(), avatar_atualizado_em: C('timestamptz'), conexao_verificada_em: C('timestamptz'), conexao_erro: text(), conexao_avisada_em: C('timestamptz'),
    },
    pk: ['id'], unique: [['page_id']],
  },
  schedule_slots: {
    cols: {
      id: uuidPk, account_id: C('uuid', { nn: 1 }), day_of_week: C('int', { nn: 1 }), time_of_day: C('time', { nn: 1 }),
      media_url: text(1), media_path: text(1), media_type: text(1), thumbnail_data_url: text(), is_active: C('bool', { nn: 1, d: true }), created_at: created,
    },
    pk: ['id'], fks: [['account_id', 'accounts', 'cascade']],
    checks: { media_type: ['IMAGE', 'VIDEO'], day_of_week: { between: [1, 7] } },
  },
  publish_log: {
    cols: {
      id: uuidPk, slot_id: C('uuid'), account_id: C('uuid'), scheduled_for: C('date', { nn: 1 }), status: text(1), ig_media_id: text(),
      error_message: text(), created_at: created, updated_at: created, tentativas: C('int', { nn: 1, d: 0 }),
    },
    pk: ['id'], unique: [['slot_id', 'scheduled_for']], fks: [['slot_id', 'schedule_slots', 'setnull'], ['account_id', 'accounts', 'setnull']],
    checks: { status: ['success', 'error', 'publishing'] },
  },
  pending_connections: { cols: { id: uuidPk, created_at: created, payload: C('jsonb', { nn: 1 }) }, pk: ['id'] },
  oauth_states: { cols: { state: text(1), created_at: created }, pk: ['state'] },
  feed_posts: {
    cols: {
      id: uuidPk, caption: C('text', { nn: 1, d: '' }), scheduled_at: C('timestamptz', { nn: 1 }), media_type: text(1),
      share_to_feed: C('bool', { nn: 1, d: false }), colaboradores: C('text[]', { nn: 1, d: [] }), source: C('text', { nn: 1, d: 'manual' }),
      status: C('text', { nn: 1, d: 'pending' }), error_message: text(), published_at: C('timestamptz'), created_at: created, reivindicado_em: C('timestamptz'),
    },
    pk: ['id'],
    checks: { media_type: ['IMAGE', 'VIDEO', 'CAROUSEL', 'REELS'], status: ['pending', 'publishing', 'success', 'error'], source: ['manual', 'drive'] },
  },
  feed_post_media: {
    cols: {
      id: uuidPk, feed_post_id: C('uuid', { nn: 1 }), position: C('int', { nn: 1, d: 0 }), media_url: text(), media_path: text(),
      media_type: text(1), thumbnail_data_url: text(), created_at: created,
    },
    pk: ['id'], unique: [['feed_post_id', 'position']], fks: [['feed_post_id', 'feed_posts', 'cascade']], checks: { media_type: ['IMAGE', 'VIDEO'] },
  },
  feed_post_accounts: {
    cols: {
      id: uuidPk, feed_post_id: C('uuid', { nn: 1 }), account_id: C('uuid', { nn: 1 }), status: C('text', { nn: 1, d: 'pending' }),
      ig_media_id: text(), error_message: text(), published_at: C('timestamptz'), tentativas: C('int', { nn: 1, d: 0 }), created_at: created,
      fb_cross_post_status: C('text', { nn: 1, d: 'not_attempted' }), fb_cross_post_error: text(),
    },
    pk: ['id'], unique: [['feed_post_id', 'account_id']], fks: [['feed_post_id', 'feed_posts', 'cascade'], ['account_id', 'accounts', 'cascade']],
    checks: { status: ['pending', 'success', 'error'] },
  },
  drive_config: {
    cols: { account_id: C('uuid', { nn: 1 }), pasta_drive_id: text(), horario_publicacao: C('time', { nn: 1, d: '09:00:00' }), updated_at: created },
    pk: ['account_id'], fks: [['account_id', 'accounts', 'cascade']],
  },
  drive_execucoes: {
    cols: { id: uuidPk, executado_em: created, resultado: text(1), detalhe: text(), feed_post_id: C('uuid'), account_id: C('uuid'), created_at: created },
    pk: ['id'], fks: [['account_id', 'accounts', 'cascade']],
  },
  drive_lock: {
    cols: { account_id: C('uuid', { nn: 1 }), dia: C('date', { nn: 1 }), status: text(1), updated_at: created },
    pk: ['account_id', 'dia'], fks: [['account_id', 'accounts', 'cascade']],
  },
  story_drive_config: {
    cols: { account_id: C('uuid', { nn: 1 }), pasta_drive_id: text(), updated_at: created }, pk: ['account_id'], fks: [['account_id', 'accounts', 'cascade']],
  },
  story_drive_lock: {
    cols: { account_id: C('uuid', { nn: 1 }), dia: C('date', { nn: 1 }), status: text(1), updated_at: created },
    pk: ['account_id', 'dia'], fks: [['account_id', 'accounts', 'cascade']],
  },
  story_drive_execucoes: {
    cols: { id: uuidPk, account_id: C('uuid'), executado_em: created, resultado: text(1), detalhe: text(), created_at: created },
    pk: ['id'], fks: [['account_id', 'accounts', 'cascade']],
  },
  story_posts: {
    cols: {
      id: uuidPk, account_id: C('uuid', { nn: 1 }), scheduled_at: C('timestamptz'), media_url: text(), media_path: text(), media_type: text(1),
      thumbnail_data_url: text(), source: C('text', { nn: 1, d: 'drive' }), status: C('text', { nn: 1, d: 'pending' }), ig_media_id: text(),
      error_message: text(), published_at: C('timestamptz'), created_at: created, dia: C('date', { nn: 1 }), drive_file_id: text(),
      tentativas: C('int', { nn: 1, d: 0 }),
    },
    pk: ['id'], unique: [['account_id', 'drive_file_id']], fks: [['account_id', 'accounts', 'cascade']],
    checks: { media_type: ['IMAGE', 'VIDEO'], status: ['pending', 'publishing', 'success', 'error'] },
  },
  story_ciclo_categoria: {
    cols: {
      id: uuidPk, account_id: C('uuid', { nn: 1 }), nome: text(1), dias_semana: C('int[]', { nn: 1, d: [1, 2, 3, 4, 5, 6, 7] }),
      ativa: C('bool', { nn: 1, d: true }), valida_de: C('date'), valida_ate: C('date'), created_at: created,
    },
    pk: ['id'], fks: [['account_id', 'accounts', 'cascade']],
  },
  story_ciclo_horario: {
    cols: { id: uuidPk, category_id: C('uuid', { nn: 1 }), horario: C('time', { nn: 1 }), is_active: C('bool', { nn: 1, d: true }), created_at: created },
    pk: ['id'], fks: [['category_id', 'story_ciclo_categoria', 'cascade']],
  },
  story_ciclo_item: {
    cols: {
      id: uuidPk, category_id: C('uuid', { nn: 1 }), media_url: text(1), media_path: text(1), media_type: text(1), thumbnail_data_url: text(),
      usado_em: C('timestamptz'), vezes_usado: C('int', { nn: 1, d: 0 }), created_at: created,
    },
    pk: ['id'], fks: [['category_id', 'story_ciclo_categoria', 'cascade']], checks: { media_type: ['IMAGE', 'VIDEO'] },
  },
  story_ciclo_posts: {
    cols: {
      id: uuidPk, reivindicado_em: C('timestamptz'), account_id: C('uuid', { nn: 1 }), category_id: C('uuid', { nn: 1 }), horario_id: C('uuid'), item_id: C('uuid'),
      dia: C('date', { nn: 1 }), scheduled_at: C('timestamptz', { nn: 1 }), media_url: text(), media_path: text(), media_type: text(1),
      thumbnail_data_url: text(), status: C('text', { nn: 1, d: 'pending' }), ig_media_id: text(), error_message: text(),
      published_at: C('timestamptz'), created_at: created, tentativas: C('int', { nn: 1, d: 0 }),
    },
    pk: ['id'], unique: [['horario_id', 'dia']],
    fks: [['account_id', 'accounts', 'cascade'], ['category_id', 'story_ciclo_categoria', 'cascade'], ['horario_id', 'story_ciclo_horario', 'setnull'], ['item_id', 'story_ciclo_item', 'setnull']],
    checks: { media_type: ['IMAGE', 'VIDEO'], status: ['pending', 'publishing', 'success', 'error'] },
  },
  story_unico_posts: {
    cols: {
      id: uuidPk, reivindicado_em: C('timestamptz'), grupo_id: C('uuid', { nn: 1 }), account_id: C('uuid', { nn: 1 }), dia: C('date', { nn: 1 }), scheduled_at: C('timestamptz', { nn: 1 }),
      media_url: text(), media_path: text(), media_type: text(1), thumbnail_data_url: text(), status: C('text', { nn: 1, d: 'pending' }),
      ignora_dia_fechado: C('bool', { nn: 1, d: false }), tentativas: C('int', { nn: 1, d: 0 }), ig_media_id: text(), error_message: text(), published_at: C('timestamptz'), created_at: created,
    },
    pk: ['id'], unique: [['grupo_id', 'dia']], fks: [['account_id', 'accounts', 'cascade']],
    checks: { media_type: ['IMAGE', 'VIDEO'], status: ['pending', 'publishing', 'success', 'error'] },
  },
  motor_saude: {
    cols: { motor: text(1), falhas_seguidas: C('int', { nn: 1, d: 0 }), ultimo_erro: text(), avisado_em: C('timestamptz'), atualizado_em: created },
    pk: ['motor'],
  },
  agent_api_keys: {
    cols: {
      id: uuidPk, nome: text(1), prefixo: text(1), key_hash: text(1), escopo: C('text', { nn: 1, d: 'leitura' }), criada_em: created, ultimo_uso: C('timestamptz'), revogada_em: C('timestamptz'),
    },
    pk: ['id'], unique: [['key_hash']],
  },
  agent_api_log: {
    cols: { id: uuidPk, key_id: C('uuid'), chave_nome: text(), metodo: text(1), caminho: text(1), criada_em: created },
    pk: ['id'],
  },
  story_weather_config: {
    cols: {
      account_id: C('uuid', { nn: 1 }), ativo: C('bool', { nn: 1, d: false }), cidade: text(), latitude: C('numeric'), longitude: C('numeric'),
      chuva_ativa: C('bool', { nn: 1, d: true }), calor_ativo: C('bool', { nn: 1, d: false }), calor_graus: C('int', { nn: 1, d: 34 }),
      janela_inicio: C('time', { nn: 1, d: '09:00:00' }), janela_fim: C('time', { nn: 1, d: '22:00:00' }), max_chuva_por_dia: C('int', { nn: 1, d: 1 }),
      frio_ativo: C('bool', { nn: 1, d: false }), frio_graus: C('int', { nn: 1, d: 15 }), frio_confirmacoes: C('int', { nn: 1, d: 0 }),
      chuva_confirmacoes: C('int', { nn: 1, d: 0 }), chuva_desde: C('timestamptz'), chuva_horas: C('jsonb', { nn: 1, d: [] }),
      ultima_checagem: C('timestamptz'), ultima_leitura: C('jsonb'), updated_at: created,
    },
    pk: ['account_id'], fks: [['account_id', 'accounts', 'cascade']],
  },
  story_weather_itens: {
    cols: {
      id: uuidPk, account_id: C('uuid', { nn: 1 }), tipo: text(1), media_url: text(1), media_path: text(1), media_type: text(1),
      thumbnail_data_url: text(), usado_em: C('timestamptz'), created_at: created,
    },
    pk: ['id'], fks: [['account_id', 'accounts', 'cascade']], checks: { tipo: ['chuva', 'calor', 'frio'], media_type: ['IMAGE', 'VIDEO'] },
  },
  story_weather_posts: {
    cols: {
      id: uuidPk, account_id: C('uuid', { nn: 1 }), tipo: text(1), dia: C('date', { nn: 1 }), seq: C('int', { nn: 1 }), status: C('text', { nn: 1, d: 'publishing' }),
      item_id: C('uuid'), ig_media_id: text(), leitura: C('jsonb'), error_message: text(), created_at: created, published_at: C('timestamptz'),
    },
    pk: ['id'], unique: [['account_id', 'tipo', 'dia', 'seq']],
    fks: [['account_id', 'accounts', 'cascade'], ['item_id', 'story_weather_itens', 'setnull']],
    checks: { tipo: ['chuva', 'calor', 'frio'], status: ['publishing', 'success', 'error'] },
  },
  dias_fechados: {
    cols: { id: uuidPk, account_id: C('uuid', { nn: 1 }), dia: C('date', { nn: 1 }), motivo: text(), created_at: created },
    pk: ['id'], unique: [['account_id', 'dia']], fks: [['account_id', 'accounts', 'cascade']],
  },
  publicacoes_historico: {
    cols: { id: uuidPk, account_id: C('uuid', { nn: 1 }), origem: text(1), tipo: text(), dia: C('date', { nn: 1 }), ref_id: C('uuid', { nn: 1 }), created_at: created },
    pk: ['id'], unique: [['origem', 'ref_id']], fks: [['account_id', 'accounts', 'cascade']], checks: { origem: ['story_engine', 'autostory', 'feed'] },
  },
  fb_stories_log: {
    cols: {
      id: uuidPk, account_id: C('uuid', { nn: 1 }), origem: text(1), ref_id: C('uuid', { nn: 1 }), dia: C('date', { nn: 1 }), status: text(1), erro: text(), created_at: created,
    },
    pk: ['id'], unique: [['origem', 'ref_id', 'dia']], fks: [['account_id', 'accounts', 'cascade']],
    checks: { origem: ['agendador', 'story_engine', 'autostory'], status: ['success', 'error'] },
  },
  gerador_marca: {
    cols: {
      account_id: C('uuid', { nn: 1 }), logo_path: text(), logo_posicao: C('text', { nn: 1, d: 'inferior-direito' }), logo_tamanho_pct: C('int', { nn: 1, d: 18 }),
      logo_margem_pct: C('int', { nn: 1, d: 5 }), estilo: C('text', { nn: 1, d: '' }), updated_at: created,
    },
    pk: ['account_id'], fks: [['account_id', 'accounts', 'cascade']],
  },
  imagens_geradas: {
    cols: {
      id: uuidPk, account_id: C('uuid', { nn: 1 }), storage_path: text(1), url: text(1), formato: text(1), modelo: text(1), modo: C('text', { nn: 1, d: 'criar' }),
      pedido: C('text', { nn: 1, d: '' }), prompt_final: C('text', { nn: 1, d: '' }), com_logo: C('bool', { nn: 1, d: false }), favorita: C('bool', { nn: 1, d: false }),
      origem_id: C('uuid'), created_at: created, base_path: text(), camada: C('jsonb'), custo_usd: C('numeric', { nn: 1, d: 0 }),
    },
    pk: ['id'], fks: [['account_id', 'accounts', 'cascade'], ['origem_id', 'imagens_geradas', 'setnull']],
  },
};

module.exports = { tables };

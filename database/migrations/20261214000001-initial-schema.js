'use strict';

/**
 * Початкова схема БД «Бункер».
 * Міграція свідомо не імпортує моделі: вона фіксує стан схеми на момент створення.
 */

const LOCALES = ['uk', 'en', 'de'];

function timestamps(Sequelize) {
  return {
    created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
  };
}

function localized(base, type, { allowNull = false, defaultValue } = {}) {
  const columns = {};
  for (const locale of LOCALES) {
    const column = { type, allowNull };
    if (defaultValue !== undefined) column.defaultValue = defaultValue;
    columns[`${base}_${locale}`] = column;
  }
  return columns;
}

function fk(Sequelize, table, { allowNull = true, onDelete = 'SET NULL' } = {}) {
  return {
    type: Sequelize.INTEGER,
    allowNull,
    references: { model: table, key: 'id' },
    onUpdate: 'CASCADE',
    onDelete,
  };
}

function dictionaryColumns(Sequelize, extra = {}) {
  return {
    id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
    code: { type: Sequelize.STRING(64), allowNull: false, unique: true },
    ...localized('name', Sequelize.STRING(150)),
    ...localized('description', Sequelize.TEXT, { defaultValue: '' }),
    rarity: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'common' },
    weight: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 10 },
    is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
    extra_data: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
    ...extra,
    ...timestamps(Sequelize),
  };
}

const DICTIONARY_TABLES = [
  'professions',
  'biologies',
  'health_conditions',
  'hobbies',
  'skills',
  'traits',
  'phobias',
  'personal_items',
  'action_cards',
  'disasters',
  'bunker_events',
  'game_events',
];

module.exports = {
  async up({ context: { queryInterface, Sequelize } }) {
    const t = await queryInterface.sequelize.transaction();
    try {
      const opts = { transaction: t };

      // ── Users ────────────────────────────────────────────────────
      await queryInterface.createTable(
        'users',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          username: { type: Sequelize.STRING(32), allowNull: false, unique: true },
          email: { type: Sequelize.STRING(255), allowNull: true, unique: true },
          password_hash: { type: Sequelize.STRING(255), allowNull: true },
          role: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'player' },
          is_guest: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          avatar_color: { type: Sequelize.STRING(7), allowNull: false, defaultValue: '#4f8cff' },
          locale: { type: Sequelize.STRING(2), allowNull: false, defaultValue: 'uk' },
          is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
          last_login: { type: Sequelize.DATE, allowNull: true },
          ...timestamps(Sequelize),
        },
        opts
      );
      await queryInterface.sequelize.query(
        'CREATE UNIQUE INDEX users_username_lower_unique ON users (LOWER(username))',
        opts
      );
      await queryInterface.sequelize.query(
        "ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('player', 'admin'))",
        opts
      );
      await queryInterface.sequelize.query(
        "ALTER TABLE users ADD CONSTRAINT users_locale_check CHECK (locale IN ('uk', 'en', 'de'))",
        opts
      );

      // ── Dictionaries ─────────────────────────────────────────────
      await queryInterface.createTable(
        'professions',
        dictionaryColumns(Sequelize, {
          usefulness_score: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 5 },
          category: { type: Sequelize.STRING(32), allowNull: false, defaultValue: 'service' },
        }),
        opts
      );
      await queryInterface.createTable(
        'biologies',
        dictionaryColumns(Sequelize, {
          gender: { type: Sequelize.STRING(16), allowNull: false },
          age_min: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 18 },
          age_max: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 60 },
          orientation: { type: Sequelize.STRING(16), allowNull: false },
        }),
        opts
      );
      await queryInterface.sequelize.query(
        'ALTER TABLE biologies ADD CONSTRAINT biologies_age_range_check CHECK (age_min <= age_max)',
        opts
      );
      await queryInterface.createTable(
        'health_conditions',
        dictionaryColumns(Sequelize, {
          severity: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'mild' },
          is_contagious: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
        }),
        opts
      );
      await queryInterface.createTable('hobbies', dictionaryColumns(Sequelize), opts);
      await queryInterface.createTable(
        'skills',
        dictionaryColumns(Sequelize, {
          usefulness_score: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 5 },
          category: { type: Sequelize.STRING(32), allowNull: false, defaultValue: 'survival' },
        }),
        opts
      );
      await queryInterface.createTable(
        'traits',
        dictionaryColumns(Sequelize, {
          trait_type: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'neutral' },
        }),
        opts
      );
      await queryInterface.createTable(
        'phobias',
        dictionaryColumns(Sequelize, {
          ...localized('trigger', Sequelize.STRING(255)),
          severity: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'moderate' },
        }),
        opts
      );
      await queryInterface.createTable('personal_items', dictionaryColumns(Sequelize), opts);
      await queryInterface.createTable(
        'action_cards',
        dictionaryColumns(Sequelize, {
          effect_type: { type: Sequelize.STRING(48), allowNull: false },
          effect_data: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
          timing: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'anytime' },
          icon: { type: Sequelize.STRING(16), allowNull: false, defaultValue: '🃏' },
        }),
        opts
      );
      await queryInterface.sequelize.query(
        "ALTER TABLE action_cards ADD CONSTRAINT action_cards_timing_check CHECK (timing IN ('before_vote', 'during_vote', 'after_vote', 'anytime'))",
        opts
      );
      await queryInterface.createTable(
        'disasters',
        dictionaryColumns(Sequelize, {
          category: { type: Sequelize.STRING(32), allowNull: false, defaultValue: 'natural' },
          bunker_capacity: { type: Sequelize.DECIMAL(3, 2), allowNull: false, defaultValue: 0.5 },
          duration_months: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 12 },
          required_skills: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
        }),
        opts
      );
      await queryInterface.sequelize.query(
        'ALTER TABLE disasters ADD CONSTRAINT disasters_capacity_check CHECK (bunker_capacity BETWEEN 0.10 AND 0.90)',
        opts
      );
      await queryInterface.createTable(
        'bunker_events',
        dictionaryColumns(Sequelize, {
          trigger: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'round_start' },
          effect_type: { type: Sequelize.STRING(48), allowNull: false },
          effect_data: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
        }),
        opts
      );
      await queryInterface.createTable(
        'game_events',
        dictionaryColumns(Sequelize, {
          event_type: { type: Sequelize.STRING(24), allowNull: false, defaultValue: 'between_rounds' },
          effect_type: { type: Sequelize.STRING(48), allowNull: false },
          effect_data: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
        }),
        opts
      );

      for (const table of DICTIONARY_TABLES) {
        await queryInterface.sequelize.query(
          `ALTER TABLE ${table} ADD CONSTRAINT ${table}_weight_check CHECK (weight >= 0)`,
          opts
        );
        await queryInterface.sequelize.query(
          `ALTER TABLE ${table} ADD CONSTRAINT ${table}_rarity_check CHECK (rarity IN ('common', 'uncommon', 'rare', 'epic', 'legendary'))`,
          opts
        );
        await queryInterface.addIndex(table, ['is_active'], { ...opts, name: `${table}_is_active_idx` });
      }

      // ── Settings ─────────────────────────────────────────────────
      await queryInterface.createTable(
        'game_settings',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          key: { type: Sequelize.STRING(64), allowNull: false, unique: true },
          value: { type: Sequelize.JSONB, allowNull: false },
          value_type: { type: Sequelize.STRING(16), allowNull: false },
          constraints: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
          category: { type: Sequelize.STRING(16), allowNull: false },
          ...localized('description', Sequelize.TEXT),
          is_editable: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
          ...timestamps(Sequelize),
        },
        opts
      );

      // ── Lobbies & players ────────────────────────────────────────
      await queryInterface.createTable(
        'lobbies',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          code: { type: Sequelize.STRING(6), allowNull: false, unique: true },
          name: { type: Sequelize.STRING(64), allowNull: false },
          host_id: fk(Sequelize, 'users'),
          status: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'waiting' },
          phase: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'waiting' },
          max_players: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 12 },
          has_host: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          current_round: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          total_rounds: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          disaster_id: fk(Sequelize, 'disasters'),
          bunker_event_id: fk(Sequelize, 'bunker_events'),
          game_state: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
          settings: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
          timer_ends_at: { type: Sequelize.DATE, allowNull: true },
          started_at: { type: Sequelize.DATE, allowNull: true },
          finished_at: { type: Sequelize.DATE, allowNull: true },
          ...timestamps(Sequelize),
        },
        opts
      );
      await queryInterface.sequelize.query(
        "ALTER TABLE lobbies ADD CONSTRAINT lobbies_status_check CHECK (status IN ('waiting', 'playing', 'voting', 'finished'))",
        opts
      );
      await queryInterface.sequelize.query(
        'ALTER TABLE lobbies ADD CONSTRAINT lobbies_max_players_check CHECK (max_players BETWEEN 4 AND 16)',
        opts
      );
      await queryInterface.addIndex('lobbies', ['status'], { ...opts, name: 'lobbies_status_idx' });
      await queryInterface.addIndex('lobbies', ['timer_ends_at'], { ...opts, name: 'lobbies_timer_ends_at_idx' });

      await queryInterface.createTable(
        'players',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          lobby_id: fk(Sequelize, 'lobbies', { allowNull: false, onDelete: 'CASCADE' }),
          user_id: fk(Sequelize, 'users', { allowNull: false, onDelete: 'CASCADE' }),
          nickname: { type: Sequelize.STRING(32), allowNull: false },
          status: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'active' },
          is_host: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          is_ready: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          seat_number: { type: Sequelize.INTEGER, allowNull: true },
          socket_id: { type: Sequelize.STRING(64), allowNull: true },
          disconnected_at: { type: Sequelize.DATE, allowNull: true },
          eliminated_in_round: { type: Sequelize.INTEGER, allowNull: true },
          revealed_attributes: {
            type: Sequelize.ARRAY(Sequelize.STRING(32)),
            allowNull: false,
            defaultValue: Sequelize.literal("'{}'::varchar(32)[]"),
          },
          ...timestamps(Sequelize),
        },
        opts
      );
      await queryInterface.sequelize.query(
        "ALTER TABLE players ADD CONSTRAINT players_status_check CHECK (status IN ('active', 'eliminated', 'spectator', 'disconnected'))",
        opts
      );
      await queryInterface.addIndex('players', ['lobby_id', 'user_id'], {
        ...opts,
        unique: true,
        name: 'players_lobby_id_user_id_unique',
      });
      await queryInterface.addIndex('players', ['lobby_id', 'seat_number'], {
        ...opts,
        unique: true,
        name: 'players_lobby_id_seat_number_unique',
      });
      await queryInterface.addIndex('players', ['user_id'], { ...opts, name: 'players_user_id_idx' });

      await queryInterface.createTable(
        'player_characters',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          player_id: { ...fk(Sequelize, 'players', { allowNull: false, onDelete: 'CASCADE' }), unique: true },
          profession_id: fk(Sequelize, 'professions'),
          biology_id: fk(Sequelize, 'biologies'),
          health_condition_id: fk(Sequelize, 'health_conditions'),
          hobby_id: fk(Sequelize, 'hobbies'),
          skill_id: fk(Sequelize, 'skills'),
          trait_id: fk(Sequelize, 'traits'),
          phobia_id: fk(Sequelize, 'phobias'),
          personal_item_id: fk(Sequelize, 'personal_items'),
          age: { type: Sequelize.INTEGER, allowNull: true },
          snapshot: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
          ...timestamps(Sequelize),
        },
        opts
      );

      await queryInterface.createTable(
        'player_action_cards',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          player_id: fk(Sequelize, 'players', { allowNull: false, onDelete: 'CASCADE' }),
          action_card_id: fk(Sequelize, 'action_cards'),
          card_snapshot: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
          is_used: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          used_in_round: { type: Sequelize.INTEGER, allowNull: true },
          used_at: { type: Sequelize.DATE, allowNull: true },
          use_result: { type: Sequelize.JSONB, allowNull: true },
          ...timestamps(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('player_action_cards', ['player_id'], {
        ...opts,
        name: 'player_action_cards_player_id_idx',
      });

      // ── Game flow ────────────────────────────────────────────────
      await queryInterface.createTable(
        'votes',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          lobby_id: fk(Sequelize, 'lobbies', { allowNull: false, onDelete: 'CASCADE' }),
          round_number: { type: Sequelize.INTEGER, allowNull: false },
          voter_id: fk(Sequelize, 'players', { allowNull: false, onDelete: 'CASCADE' }),
          target_id: fk(Sequelize, 'players', { allowNull: false, onDelete: 'CASCADE' }),
          vote_weight: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
          ...timestamps(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('votes', ['lobby_id', 'round_number', 'voter_id'], {
        ...opts,
        unique: true,
        name: 'votes_lobby_round_voter_unique',
      });
      await queryInterface.addIndex('votes', ['lobby_id', 'round_number', 'target_id'], {
        ...opts,
        name: 'votes_lobby_round_target_idx',
      });

      await queryInterface.createTable(
        'game_rounds',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          lobby_id: fk(Sequelize, 'lobbies', { allowNull: false, onDelete: 'CASCADE' }),
          round_number: { type: Sequelize.INTEGER, allowNull: false },
          phase: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'discussion' },
          eliminated_player_id: fk(Sequelize, 'players'),
          event_id: fk(Sequelize, 'game_events'),
          event_snapshot: { type: Sequelize.JSONB, allowNull: true },
          vote_results: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
          started_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
          ended_at: { type: Sequelize.DATE, allowNull: true },
          ...timestamps(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('game_rounds', ['lobby_id', 'round_number'], {
        ...opts,
        unique: true,
        name: 'game_rounds_lobby_round_unique',
      });

      await queryInterface.createTable(
        'chat_messages',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          lobby_id: fk(Sequelize, 'lobbies', { allowNull: false, onDelete: 'CASCADE' }),
          player_id: fk(Sequelize, 'players'),
          type: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'chat' },
          channel: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'main' },
          content: { type: Sequelize.TEXT, allowNull: false, defaultValue: '' },
          metadata: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
          ...timestamps(Sequelize),
        },
        opts
      );
      await queryInterface.sequelize.query(
        "ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_type_check CHECK (type IN ('chat', 'system', 'event', 'vote'))",
        opts
      );
      await queryInterface.sequelize.query(
        "ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_channel_check CHECK (channel IN ('main', 'spectators'))",
        opts
      );
      await queryInterface.addIndex('chat_messages', ['lobby_id', 'channel', 'created_at'], {
        ...opts,
        name: 'chat_messages_lobby_channel_created_idx',
      });

      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  async down({ context: { queryInterface } }) {
    const t = await queryInterface.sequelize.transaction();
    try {
      const tables = [
        'chat_messages',
        'game_rounds',
        'votes',
        'player_action_cards',
        'player_characters',
        'players',
        'lobbies',
        'game_settings',
        ...[...DICTIONARY_TABLES].reverse(),
        'users',
      ];
      for (const table of tables) {
        await queryInterface.dropTable(table, { transaction: t, cascade: true });
      }
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },
};

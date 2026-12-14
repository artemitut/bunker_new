'use strict';

const path = require('path');
const data = require('./data');
const { isLocalized } = require('./data/localized');

const BACKEND = path.resolve(__dirname, '../../backend/src');
const { LOCALES } = require(path.join(BACKEND, 'utils/constants'));
const { assertLocalizedJson } = require(path.join(BACKEND, 'models/helpers'));

/** Ключ advisory-блокування PostgreSQL, щоб два процеси не сидили одночасно. */
const SEED_LOCK_KEY = 482910374;

const CODE_PATTERN = /^[a-z0-9_]{2,64}$/;

/** Поля, які мусять бути локалізовані для кожної моделі (окрім name/description). */
const EXTRA_LOCALIZED_FIELDS = { Phobia: ['trigger'] };

/**
 * Розгортає L('…','…','…') у колонки `<field>_uk|_en|_de`.
 */
function toRow(record) {
  const row = {};
  for (const [key, value] of Object.entries(record)) {
    if (isLocalized(value)) {
      for (const locale of LOCALES) row[`${key}_${locale}`] = value[locale];
    } else {
      row[key] = value;
    }
  }
  return row;
}

function checkLocalized(problems, where, field, value) {
  if (!isLocalized(value)) {
    problems.push(`${where}: "${field}" must be defined with L(uk, en, de)`);
    return;
  }
  for (const locale of LOCALES) {
    if (typeof value[locale] !== 'string' || value[locale].trim() === '') {
      problems.push(`${where}: "${field}_${locale}" is empty`);
    }
  }
}

/**
 * Перевіряє початкові дані без звернення до БД: кількість, унікальність кодів,
 * наявність усіх трьох мов, посилання між довідниками, коректність налаштувань.
 * @returns {string[]} список проблем (порожній, якщо все гаразд)
 */
function validateSeedData(models) {
  const problems = [];
  const codesByModel = {};

  for (const { model, label, minCount, records } of data.dictionaries) {
    if (!models[model]) {
      problems.push(`${label}: model "${model}" is not registered`);
      continue;
    }
    if (records.length < minCount) problems.push(`${label}: expected at least ${minCount} records, got ${records.length}`);

    const codes = new Set();
    const namesByLocale = Object.fromEntries(LOCALES.map((locale) => [locale, new Map()]));
    records.forEach((record, index) => {
      const where = `${label}[${index}] (${record.code || 'no code'})`;
      if (!CODE_PATTERN.test(record.code || '')) problems.push(`${where}: invalid code`);
      if (codes.has(record.code)) problems.push(`${where}: duplicate code`);
      codes.add(record.code);

      // Назви мають бути унікальними в межах довідника кожною мовою, інакше гравці їх не розрізнять
      if (isLocalized(record.name)) {
        for (const locale of LOCALES) {
          const key = String(record.name[locale] || '').trim().toLowerCase();
          if (!key) continue;
          const seen = namesByLocale[locale].get(key);
          if (seen) problems.push(`${where}: name_${locale} "${record.name[locale]}" duplicates ${seen}`);
          else namesByLocale[locale].set(key, record.code);
        }
      }

      for (const field of ['name', 'description', ...(EXTRA_LOCALIZED_FIELDS[model] || [])]) {
        checkLocalized(problems, where, field, record[field]);
      }
      for (const jsonField of ['extra_data', 'effect_data']) {
        if (record[jsonField] !== undefined) {
          try {
            assertLocalizedJson(record[jsonField], jsonField);
          } catch (err) {
            problems.push(`${where}: ${err.message}`);
          }
        }
      }
      for (const [key, value] of Object.entries(record)) {
        if (value && typeof value === 'object' && !Array.isArray(value) && !isLocalized(value)
          && !['extra_data', 'effect_data'].includes(key)) {
          problems.push(`${where}: field "${key}" is an object but not a localized value`);
        }
      }
    });
    codesByModel[model] = codes;
  }

  // Посилання між довідниками
  const skillCodes = codesByModel.Skill || new Set();
  const professionCodes = codesByModel.Profession || new Set();
  const disasters = data.dictionaries.find((d) => d.model === 'Disaster');
  for (const disaster of disasters ? disasters.records : []) {
    for (const code of disaster.required_skills || []) {
      if (!skillCodes.has(code)) problems.push(`disasters (${disaster.code}): unknown skill code "${code}"`);
    }
  }
  for (const { model, label } of [{ model: 'BunkerEvent', label: 'bunker_events' }, { model: 'GameEvent', label: 'game_events' }]) {
    const events = data.dictionaries.find((d) => d.model === model);
    for (const event of events ? events.records : []) {
      const effect = event.effect_data || {};
      for (const code of effect.profession_codes || []) {
        if (!professionCodes.has(code)) problems.push(`${label} (${event.code}): unknown profession code "${code}"`);
      }
      for (const code of effect.skill_codes || []) {
        if (!skillCodes.has(code)) problems.push(`${label} (${event.code}): unknown skill code "${code}"`);
      }
    }
  }

  // Налаштування
  const keys = new Set();
  data.settings.forEach((setting, index) => {
    const where = `game_settings[${index}] (${setting.key || 'no key'})`;
    if (!CODE_PATTERN.test(setting.key || '')) problems.push(`${where}: invalid key`);
    if (keys.has(setting.key)) problems.push(`${where}: duplicate key`);
    keys.add(setting.key);
    checkLocalized(problems, where, 'description', setting.description);
    try {
      models.GameSetting.validateValue(setting.value_type, setting.constraints, setting.value);
    } catch (err) {
      problems.push(`${where}: ${err.message}`);
    }
  });
  const order = data.settings.find((s) => s.key === 'attribute_reveal_order');
  if (order && order.value[0] !== 'profession') {
    problems.push('game_settings (attribute_reveal_order): profession must be revealed first');
  }
  const minPlayers = data.settings.find((s) => s.key === 'min_players');
  const maxPlayers = data.settings.find((s) => s.key === 'max_players');
  if (minPlayers && maxPlayers && minPlayers.value > maxPlayers.value) {
    problems.push('game_settings: min_players must not exceed max_players');
  }

  return problems;
}

/**
 * Перевіряє кожен запис валідаторами моделі Sequelize (переліки, діапазони, JSONB) без звернення до БД.
 * Ловить помилки, які інакше проявилися б лише під час bulkCreate.
 * @returns {Promise<string[]>} список проблем (порожній, якщо все гаразд)
 */
async function validateSeedModels(models) {
  const problems = [];
  for (const { model, label, records } of data.dictionaries) {
    const Model = models[model];
    if (!Model) continue;
    for (const record of records) {
      try {
        await Model.build(toRow(record)).validate();
      } catch (err) {
        const details = Array.isArray(err.errors) ? err.errors.map((e) => e.message).join('; ') : err.message;
        problems.push(`${label} (${record.code}): ${details}`);
      }
    }
  }
  return problems;
}

async function seedAdmin(models, config, logger, transaction) {
  const { User, sequelize } = models;
  const { username, password, email } = config.admin;

  const existing = await User.scope('withPassword').findOne({
    where: sequelize.where(sequelize.fn('LOWER', sequelize.col('username')), username.toLowerCase()),
    transaction,
  });
  if (existing) {
    if (existing.role !== 'admin') {
      logger.warn(`Seed: user "${existing.username}" exists but is not an admin; role left unchanged`);
    }
    return { created: 0, existing: 1 };
  }

  if (!password) {
    throw new Error('ADMIN_PASSWORD must be set in the environment to create the administrator account');
  }

  let adminEmail = email || null;
  if (adminEmail) {
    const emailTaken = await User.count({ where: { email: adminEmail.toLowerCase() }, transaction });
    if (emailTaken) {
      logger.warn(`Seed: email ${adminEmail} is already used; administrator is created without email`);
      adminEmail = null;
    }
  }

  await User.create(
    {
      username,
      email: adminEmail,
      password_hash: await User.hashPassword(password),
      role: 'admin',
      is_guest: false,
      locale: config.defaultLocale,
      avatar_color: '#e5484d',
    },
    { transaction }
  );
  logger.info(`Seed: administrator "${username}" created`);
  return { created: 1, existing: 0 };
}

async function seedDictionary(Model, records, transaction) {
  const codes = records.map((record) => record.code);
  const existingRows = await Model.findAll({ attributes: ['code'], where: { code: codes }, transaction });
  const existingCodes = new Set(existingRows.map((row) => row.code));
  const missing = records.filter((record) => !existingCodes.has(record.code));

  if (missing.length > 0) {
    await Model.bulkCreate(missing.map(toRow), { validate: true, transaction });
  }
  return { created: missing.length, existing: existingCodes.size };
}

async function seedSettings(GameSetting, settings, transaction) {
  const keys = settings.map((setting) => setting.key);
  const existingRows = await GameSetting.findAll({ attributes: ['key'], where: { key: keys }, transaction });
  const existingKeys = new Set(existingRows.map((row) => row.key));
  const missing = settings.filter((setting) => !existingKeys.has(setting.key));

  if (missing.length > 0) {
    await GameSetting.bulkCreate(
      missing.map((setting) => toRow({ is_editable: true, ...setting })),
      { validate: true, transaction }
    );
  }
  return { created: missing.length, existing: existingKeys.size };
}

/**
 * Ідемпотентний сидер: створює лише відсутні записи (за `code` / `key` / `username`),
 * ніколи не перезаписує зміни, зроблені адміністратором. Повторний запуск нічого не дублює.
 */
async function runSeeds({ models, config, logger }) {
  const problems = [...validateSeedData(models), ...(await validateSeedModels(models))];
  if (problems.length > 0) {
    throw new Error(`Seed data is invalid:\n - ${problems.join('\n - ')}`);
  }

  const { sequelize } = models;
  const summary = await sequelize.transaction(async (transaction) => {
    await sequelize.query('SELECT pg_advisory_xact_lock(:key)', {
      replacements: { key: SEED_LOCK_KEY },
      transaction,
    });

    const result = { users: await seedAdmin(models, config, logger, transaction) };
    for (const { model, label, records } of data.dictionaries) {
      result[label] = await seedDictionary(models[model], records, transaction);
    }
    result.game_settings = await seedSettings(models.GameSetting, data.settings, transaction);
    return result;
  });

  const created = Object.values(summary).reduce((sum, item) => sum + item.created, 0);
  const details = Object.entries(summary)
    .map(([table, { created: c, existing }]) => `${table}: +${c} (${existing} existing)`)
    .join(', ');
  logger.info(`Seed finished: ${created} new record(s). ${details}`);
  return summary;
}

module.exports = { runSeeds, validateSeedData, validateSeedModels, toRow, SEED_LOCK_KEY };

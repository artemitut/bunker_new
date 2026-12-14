'use strict';

const { LOCALES } = require('../../utils/constants');

const LOCALIZED_KEY = /^(.+)_(uk|en|de)$/;

/** Параметр-ключ для i18n: клієнт перекладе назву поля мовою адміністратора. */
const fieldLabel = (name) => ({ key: `admin.fields.${name}` });

function issue(field, code, params = {}) {
  return { field, code, params: { field: fieldLabel(field), ...params } };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Шукає в JSON локалізовані поля (`*_uk|_en|_de`), у яких бракує хоча б однієї мови
 * або значення порожнє. Повертає шляхи відсутніх ключів, наприклад `["message_de", "options[0].label_en"]`.
 */
function findMissingLocalizedKeys(value, path = '') {
  const missing = [];
  if (Array.isArray(value)) {
    value.forEach((item, index) => missing.push(...findMissingLocalizedKeys(item, `${path}[${index}]`)));
    return missing;
  }
  if (!isPlainObject(value)) return missing;
  const bases = new Set();
  for (const [key, child] of Object.entries(value)) {
    const match = LOCALIZED_KEY.exec(key);
    if (match) bases.add(match[1]);
    missing.push(...findMissingLocalizedKeys(child, path ? `${path}.${key}` : key));
  }
  for (const base of bases) {
    for (const locale of LOCALES) {
      const text = value[`${base}_${locale}`];
      if (typeof text !== 'string' || text.trim() === '') missing.push(`${path ? `${path}.` : ''}${base}_${locale}`);
    }
  }
  return missing;
}

function parseNumber(raw) {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string' && raw.trim() !== '') return Number(raw.trim().replace(',', '.'));
  return Number.NaN;
}

/**
 * Перевіряє і нормалізує одне поле. Повертає { value } або { error }.
 */
function normalizeField(field, raw, name = field.name) {
  switch (field.type) {
    case 'string':
    case 'localized':
    case 'localized_text': {
      if (raw === null || raw === undefined) raw = '';
      if (typeof raw !== 'string' && typeof raw !== 'number') return { error: issue(name, 'admin.validation.invalid') };
      const value = String(raw).trim();
      if (field.maxLength && value.length > field.maxLength) {
        return { error: issue(name, 'admin.validation.max_length', { max: field.maxLength }) };
      }
      if (field.pattern && !new RegExp(field.pattern).test(value)) return { error: issue(name, 'admin.validation.code') };
      if (field.type === 'string' && field.required && value === '') return { error: issue(name, 'admin.validation.required') };
      return { value };
    }
    case 'integer': {
      const value = parseNumber(raw);
      if (!Number.isInteger(value)) return { error: issue(name, 'admin.validation.integer') };
      if ((field.min !== undefined && value < field.min) || (field.max !== undefined && value > field.max)) {
        return { error: issue(name, 'admin.validation.range', { min: field.min, max: field.max }) };
      }
      return { value };
    }
    case 'decimal': {
      const value = parseNumber(raw);
      if (!Number.isFinite(value)) return { error: issue(name, 'admin.validation.number') };
      if ((field.min !== undefined && value < field.min) || (field.max !== undefined && value > field.max)) {
        return { error: issue(name, 'admin.validation.range', { min: field.min, max: field.max }) };
      }
      return { value: Math.round(value * 100) / 100 };
    }
    case 'boolean': {
      if (typeof raw === 'boolean') return { value: raw };
      if (raw === 'true' || raw === 1 || raw === '1') return { value: true };
      if (raw === 'false' || raw === 0 || raw === '0') return { value: false };
      return { error: issue(name, 'admin.validation.boolean') };
    }
    case 'enum': {
      if (!field.options.includes(raw)) return { error: issue(name, 'admin.validation.one_of') };
      return { value: raw };
    }
    case 'json': {
      let value = raw;
      if (typeof value === 'string') {
        try {
          value = value.trim() === '' ? {} : JSON.parse(value);
        } catch (err) {
          return { error: issue(name, 'admin.form.json_invalid') };
        }
      }
      if (value === null || value === undefined) value = {};
      if (!isPlainObject(value)) return { error: issue(name, 'admin.validation.json_object') };
      if (JSON.stringify(value).length > 20000) return { error: issue(name, 'admin.validation.max_length', { max: 20000 }) };
      const missing = findMissingLocalizedKeys(value);
      if (missing.length) return { error: issue(name, 'admin.form.json_missing_locales', { keys: missing.slice(0, 10) }) };
      return { value };
    }
    case 'code_list': {
      if (!Array.isArray(raw) || raw.some((item) => typeof item !== 'string' || !/^[a-z0-9_]{2,64}$/.test(item))) {
        return { error: issue(name, 'admin.validation.invalid') };
      }
      return { value: Array.from(new Set(raw)) };
    }
    default:
      return { error: issue(name, 'admin.validation.invalid') };
  }
}

/**
 * Перевіряє тіло запиту довідника.
 * partial = true (PATCH): перевіряються лише передані поля;
 * partial = false (POST, PUT): обов'язкові поля мають бути присутні.
 * Невідомі поля ігноруються (білий список зі схеми).
 * @returns {{ values: object, errors: object[] }}
 */
function sanitizeDictionaryPayload(schema, body, { partial = false } = {}) {
  const input = isPlainObject(body) ? body : {};
  const values = {};
  const errors = [];

  for (const field of schema.fields) {
    if (field.type === 'localized' || field.type === 'localized_text') {
      for (const locale of LOCALES) {
        const name = `${field.name}_${locale}`;
        const present = Object.prototype.hasOwnProperty.call(input, name);
        if (!present) {
          if (!partial && field.required) {
            errors.push(issue(name, 'admin.form.field_required_lang', { language: locale.toUpperCase() }));
          }
          continue;
        }
        const result = normalizeField(field, input[name], name);
        if (result.error) errors.push(result.error);
        else if (field.required && result.value === '') {
          errors.push(issue(name, 'admin.form.field_required_lang', { language: locale.toUpperCase() }));
        } else values[name] = result.value;
      }
      continue;
    }

    const present = Object.prototype.hasOwnProperty.call(input, field.name) && input[field.name] !== undefined;
    if (!present) {
      if (!partial && field.required) errors.push(issue(field.name, 'admin.validation.required'));
      continue;
    }
    const result = normalizeField(field, input[field.name]);
    if (result.error) errors.push(result.error);
    else values[field.name] = result.value;
  }

  return { values, errors };
}

module.exports = { sanitizeDictionaryPayload, findMissingLocalizedKeys, issue, fieldLabel, isPlainObject };

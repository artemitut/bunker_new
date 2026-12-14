#!/usr/bin/env node
'use strict';

/**
 * Збірка статики: public/ → dist/.
 * Перевіряє, що locales/uk.json, en.json, de.json мають однаковий набір ключів
 * і що кожен ключ data-i18n у HTML існує в усіх трьох мовах.
 */

const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, 'public');
const DIST = path.join(__dirname, 'dist');
const LOCALES = ['uk', 'en', 'de'];

function flatten(obj, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) flatten(value, full, out);
    else out[full] = value;
  }
  return out;
}

function listFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

function validateLocales() {
  const problems = [];
  const dictionaries = {};
  for (const locale of LOCALES) {
    const file = path.join(SRC, 'locales', `${locale}.json`);
    dictionaries[locale] = flatten(JSON.parse(fs.readFileSync(file, 'utf8')));
  }
  const reference = new Set(Object.keys(dictionaries.uk));
  for (const locale of LOCALES) {
    const keys = new Set(Object.keys(dictionaries[locale]));
    for (const key of reference) if (!keys.has(key)) problems.push(`${locale}.json: missing key "${key}"`);
    for (const key of keys) if (!reference.has(key)) problems.push(`${locale}.json: extra key "${key}" (absent in uk.json)`);
    for (const [key, value] of Object.entries(dictionaries[locale])) {
      if (typeof value !== 'string' || value.trim() === '') problems.push(`${locale}.json: empty value for "${key}"`);
    }
  }

  const attrPattern = /data-i18n(?:-[a-z-]+)?="([^"]+)"/g;
  for (const file of listFiles(SRC).filter((f) => f.endsWith('.html'))) {
    const html = fs.readFileSync(file, 'utf8');
    for (const match of html.matchAll(attrPattern)) {
      if (!reference.has(match[1])) problems.push(`${path.relative(SRC, file)}: unknown i18n key "${match[1]}"`);
    }
  }
  return problems;
}

function build() {
  const problems = validateLocales();
  if (problems.length) {
    process.stderr.write(`Locale validation failed:\n - ${problems.join('\n - ')}\n`);
    process.exit(1);
  }
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.cpSync(SRC, DIST, { recursive: true });
  process.stdout.write(`Frontend built: ${listFiles(DIST).length} file(s) in ${path.relative(process.cwd(), DIST) || DIST}\n`);
}

build();

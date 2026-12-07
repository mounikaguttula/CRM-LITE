const dateTimeUtils = require('./dateTimeUtils');

const CORE_METADATA_KEYS = new Set([
  'id',
  'organization_id',
  'object_type_id',
  'owner_id',
  'created_at',
  'updated_at',
  'created_by',
  'updated_by',
  'parent_id',
  'secondary_parent_id',
]);

/**
 * Sanitizes PostgREST `.or()` filter values by stripping filter-tree control characters.
 * @param {string} val
 * @param {number} [maxLen=200]
 * @returns {string}
 */
const sanitizePostgrestFilter = (val, maxLen = 200) =>
  String(val || '').replace(/[,()\\]/g, '').trim().slice(0, maxLen);

/**
 * Escapes SQL ILIKE wildcard characters (`\`, `%`, `_`) and enforces a maximum search length.
 * @param {string} val
 * @param {number} [maxLen=200]
 * @returns {string}
 */
const escapeIlikePattern = (val, maxLen = 200) =>
  String(val || '')
    .trim()
    .slice(0, maxLen)
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_');

/**
 * Strips fields marked `canRead: false` in Field-Level Security from a record payload.
 * @param {Object} record
 * @param {Array} fields
 * @param {Object} fieldPermissions
 * @returns {Object}
 */
const stripUnreadableFields = (record, fields = [], fieldPermissions = {}) => {
  if (!record || typeof record !== 'object' || !fieldPermissions || !Array.isArray(fields) || fields.length === 0) {
    return record;
  }

  const unreadableNames = new Set();
  for (const f of fields) {
    const fp = fieldPermissions[f.id];
    if (fp && fp.canRead === false) {
      const n1 = f.name ? String(f.name) : null;
      const n2 = f.api_name ? String(f.api_name) : null;
      if (n1 && !CORE_METADATA_KEYS.has(n1)) unreadableNames.add(n1);
      if (n2 && !CORE_METADATA_KEYS.has(n2)) unreadableNames.add(n2);
    }
  }

  if (unreadableNames.size === 0) return record;

  const sanitized = { ...record };
  for (const key of unreadableNames) {
    delete sanitized[key];
  }
  if (sanitized.data && typeof sanitized.data === 'object' && !Array.isArray(sanitized.data)) {
    const cleanData = { ...sanitized.data };
    for (const key of unreadableNames) {
      delete cleanData[key];
    }
    sanitized.data = cleanData;
  }
  return sanitized;
};

/**
 * Removes fields marked non-writable (`canCreate: false` or `canUpdate: false`) from incoming payloads.
 * @param {Object} payload
 * @param {Array} fields
 * @param {Object} fieldPermissions
 * @param {'create'|'update'} [mode='create']
 * @returns {Object}
 */
const enforceWritableFields = (payload, fields = [], fieldPermissions = {}, mode = 'create') => {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !fieldPermissions || !Array.isArray(fields) || fields.length === 0) {
    return payload;
  }

  const permProp = mode === 'update' ? 'canUpdate' : 'canCreate';
  const blockedNames = new Set();
  for (const f of fields) {
    const fp = fieldPermissions[f.id];
    if (fp && fp[permProp] === false) {
      const n1 = f.name ? String(f.name) : null;
      const n2 = f.api_name ? String(f.api_name) : null;
      if (n1 && !CORE_METADATA_KEYS.has(n1)) blockedNames.add(n1);
      if (n2 && !CORE_METADATA_KEYS.has(n2)) blockedNames.add(n2);
    }
  }

  if (blockedNames.size === 0) return payload;

  const sanitized = { ...payload };
  for (const key of blockedNames) {
    delete sanitized[key];
  }
  if (sanitized.data && typeof sanitized.data === 'object' && !Array.isArray(sanitized.data)) {
    const cleanData = { ...sanitized.data };
    for (const key of blockedNames) {
      delete cleanData[key];
    }
    sanitized.data = cleanData;
  }
  return sanitized;
};

/**
 * Parses formatted currency, magnitude-suffixed (K/M/B/T), and locale-grouped numeric strings.
 * @param {*} val
 * @returns {number|null}
 */
const parseNumericValue = (val) => {
  if (typeof val === 'number') return isFinite(val) ? val : null;
  if (val === null || val === undefined) return null;
  let s = String(val).trim();
  if (s === '' || dateTimeUtils.isPlaceholder(s)) return null;

  let isNegative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    isNegative = true;
    s = s.slice(1, -1).trim();
  } else if (s.startsWith('-')) {
    isNegative = true;
    s = s.slice(1).trim();
  }

  const currencyMatch = s.match(/^(\$|£|€|₹|¥|[A-Za-z]{3})\s*/);
  if (currencyMatch) {
    s = s.slice(currencyMatch[0].length).trim();
    if (!isNegative && s.startsWith('-')) {
      isNegative = true;
      s = s.slice(1).trim();
    }
  }

  let multiplier = 1;
  const suffixMatch = s.match(/([kmbtsKMBTS])$/);
  if (suffixMatch) {
    const suf = suffixMatch[1].toUpperCase();
    if (suf === 'K') multiplier = 1e3;
    else if (suf === 'M') multiplier = 1e6;
    else if (suf === 'B') multiplier = 1e9;
    else if (suf === 'T') multiplier = 1e12;
    s = s.slice(0, -1).trim();
  }

  if (s.includes('-')) return null;

  const isFormattedNumber = /^(\d{1,2}(,\d{2})*,\d{3}|\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(s);
  if (!isFormattedNumber) {
    return null;
  }

  const cleanStr = s.replace(/,/g, '');
  const num = Number(cleanStr);
  if (isNaN(num) || !isFinite(num)) return null;

  return isNegative ? -(num * multiplier) : (num * multiplier);
};

module.exports = {
  CORE_METADATA_KEYS,
  sanitizePostgrestFilter,
  escapeIlikePattern,
  stripUnreadableFields,
  enforceWritableFields,
  parseNumericValue,
};

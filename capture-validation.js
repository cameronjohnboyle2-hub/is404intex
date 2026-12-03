// IS 403: Server validation, decimal normalization, cursor, hashing, and calendar helpers
// for configurable field capture templates, records, and metrics.
const { createHash } = require('node:crypto');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,79}$/;
const FIELD_TYPES = ['text', 'number', 'date', 'boolean', 'choice'];
const MAX_FIELDS_PER_FORM = 30;
const MAX_OPTIONS_PER_CHOICE = 20;
const MAX_TITLE_LEN = 120;
const MAX_LABEL_LEN = 80;
const MAX_HELP_LEN = 240;
const MAX_UNIT_LEN = 24;
const MAX_TEXT_ANSWER_LEN = 500;
const MAX_NOTE_LEN = 2000;
const MAX_REVIEW_REASON_LEN = 500;
const MAX_NUMERIC_ABS = 1_000_000_000;
const MAX_REPORT_DAYS = 366;

// Fixed UUIDs for fictional starter templates (WASH cross-field rule stays
// independent of display label edits).
const SEED_IDS = Object.freeze({
  schoolFeeTemplateId: '11111111-1111-4111-8111-111111111101',
  schoolFeeVersionId: '11111111-1111-4111-8111-111111111102',
  schoolNameFieldId: '11111111-1111-4111-8111-111111111201',
  studentsSupportedFieldId: '11111111-1111-4111-8111-111111111202',
  feeAmountFieldId: '11111111-1111-4111-8111-111111111203',

  washTemplateId: '22222222-2222-4222-8222-222222222101',
  washVersionId: '22222222-2222-4222-8222-222222222102',
  washStationRefFieldId: '22222222-2222-4222-8222-222222222201',
  washTapsCheckedFieldId: '22222222-2222-4222-8222-222222222202',
  washTapsWorkingFieldId: '22222222-2222-4222-8222-222222222203',
  washConditionFieldId: '22222222-2222-4222-8222-222222222204',
  washConditionGoodOptId: '22222222-2222-4222-8222-222222222301',
  washConditionNeedsAttentionOptId: '22222222-2222-4222-8222-222222222302',
  washConditionOutOfServiceOptId: '22222222-2222-4222-8222-222222222303',
});

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

function isValidCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function solomonToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Pacific/Guadalcanal',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const byType = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${byType.year}-${byType.month}-${byType.day}`;
}

function solomonCurrentMonthRange(now = new Date()) {
  const today = solomonToday(now);
  const [year, month] = today.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return {
    from: `${year}-${mm}-01`,
    to: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

function diffDaysInclusive(from, to) {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.floor((end - start) / 86_400_000) + 1;
}

// Single shared canonical decimal normalizer (max 2 decimal places, |x| <= 1e9, no trailing zeros).
function normalizeDecimalAnswer(raw, { integerOnly = false } = {}) {
  if (raw === '' || raw === null || raw === undefined) return { omitted: true };
  let str;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { error: 'Enter a valid number.' };
    str = String(raw);
  } else if (typeof raw === 'string') {
    str = raw.trim();
    if (!str) return { omitted: true };
  } else {
    return { error: 'Enter a valid number.' };
  }

  if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(str)) {
    return { error: 'Enter a valid decimal number.' };
  }
  const negative = str.startsWith('-');
  const unsigned = negative ? str.slice(1) : str;
  const [rawInt, rawFrac = ''] = unsigned.split('.');
  if (rawFrac.length > 2) {
    return { error: 'Use at most two decimal places.' };
  }
  const intPart = rawInt.replace(/^0+(?=\d)/, '') || '0';
  const fracPart = rawFrac.replace(/0+$/, '');
  if (integerOnly && fracPart.length > 0) {
    return { error: 'Enter a whole number without decimals.' };
  }
  const canonical = (intPart === '0' && !fracPart)
    ? '0'
    : `${negative ? '-' : ''}${intPart}${fracPart ? `.${fracPart}` : ''}`;

  const numeric = Number(canonical);
  if (!Number.isFinite(numeric) || Math.abs(numeric) > MAX_NUMERIC_ABS) {
    return { error: 'Number must be between -1,000,000,000 and 1,000,000,000.' };
  }
  return { omitted: false, value: canonical, numeric };
}

function validateAllowedKeys(obj, allowedKeys, contextLabel) {
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.includes(key)) {
      return `Unexpected property "${key}" in ${contextLabel}.`;
    }
  }
  return null;
}

function validateFieldDefinitions(fields) {
  if (!Array.isArray(fields)) {
    return { error: 'Fields must be an array.', fields: { fields: 'Fields must be an array.' } };
  }
  if (fields.length > MAX_FIELDS_PER_FORM) {
    return {
      error: `Use at most ${MAX_FIELDS_PER_FORM} fields per form.`,
      fields: { fields: `Maximum ${MAX_FIELDS_PER_FORM} fields per form.` },
    };
  }

  const normalized = [];
  const seenIds = new Set();
  const seenLabels = new Set();
  const allowedFieldKeys = ['id', 'label', 'helpText', 'type', 'required', 'unit', 'integerOnly', 'options'];

  for (let i = 0; i < fields.length; i++) {
    const raw = fields[i];
    if (!isPlainObject(raw)) {
      return { error: `Field #${i + 1} must be an object.`, fields: { [`fields.${i}`]: 'Invalid field shape.' } };
    }
    const unexpected = validateAllowedKeys(raw, allowedFieldKeys, `field #${i + 1}`);
    if (unexpected) {
      return { error: unexpected, fields: { [`fields.${i}`]: unexpected } };
    }
    if (!isUuid(raw.id)) {
      return { error: `Field #${i + 1} requires a valid UUID.`, fields: { [`fields.${i}.id`]: 'Invalid field UUID.' } };
    }
    const id = raw.id.trim().toLowerCase();
    if (seenIds.has(id)) {
      return { error: `Duplicate field ID in form.`, fields: { [`fields.${i}.id`]: 'Duplicate field ID.' } };
    }
    seenIds.add(id);

    if (typeof raw.label !== 'string' || !raw.label.trim() || raw.label.trim().length > MAX_LABEL_LEN) {
      return {
        error: `Field #${i + 1} label must be 1-${MAX_LABEL_LEN} characters.`,
        fields: { [`fields.${i}.label`]: `Enter a label (1-${MAX_LABEL_LEN} characters).` },
      };
    }
    const label = raw.label.trim();
    const labelKey = label.toLowerCase();
    if (seenLabels.has(labelKey)) {
      return {
        error: `Duplicate field label "${label}".`,
        fields: { [`fields.${i}.label`]: 'Field labels must be unique within a form.' },
      };
    }
    seenLabels.add(labelKey);

    const helpText = raw.helpText == null ? '' : raw.helpText;
    if (typeof helpText !== 'string' || helpText.trim().length > MAX_HELP_LEN) {
      return {
        error: `Field "${label}" help text must be at most ${MAX_HELP_LEN} characters.`,
        fields: { [`fields.${i}.helpText`]: `Use at most ${MAX_HELP_LEN} characters.` },
      };
    }

    if (!FIELD_TYPES.includes(raw.type)) {
      return {
        error: `Field "${label}" has unsupported type.`,
        fields: { [`fields.${i}.type`]: `Type must be one of ${FIELD_TYPES.join(', ')}.` },
      };
    }

    if (typeof raw.required !== 'boolean') {
      return {
        error: `Field "${label}" required flag must be boolean.`,
        fields: { [`fields.${i}.required`]: 'Required must be true or false.' },
      };
    }

    const clean = {
      id,
      label,
      helpText: helpText.trim(),
      type: raw.type,
      required: raw.required,
    };

    if (raw.type === 'number') {
      if (raw.unit !== undefined && raw.unit !== null) {
        if (typeof raw.unit !== 'string' || raw.unit.trim().length > MAX_UNIT_LEN) {
          return {
            error: `Field "${label}" unit must be at most ${MAX_UNIT_LEN} characters.`,
            fields: { [`fields.${i}.unit`]: `Use at most ${MAX_UNIT_LEN} characters.` },
          };
        }
        if (raw.unit.trim()) clean.unit = raw.unit.trim();
      }
      if (raw.integerOnly !== undefined) {
        if (typeof raw.integerOnly !== 'boolean') {
          return {
            error: `Field "${label}" integerOnly must be boolean.`,
            fields: { [`fields.${i}.integerOnly`]: 'integerOnly must be true or false.' },
          };
        }
        clean.integerOnly = raw.integerOnly;
      } else {
        clean.integerOnly = false;
      }
      if (raw.options !== undefined) {
        return { error: `Number field "${label}" cannot include options.`, fields: { [`fields.${i}`]: 'Unexpected options on number field.' } };
      }
    } else if (raw.type === 'choice') {
      if (raw.unit !== undefined || raw.integerOnly !== undefined) {
        return { error: `Choice field "${label}" cannot include number properties.`, fields: { [`fields.${i}`]: 'Unexpected number properties on choice field.' } };
      }
      if (!Array.isArray(raw.options) || raw.options.length < 1 || raw.options.length > MAX_OPTIONS_PER_CHOICE) {
        return {
          error: `Choice field "${label}" needs 1-${MAX_OPTIONS_PER_CHOICE} options.`,
          fields: { [`fields.${i}.options`]: `Provide 1-${MAX_OPTIONS_PER_CHOICE} options.` },
        };
      }
      const seenOptIds = new Set();
      const seenOptLabels = new Set();
      const cleanOpts = [];
      for (let j = 0; j < raw.options.length; j++) {
        const opt = raw.options[j];
        if (!isPlainObject(opt)) {
          return { error: `Choice option #${j + 1} in "${label}" must be an object.`, fields: { [`fields.${i}.options.${j}`]: 'Invalid option.' } };
        }
        const optUnexpected = validateAllowedKeys(opt, ['id', 'label'], `option #${j + 1} in "${label}"`);
        if (optUnexpected) {
          return { error: optUnexpected, fields: { [`fields.${i}.options.${j}`]: optUnexpected } };
        }
        if (!isUuid(opt.id)) {
          return { error: `Option #${j + 1} in "${label}" needs a valid UUID.`, fields: { [`fields.${i}.options.${j}.id`]: 'Invalid option UUID.' } };
        }
        const optId = opt.id.trim().toLowerCase();
        if (seenOptIds.has(optId)) {
          return { error: `Duplicate option ID in "${label}".`, fields: { [`fields.${i}.options.${j}.id`]: 'Duplicate option ID.' } };
        }
        seenOptIds.add(optId);
        if (typeof opt.label !== 'string' || !opt.label.trim() || opt.label.trim().length > MAX_LABEL_LEN) {
          return { error: `Option label in "${label}" must be 1-${MAX_LABEL_LEN} characters.`, fields: { [`fields.${i}.options.${j}.label`]: `Enter 1-${MAX_LABEL_LEN} characters.` } };
        }
        const optLabel = opt.label.trim();
        const optLabelKey = optLabel.toLowerCase();
        if (seenOptLabels.has(optLabelKey)) {
          return { error: `Duplicate choice label "${optLabel}" in "${label}".`, fields: { [`fields.${i}.options.${j}.label`]: 'Option labels must be unique within a choice list.' } };
        }
        seenOptLabels.add(optLabelKey);
        cleanOpts.push({ id: optId, label: optLabel });
      }
      clean.options = cleanOpts;
    } else {
      if (raw.unit !== undefined || raw.integerOnly !== undefined || raw.options !== undefined) {
        return { error: `Field "${label}" has unexpected properties for type ${raw.type}.`, fields: { [`fields.${i}`]: 'Unexpected property for field type.' } };
      }
    }

    normalized.push(clean);
  }

  return { normalized };
}

function validateAndNormalizeRecordPayload(body, versionRow) {
  if (!isPlainObject(body)) {
    return { error: 'Submission body must be a JSON object.' };
  }
  const allowedKeys = ['clientSubmissionId', 'kind', 'templateVersionId', 'visitDate', 'answers', 'note'];
  const unexpected = validateAllowedKeys(body, allowedKeys, 'submission');
  if (unexpected) return { error: unexpected };

  const fieldErrors = {};
  if (typeof body.clientSubmissionId !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(body.clientSubmissionId.trim())) {
    fieldErrors.clientSubmissionId = 'Valid clientSubmissionId is required.';
  }
  if (!['form', 'note'].includes(body.kind)) {
    fieldErrors.kind = 'Kind must be form or note.';
  }
  if (!isValidCalendarDate(body.visitDate)) {
    fieldErrors.visitDate = 'Enter a valid calendar date (YYYY-MM-DD).';
  }
  if (body.note !== undefined && body.note !== null && typeof body.note !== 'string') {
    fieldErrors.note = 'Note must be text.';
  }
  const cleanNote = typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null;
  if (cleanNote && cleanNote.length > MAX_NOTE_LEN) {
    fieldErrors.note = `Keep notes at most ${MAX_NOTE_LEN} characters.`;
  }

  if (body.kind === 'note') {
    if (body.templateVersionId !== null && body.templateVersionId !== undefined) {
      fieldErrors.templateVersionId = 'Notes cannot specify a template version.';
    }
    if (body.answers !== undefined && (!isPlainObject(body.answers) || Object.keys(body.answers).length > 0)) {
      fieldErrors.answers = 'Notes cannot include structured form answers.';
    }
    if (!cleanNote) {
      fieldErrors.note = 'Enter note text before saving.';
    }
    if (Object.keys(fieldErrors).length) {
      return { error: 'Please check the highlighted note details.', fields: fieldErrors };
    }
    return {
      normalized: {
        clientSubmissionId: body.clientSubmissionId.trim(),
        kind: 'note',
        templateVersionId: null,
        visitDate: body.visitDate,
        answers: {},
        note: cleanNote,
      },
    };
  }

  // kind === 'form'
  if (!isUuid(body.templateVersionId)) {
    fieldErrors.templateVersionId = 'Valid form templateVersionId is required.';
  }
  if (!isPlainObject(body.answers)) {
    fieldErrors.answers = 'Answers must be an object.';
  }
  if (Object.keys(fieldErrors).length) {
    return { error: 'Please check the highlighted form details.', fields: fieldErrors };
  }
  if (!versionRow) {
    return { notFound: 'The selected form version was not found.' };
  }
  if (versionRow.state !== 'published') {
    return { error: 'Draft form versions cannot accept field submissions.' };
  }

  const schemaFields = Array.isArray(versionRow.fields) ? versionRow.fields : [];
  const schemaById = new Map(schemaFields.map(f => [f.id, f]));
  for (const key of Object.keys(body.answers)) {
    if (!schemaById.has(key)) {
      fieldErrors[`answers.${key}`] = 'Unknown form field.';
    }
  }

  const normalizedAnswers = {};
  for (const field of schemaFields) {
    const rawVal = body.answers[field.id];
    const missing = rawVal === undefined || rawVal === null || (typeof rawVal === 'string' && !rawVal.trim());

    if (field.type === 'text') {
      if (missing) {
        if (field.required) fieldErrors[`answers.${field.id}`] = `Enter ${field.label}.`;
        continue;
      }
      if (typeof rawVal !== 'string') {
        fieldErrors[`answers.${field.id}`] = `${field.label} must be text.`;
        continue;
      }
      const trimmed = rawVal.trim();
      if (trimmed.length > MAX_TEXT_ANSWER_LEN) {
        fieldErrors[`answers.${field.id}`] = `${field.label} must be at most ${MAX_TEXT_ANSWER_LEN} characters.`;
        continue;
      }
      normalizedAnswers[field.id] = trimmed;
    } else if (field.type === 'number') {
      if (missing) {
        if (field.required) fieldErrors[`answers.${field.id}`] = `Enter ${field.label}.`;
        continue;
      }
      const parsed = normalizeDecimalAnswer(rawVal, { integerOnly: field.integerOnly === true });
      if (parsed.error) {
        fieldErrors[`answers.${field.id}`] = parsed.error;
        continue;
      }
      if (!parsed.omitted) normalizedAnswers[field.id] = parsed.value;
    } else if (field.type === 'date') {
      if (missing) {
        if (field.required) fieldErrors[`answers.${field.id}`] = `Choose ${field.label}.`;
        continue;
      }
      if (!isValidCalendarDate(rawVal)) {
        fieldErrors[`answers.${field.id}`] = `Enter a valid date (YYYY-MM-DD) for ${field.label}.`;
        continue;
      }
      normalizedAnswers[field.id] = rawVal;
    } else if (field.type === 'boolean') {
      if (rawVal === undefined || rawVal === null || rawVal === '') {
        if (field.required) fieldErrors[`answers.${field.id}`] = `Choose Yes or No for ${field.label}.`;
        continue;
      }
      if (typeof rawVal !== 'boolean') {
        fieldErrors[`answers.${field.id}`] = `${field.label} must be true or false.`;
        continue;
      }
      normalizedAnswers[field.id] = rawVal;
    } else if (field.type === 'choice') {
      if (missing) {
        if (field.required) fieldErrors[`answers.${field.id}`] = `Select an option for ${field.label}.`;
        continue;
      }
      if (typeof rawVal !== 'string' || !(field.options || []).some(opt => opt.id === rawVal)) {
        fieldErrors[`answers.${field.id}`] = `Choose a valid option for ${field.label}.`;
        continue;
      }
      normalizedAnswers[field.id] = rawVal;
    }
  }

  // Seeded WASH rule using fixed field UUIDs (independent of display label edits).
  const checkedRaw = normalizedAnswers[SEED_IDS.washTapsCheckedFieldId];
  const workingRaw = normalizedAnswers[SEED_IDS.washTapsWorkingFieldId];
  if (checkedRaw !== undefined) {
    const n = Number(checkedRaw);
    if (!Number.isInteger(n) || n < 0) {
      fieldErrors[`answers.${SEED_IDS.washTapsCheckedFieldId}`] = 'Taps checked must be 0 or greater.';
    }
  }
  if (workingRaw !== undefined) {
    const n = Number(workingRaw);
    if (!Number.isInteger(n) || n < 0) {
      fieldErrors[`answers.${SEED_IDS.washTapsWorkingFieldId}`] = 'Taps working must be 0 or greater.';
    }
  }
  if (checkedRaw !== undefined && workingRaw !== undefined) {
    if (Number(workingRaw) > Number(checkedRaw)) {
      fieldErrors[`answers.${SEED_IDS.washTapsWorkingFieldId}`] = 'Working taps cannot exceed taps checked.';
    }
  }

  if (Object.keys(normalizedAnswers).length === 0 && !cleanNote) {
    fieldErrors._form = 'Enter at least one answer or a note before submitting this form.';
  }

  if (Object.keys(fieldErrors).length) {
    return { error: 'Please correct the highlighted form answers.', fields: fieldErrors };
  }

  return {
    normalized: {
      clientSubmissionId: body.clientSubmissionId.trim(),
      kind: 'form',
      templateVersionId: versionRow.id,
      visitDate: body.visitDate,
      answers: normalizedAnswers,
      note: cleanNote,
    },
  };
}

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

function hashRecordPayload(normalized) {
  return createHash('sha256').update(canonicalJson(normalized)).digest('hex');
}

function encodeCursor(receivedAt, id) {
  const iso = receivedAt instanceof Date ? receivedAt.toISOString() : String(receivedAt);
  return Buffer.from(JSON.stringify({ receivedAt: iso, id }), 'utf8').toString('base64url');
}

function decodeCursor(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || raw.length > 256) return { invalid: true };
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!isPlainObject(parsed) || typeof parsed.receivedAt !== 'string' || !isUuid(parsed.id)) {
      return { invalid: true };
    }
    const ms = Date.parse(parsed.receivedAt);
    if (!Number.isFinite(ms)) return { invalid: true };
    return { receivedAt: new Date(ms).toISOString(), id: parsed.id.toLowerCase() };
  } catch {
    return { invalid: true };
  }
}

function summarizePublishDiff(previousFields, nextFields) {
  const prevById = new Map((previousFields || []).map(f => [f.id, f]));
  const nextById = new Map((nextFields || []).map(f => [f.id, f]));
  const added = [];
  const removed = [];
  const renamed = [];

  for (const field of nextFields || []) {
    const prior = prevById.get(field.id);
    if (!prior) added.push({ id: field.id, label: field.label });
    else if (prior.label !== field.label) renamed.push({ id: field.id, from: prior.label, to: field.label });
  }
  for (const field of previousFields || []) {
    if (!nextById.has(field.id)) removed.push({ id: field.id, label: field.label });
  }
  return { added, removed, renamed };
}

function validateMetricInput(body, templateFieldsById) {
  if (!isPlainObject(body)) return { error: 'Metric payload must be an object.' };
  const allowed = ['name', 'templateId', 'operation', 'numericFieldId', 'groupBy', 'groupFieldId', 'expectedRevision'];
  const unexpected = validateAllowedKeys(body, allowed, 'metric');
  if (unexpected) return { error: unexpected };

  const fields = {};
  if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > MAX_TITLE_LEN) {
    fields.name = `Enter a metric name (1-${MAX_TITLE_LEN} characters).`;
  }
  if (!isUuid(body.templateId)) {
    fields.templateId = 'Choose a valid form template.';
  }
  if (!['count', 'sum'].includes(body.operation)) {
    fields.operation = 'Operation must be count or sum.';
  }
  if (!['none', 'choice', 'week', 'month'].includes(body.groupBy)) {
    fields.groupBy = 'Grouping must be none, choice, week, or month.';
  }

  let numericFieldId = null;
  if (body.operation === 'sum') {
    if (!isUuid(body.numericFieldId)) {
      fields.numericFieldId = 'Choose a numeric field to sum.';
    } else {
      numericFieldId = body.numericFieldId.trim().toLowerCase();
      const target = templateFieldsById?.get(numericFieldId);
      if (templateFieldsById && (!target || target.type !== 'number')) {
        fields.numericFieldId = 'Selected field must be a number field on this template.';
      }
    }
  } else if (body.numericFieldId !== undefined && body.numericFieldId !== null && body.numericFieldId !== '') {
    fields.numericFieldId = 'Count metrics cannot select a numeric field.';
  }

  let groupFieldId = null;
  if (body.groupBy === 'choice') {
    if (!isUuid(body.groupFieldId)) {
      fields.groupFieldId = 'Choose a category field for choice grouping.';
    } else {
      groupFieldId = body.groupFieldId.trim().toLowerCase();
      const target = templateFieldsById?.get(groupFieldId);
      if (templateFieldsById && (!target || target.type !== 'choice')) {
        fields.groupFieldId = 'Selected grouping field must be a choice field on this template.';
      }
    }
  } else if (body.groupFieldId !== undefined && body.groupFieldId !== null && body.groupFieldId !== '') {
    fields.groupFieldId = 'Grouping field applies only when grouping by choice.';
  }

  if (Object.keys(fields).length) {
    return { error: 'Please check the highlighted metric settings.', fields };
  }

  return {
    normalized: {
      name: body.name.trim(),
      templateId: body.templateId.trim().toLowerCase(),
      operation: body.operation,
      numericFieldId,
      groupBy: body.groupBy,
      groupFieldId,
    },
  };
}

function starterSeedDefinitions() {
  return [
    {
      id: SEED_IDS.schoolFeeTemplateId,
      slug: 'school-fee-support',
      versionId: SEED_IDS.schoolFeeVersionId,
      title: 'School-fee support',
      fields: [
        {
          id: SEED_IDS.schoolNameFieldId,
          label: 'School name',
          helpText: 'Name of the school visited or supported (fictional example).',
          type: 'text',
          required: false,
        },
        {
          id: SEED_IDS.studentsSupportedFieldId,
          label: 'Students supported',
          helpText: 'Whole number of students included in this fee record.',
          type: 'number',
          required: false,
          integerOnly: true,
        },
        {
          id: SEED_IDS.feeAmountFieldId,
          label: 'Fee amount',
          helpText: 'Total amount recorded in Solomon Islands dollars.',
          type: 'number',
          required: false,
          unit: 'SBD',
          integerOnly: false,
        },
      ],
    },
    {
      id: SEED_IDS.washTemplateId,
      slug: 'water-wash',
      versionId: SEED_IDS.washVersionId,
      title: 'Water & WASH',
      fields: [
        {
          id: SEED_IDS.washStationRefFieldId,
          label: 'Station reference',
          helpText: 'Short reference or site name for the wash station.',
          type: 'text',
          required: false,
        },
        {
          id: SEED_IDS.washTapsCheckedFieldId,
          label: 'Taps checked',
          helpText: 'How many taps or outlets were checked at the station.',
          type: 'number',
          required: false,
          integerOnly: true,
        },
        {
          id: SEED_IDS.washTapsWorkingFieldId,
          label: 'Taps working',
          helpText: 'How many checked taps were working cleanly.',
          type: 'number',
          required: false,
          integerOnly: true,
        },
        {
          id: SEED_IDS.washConditionFieldId,
          label: 'Station condition',
          helpText: 'Overall condition observed during this visit.',
          type: 'choice',
          required: false,
          options: [
            { id: SEED_IDS.washConditionGoodOptId, label: 'Good' },
            { id: SEED_IDS.washConditionNeedsAttentionOptId, label: 'Needs attention' },
            { id: SEED_IDS.washConditionOutOfServiceOptId, label: 'Out of service' },
          ],
        },
      ],
    },
  ];
}

module.exports = {
  UUID_RE,
  SLUG_RE,
  FIELD_TYPES,
  MAX_FIELDS_PER_FORM,
  MAX_OPTIONS_PER_CHOICE,
  MAX_TITLE_LEN,
  MAX_LABEL_LEN,
  MAX_HELP_LEN,
  MAX_UNIT_LEN,
  MAX_TEXT_ANSWER_LEN,
  MAX_NOTE_LEN,
  MAX_REVIEW_REASON_LEN,
  MAX_NUMERIC_ABS,
  MAX_REPORT_DAYS,
  SEED_IDS,
  isPlainObject,
  isUuid,
  isValidCalendarDate,
  solomonToday,
  solomonCurrentMonthRange,
  diffDaysInclusive,
  normalizeDecimalAnswer,
  validateFieldDefinitions,
  validateAndNormalizeRecordPayload,
  canonicalJson,
  hashRecordPayload,
  encodeCursor,
  decodeCursor,
  summarizePublishDiff,
  validateMetricInput,
  starterSeedDefinitions,
};

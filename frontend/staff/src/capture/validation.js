// IS 403: Shared React validation helpers mirror backend rules so private offline drafts can be checked before sync.

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const FIELD_TYPES = ['text', 'number', 'date', 'boolean', 'choice'];
export const MAX_FIELDS_PER_FORM = 30;
export const MAX_OPTIONS_PER_CHOICE = 20;
export const MAX_LABEL_LEN = 80;
export const MAX_HELP_LEN = 240;
export const MAX_UNIT_LEN = 24;
export const MAX_TEXT_ANSWER_LEN = 500;
export const MAX_NOTE_LEN = 2000;
export const MAX_REVIEW_REASON_LEN = 500;
export const MAX_NUMERIC_ABS = 1_000_000_000;
export const MAX_REPORT_DAYS = 366;

export const SEED_IDS = Object.freeze({
  washTapsCheckedFieldId: '22222222-2222-4222-8222-222222222202',
  washTapsWorkingFieldId: '22222222-2222-4222-8222-222222222203',
});

export function newUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function isValidCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function solomonToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Pacific/Guadalcanal',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const byType = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${byType.year}-${byType.month}-${byType.day}`;
}

export function solomonCurrentMonthRange(now = new Date()) {
  const today = solomonToday(now);
  const [year, month] = today.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return {
    from: `${year}-${mm}-01`,
    to: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function normalizeDecimalInput(raw, { integerOnly = false } = {}) {
  if (raw === '' || raw === null || raw === undefined) return { omitted: true };
  const str = String(raw).trim();
  if (!str) return { omitted: true };
  if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(str)) {
    return { error: 'Enter a valid decimal number.' };
  }
  const negative = str.startsWith('-');
  const unsigned = negative ? str.slice(1) : str;
  const [rawInt, rawFrac = ''] = unsigned.split('.');
  if (rawFrac.length > 2) return { error: 'Use at most two decimal places.' };
  const intPart = rawInt.replace(/^0+(?=\d)/, '') || '0';
  const fracPart = rawFrac.replace(/0+$/, '');
  if (integerOnly && fracPart.length > 0) return { error: 'Enter a whole number without decimals.' };
  const canonical = (intPart === '0' && !fracPart)
    ? '0'
    : `${negative ? '-' : ''}${intPart}${fracPart ? `.${fracPart}` : ''}`;
  const numeric = Number(canonical);
  if (!Number.isFinite(numeric) || Math.abs(numeric) > MAX_NUMERIC_ABS) {
    return { error: 'Number must be between -1,000,000,000 and 1,000,000,000.' };
  }
  return { omitted: false, value: canonical, numeric };
}

export function validateCaptureFormInputs(formVersion, visitDate, rawAnswers, noteText) {
  const errors = {};
  if (!isValidCalendarDate(visitDate)) {
    errors.visitDate = 'Enter a valid visit date (YYYY-MM-DD).';
  }
  const cleanNote = typeof noteText === 'string' && noteText.trim() ? noteText.trim() : null;
  if (cleanNote && cleanNote.length > MAX_NOTE_LEN) {
    errors.note = `Keep notes at most ${MAX_NOTE_LEN} characters.`;
  }

  const normalizedAnswers = {};
  const fields = Array.isArray(formVersion?.fields) ? formVersion.fields : [];

  for (const field of fields) {
    const rawVal = rawAnswers?.[field.id];
    const missing = rawVal === undefined || rawVal === null || (typeof rawVal === 'string' && !rawVal.trim());
    if (field.type === 'text') {
      if (missing) {
        if (field.required) errors[`answers.${field.id}`] = `Enter ${field.label}.`;
        continue;
      }
      const trimmed = String(rawVal).trim();
      if (trimmed.length > MAX_TEXT_ANSWER_LEN) {
        errors[`answers.${field.id}`] = `Use at most ${MAX_TEXT_ANSWER_LEN} characters.`;
        continue;
      }
      normalizedAnswers[field.id] = trimmed;
    } else if (field.type === 'number') {
      if (missing) {
        if (field.required) errors[`answers.${field.id}`] = `Enter ${field.label}.`;
        continue;
      }
      const parsed = normalizeDecimalInput(rawVal, { integerOnly: field.integerOnly === true });
      if (parsed.error) {
        errors[`answers.${field.id}`] = parsed.error;
        continue;
      }
      if (!parsed.omitted) normalizedAnswers[field.id] = parsed.value;
    } else if (field.type === 'date') {
      if (missing) {
        if (field.required) errors[`answers.${field.id}`] = `Choose ${field.label}.`;
        continue;
      }
      if (!isValidCalendarDate(String(rawVal))) {
        errors[`answers.${field.id}`] = `Enter a valid date for ${field.label}.`;
        continue;
      }
      normalizedAnswers[field.id] = String(rawVal);
    } else if (field.type === 'boolean') {
      if (rawVal === undefined || rawVal === null || rawVal === '') {
        if (field.required) errors[`answers.${field.id}`] = `Choose Yes or No for ${field.label}.`;
        continue;
      }
      if (typeof rawVal !== 'boolean') {
        errors[`answers.${field.id}`] = `Choose Yes or No for ${field.label}.`;
        continue;
      }
      normalizedAnswers[field.id] = rawVal;
    } else if (field.type === 'choice') {
      if (missing) {
        if (field.required) errors[`answers.${field.id}`] = `Select an option for ${field.label}.`;
        continue;
      }
      if (!(field.options || []).some(opt => opt.id === rawVal)) {
        errors[`answers.${field.id}`] = `Select a valid option for ${field.label}.`;
        continue;
      }
      normalizedAnswers[field.id] = rawVal;
    }
  }

  // Seeded WASH rule independent of display labels
  const checkedVal = normalizedAnswers[SEED_IDS.washTapsCheckedFieldId];
  const workingVal = normalizedAnswers[SEED_IDS.washTapsWorkingFieldId];
  if (checkedVal !== undefined) {
    const n = Number(checkedVal);
    if (!Number.isInteger(n) || n < 0) errors[`answers.${SEED_IDS.washTapsCheckedFieldId}`] = 'Taps checked must be 0 or greater.';
  }
  if (workingVal !== undefined) {
    const n = Number(workingVal);
    if (!Number.isInteger(n) || n < 0) errors[`answers.${SEED_IDS.washTapsWorkingFieldId}`] = 'Taps working must be 0 or greater.';
  }
  if (checkedVal !== undefined && workingVal !== undefined && Number(workingVal) > Number(checkedVal)) {
    errors[`answers.${SEED_IDS.washTapsWorkingFieldId}`] = 'Working taps cannot exceed taps checked.';
  }

  if (Object.keys(normalizedAnswers).length === 0 && !cleanNote) {
    errors._form = 'Enter at least one answer or an optional note before reviewing.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    answers: normalizedAnswers,
    note: cleanNote,
  };
}

export function validateCaptureNoteInputs(visitDate, noteText) {
  const errors = {};
  if (!isValidCalendarDate(visitDate)) {
    errors.visitDate = 'Enter a valid visit date (YYYY-MM-DD).';
  }
  const cleanNote = typeof noteText === 'string' && noteText.trim() ? noteText.trim() : '';
  if (!cleanNote) {
    errors.note = 'Enter a note before continuing.';
  } else if (cleanNote.length > MAX_NOTE_LEN) {
    errors.note = `Keep notes at most ${MAX_NOTE_LEN} characters.`;
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
    note: cleanNote,
  };
}

export function validateTemplateDraft(title, fields) {
  const errors = {};
  const trimmedTitle = typeof title === 'string' ? title.trim() : '';
  if (!trimmedTitle || trimmedTitle.length > 120) {
    errors.title = 'Enter a form title (1-120 characters).';
  }
  if (!Array.isArray(fields) || fields.length > MAX_FIELDS_PER_FORM) {
    errors.fields = `Use at most ${MAX_FIELDS_PER_FORM} fields.`;
    return { valid: false, errors };
  }
  const seenLabels = new Set();
  fields.forEach((f, idx) => {
    const lbl = (f.label || '').trim();
    if (!lbl || lbl.length > MAX_LABEL_LEN) {
      errors[`fields.${idx}.label`] = `Enter field label (1-${MAX_LABEL_LEN} characters).`;
    } else if (seenLabels.has(lbl.toLowerCase())) {
      errors[`fields.${idx}.label`] = 'Duplicate field label in form.';
    } else {
      seenLabels.add(lbl.toLowerCase());
    }
    if ((f.helpText || '').trim().length > MAX_HELP_LEN) {
      errors[`fields.${idx}.helpText`] = `Help text max ${MAX_HELP_LEN} characters.`;
    }
    if (f.type === 'number' && (f.unit || '').trim().length > MAX_UNIT_LEN) {
      errors[`fields.${idx}.unit`] = `Unit max ${MAX_UNIT_LEN} characters.`;
    }
    if (f.type === 'choice') {
      if (!Array.isArray(f.options) || f.options.length < 1 || f.options.length > MAX_OPTIONS_PER_CHOICE) {
        errors[`fields.${idx}.options`] = `Need 1-${MAX_OPTIONS_PER_CHOICE} choices.`;
      } else {
        const seenOpts = new Set();
        f.options.forEach((o, oi) => {
          const ol = (o.label || '').trim();
          if (!ol || ol.length > MAX_LABEL_LEN) {
            errors[`fields.${idx}.options.${oi}.label`] = 'Enter option label.';
          } else if (seenOpts.has(ol.toLowerCase())) {
            errors[`fields.${idx}.options.${oi}.label`] = 'Duplicate option label.';
          } else {
            seenOpts.add(ol.toLowerCase());
          }
        });
      }
    }
  });
  return { valid: Object.keys(errors).length === 0, errors };
}

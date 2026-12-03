// IS 403: Optional server voice adapter with schema-bounded Pijin extraction; manual capture remains the available fallback.
// Default CAPTURE_VOICE_MODE=off; fixture mode runs locally only for testing.
const { sendError } = require('./api-errors');
const { isUuid, normalizeDecimalAnswer, isValidCalendarDate, SEED_IDS } = require('./capture-validation');

const MAX_AUDIO_BYTES = 100 * 1024; // 100 KiB
const MAX_CLIP_SECONDS = 20;
const PROVIDER_TIMEOUT_MS = 5000;
const RATE_WINDOW_MS = 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 10;

const NUMBER_WORDS = {
  zero: 0, nating: 0,
  one: 1, wan: 1, wanfala: 1,
  two: 2, tu: 2, tufala: 2,
  three: 3, tri: 3, trifala: 3,
  four: 4, fo: 4, fofala: 4,
  five: 5, faev: 5, faef: 5,
  six: 6, sikis: 6,
  seven: 7, sevenfala: 7,
  eight: 8, eit: 8,
  nine: 9, naen: 9,
  ten: 10, tenfala: 10,
  twenty: 20, twenti: 20,
  fifty: 50, fifti: 50,
  hundred: 100, handred: 100,
};

function resolveVoiceConfig(env = process.env) {
  // IS 403: Keep audio disabled on AWS until Lex approves its provider, consent, and CSP path.
  if (env.DATABASE_TARGET === 'aws') {
    return { enabled: false, mode: 'off', ready: false, simulated: false, language: 'pis_Latn', maxSeconds: MAX_CLIP_SECONDS, maxBytes: MAX_AUDIO_BYTES };
  }
  const raw = String(env.CAPTURE_VOICE_MODE || 'off').trim().toLowerCase();
  if (raw === 'fixture') {
    if (env.NODE_ENV === 'production') {
      return { enabled: false, mode: 'off', ready: false, simulated: false, language: 'pis_Latn', maxSeconds: MAX_CLIP_SECONDS, maxBytes: MAX_AUDIO_BYTES };
    }
    return { enabled: true, mode: 'fixture', ready: true, simulated: true, language: 'pis_Latn', maxSeconds: MAX_CLIP_SECONDS, maxBytes: MAX_AUDIO_BYTES };
  }
  if (raw === 'pilot') {
    const providerUrl = (env.CAPTURE_VOICE_PROVIDER_URL || '').trim();
    const ready = providerUrl.startsWith('https://') || providerUrl.startsWith('http://127.0.0.1') || providerUrl.startsWith('http://localhost');
    return {
      enabled: ready,
      mode: ready ? 'pilot' : 'off',
      ready,
      simulated: false,
      providerUrl: ready ? providerUrl : null,
      language: 'pis_Latn',
      maxSeconds: MAX_CLIP_SECONDS,
      maxBytes: MAX_AUDIO_BYTES,
    };
  }
  return { enabled: false, mode: 'off', ready: false, simulated: false, language: 'pis_Latn', maxSeconds: MAX_CLIP_SECONDS, maxBytes: MAX_AUDIO_BYTES };
}

function captureUnavailable(res) {
  return res.status(503).set('Cache-Control', 'no-store').json({
    error: 'The capture database is unavailable or needs setup.',
    code: 'CAPTURE_UNAVAILABLE',
  });
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findNumberMatches(clause) {
  const results = [];
  const digitMatches = [...clause.matchAll(/(?<!\d)-?\d+(?:\.\d{1,2})?(?!\d)/g)];
  for (const m of digitMatches) {
    results.push({ raw: m[0], num: Number(m[0]), evidence: m[0] });
  }
  const wordRegex = new RegExp(`\\b(${Object.keys(NUMBER_WORDS).join('|')})\\b`, 'gi');
  for (const m of clause.matchAll(wordRegex)) {
    const val = NUMBER_WORDS[m[1].toLowerCase()];
    if (val !== undefined) results.push({ raw: String(val), num: val, evidence: m[1] });
  }
  return results;
}

// Separate server-side extractor: quotes exact transcript substrings, rejects
// conflicting duplicates, and leaves ambiguous fields blank.
function extractSuggestions(transcript, fields) {
  if (typeof transcript !== 'string' || !transcript.trim() || !Array.isArray(fields)) {
    return [];
  }
  const text = transcript.trim();
  const candidatesByField = new Map();
  const addCandidate = (fieldId, value, evidenceText) => {
    if (!evidenceText || !text.toLowerCase().includes(evidenceText.toLowerCase())) return;
    if (!candidatesByField.has(fieldId)) candidatesByField.set(fieldId, []);
    candidatesByField.get(fieldId).push({ fieldId, value, evidenceText });
  };

  // Split transcript into short clauses so numeric matches stay tied to adjacent keywords.
  const clauses = text.split(/[,;\n]+|\band\b|\bmo\b/gi).map(c => c.trim()).filter(Boolean);

  // Identify words shared across multiple number/boolean fields so generic words
  // (e.g. "taps" in "Taps checked" & "Taps working") don't collide across fields.
  const tokenFreq = new Map();
  const fieldTokens = (field) => field.label.toLowerCase().split(/\s+/).filter(w => w.length >= 3);
  for (const field of fields) {
    if (field.type !== 'number' && field.type !== 'boolean') continue;
    for (const tok of new Set(fieldTokens(field))) {
      tokenFreq.set(tok, (tokenFreq.get(tok) || 0) + 1);
    }
  }
  const matchesFieldInClause = (field, lowerClause) => {
    const tokens = fieldTokens(field);
    if (!tokens.length) return false;
    if (lowerClause.includes(field.label.toLowerCase())) return true;
    const unique = tokens.filter(t => tokenFreq.get(t) === 1);
    if (unique.length) return unique.every(t => lowerClause.includes(t));
    return tokens.every(t => lowerClause.includes(t));
  };

  for (const field of fields) {
    if (field.type === 'choice' && Array.isArray(field.options)) {
      for (const opt of field.options) {
        const re = new RegExp(`\\b${escapeRegex(opt.label)}\\b`, 'i');
        const m = re.exec(text);
        if (m) addCandidate(field.id, opt.id, m[0]);
      }
    } else if (field.type === 'number') {
      for (const clause of clauses) {
        if (!matchesFieldInClause(field, clause.toLowerCase())) continue;
        const nums = findNumberMatches(clause);
        if (nums.length === 1) {
          const parsed = normalizeDecimalAnswer(nums[0].raw, { integerOnly: field.integerOnly === true });
          if (!parsed.error && !parsed.omitted) {
            addCandidate(field.id, parsed.value, clause);
          }
        }
      }
    } else if (field.type === 'date') {
      const m = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(text);
      if (m && isValidCalendarDate(m[1])) {
        addCandidate(field.id, m[1], m[1]);
      }
    } else if (field.type === 'boolean') {
      for (const clause of clauses) {
        if (!matchesFieldInClause(field, clause.toLowerCase())) continue;
        if (/\b(yes|true|i gat|olsem ia)\b/i.test(clause)) addCandidate(field.id, true, clause);
        else if (/\b(no|false|nogat)\b/i.test(clause)) addCandidate(field.id, false, clause);
      }
    } else if (field.type === 'text') {
      const labelEsc = escapeRegex(field.label);
      const patterns = [
        new RegExp(`\\b(?:${labelEsc}|station|school)\\s*(?::|\\bis\\b|\\bem\\b)\\s*([A-Za-z0-9][A-Za-z0-9'\\- ]{1,50})`, 'i'),
        new RegExp(`\\b(?:${labelEsc}|station|school)\\s+([A-Z][A-Za-z0-9'\\- ]{1,50})`),
      ];
      for (const re of patterns) {
        const m = re.exec(text);
        if (m && m[1]?.trim() && !/\bor\b/i.test(m[1])) {
          addCandidate(field.id, m[1].trim(), m[0].trim());
          break;
        }
      }
    }
  }

  // Filter out conflicting duplicates; deduplicate identical values.
  const suggestions = [];
  for (const [fieldId, list] of candidatesByField.entries()) {
    const distinctValues = new Set(list.map(x => String(x.value)));
    if (distinctValues.size === 1) {
      suggestions.push(list[0]);
    }
  }

  // Preserve WASH domain rule on extracted pair: if working > checked, discard conflicting numeric fill.
  const checked = suggestions.find(s => s.fieldId === SEED_IDS.washTapsCheckedFieldId);
  const working = suggestions.find(s => s.fieldId === SEED_IDS.washTapsWorkingFieldId);
  if (checked && working && Number(working.value) > Number(checked.value)) {
    return suggestions.filter(s => s.fieldId !== SEED_IDS.washTapsCheckedFieldId && s.fieldId !== SEED_IDS.washTapsWorkingFieldId);
  }

  return suggestions;
}

function scriptedFixtureTranscript(versionRow, fixtureHint) {
  const fields = Array.isArray(versionRow.fields) ? versionRow.fields : [];
  if (fixtureHint === 'ambiguous') {
    return 'Visitem station tufala or trifala taps i wok nogud.';
  }
  if (fixtureHint === 'conflicting') {
    return 'Taps checked 3, taps working 2, wait no taps working 5.';
  }
  if (fixtureHint === 'school_fee' || fields.some(f => f.id === SEED_IDS.studentsSupportedFieldId)) {
    return 'School Honiara Community High, 4 students supported, fee amount 240 SBD.';
  }
  if (fields.some(f => f.id === SEED_IDS.washTapsCheckedFieldId)) {
    return 'Station Honiara East Pump, 3 taps checked, 2 taps working, condition Needs attention.';
  }
  const firstLabel = fields[0]?.label || 'Record';
  return `${firstLabel} checked at visit today.`;
}

function attachVoiceRoutes(router, express, pool, requireUse, isSameOrigin) {
  const inFlightByStaff = new Set();
  const windowsByStaff = new Map();

  function checkRateLimit(staffId) {
    const now = Date.now();
    const entry = windowsByStaff.get(staffId);
    if (!entry || entry.resetAt <= now) {
      if (windowsByStaff.size >= 500) {
        const oldestKey = windowsByStaff.keys().next().value;
        windowsByStaff.delete(oldestKey);
      }
      windowsByStaff.set(staffId, { count: 1, resetAt: now + RATE_WINDOW_MS });
      return 0;
    }
    if (entry.count >= MAX_REQUESTS_PER_WINDOW) {
      return Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    }
    entry.count += 1;
    return 0;
  }

  router.get('/voice/status', requireUse, (_req, res) => {
    const cfg = resolveVoiceConfig();
    res.set('Cache-Control', 'no-store').json({
      enabled: cfg.enabled,
      mode: cfg.mode,
      ready: cfg.ready,
      simulated: cfg.simulated,
      language: cfg.language,
      maxSeconds: cfg.maxSeconds,
      maxBytes: cfg.maxBytes,
    });
  });

  // Route-scoped raw audio or transcript extraction parser (100 KiB hard cap).
  const rawVoiceParser = express.raw({
    type: (req) => /^audio\/webm\b/i.test(req.headers['content-type'] || ''),
    limit: MAX_AUDIO_BYTES,
  });
  const jsonExtractParser = express.json({ limit: '8kb' });

  router.post(
    '/voice/:templateVersionId',
    requireUse,
    (req, res, next) => {
      if (!isSameOrigin(req, req.headers.origin)) {
        return sendError(res, 403, 'Request origin could not be verified.');
      }
      const cfg = resolveVoiceConfig();
      if (!cfg.enabled) {
        return sendError(res, 503, 'Pijin voice transcription is turned off.');
      }
      if (!isUuid(req.params.templateVersionId)) {
        return sendError(res, 400, 'Select a valid published form before starting voice input.');
      }
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      if (contentType.startsWith('application/json')) {
        return jsonExtractParser(req, res, next);
      }
      if (!contentType.startsWith('audio/webm')) {
        return sendError(res, 400, 'Send a mono audio/webm clip (up to 100 KiB).');
      }
      const declaredLen = Number(req.headers['content-length'] || 0);
      if (declaredLen > MAX_AUDIO_BYTES) {
        return sendError(res, 413, 'Voice clip exceeds the 100 KiB (20 second) limit.');
      }
      return rawVoiceParser(req, res, next);
    },
    async (req, res) => {
      const cfg = resolveVoiceConfig();
      const staffId = req.localStaff.staff_id;
      if (inFlightByStaff.has(staffId)) {
        return sendError(res, 429, 'Wait for your current voice clip to finish before starting another.');
      }
      const retryAfter = checkRateLimit(staffId);
      if (retryAfter > 0) {
        res.set('Retry-After', String(retryAfter));
        return sendError(res, 429, 'Too many voice requests. Continue by hand or wait a moment.');
      }

      inFlightByStaff.add(staffId);
      try {
        const versionRes = await pool.query(`
          SELECT v.id, v.state, v.fields, v.title, ct.archived_at
          FROM srca_demo.capture_template_version v
          JOIN srca_demo.capture_template ct ON ct.id = v.template_id
          WHERE v.id = $1
        `, [req.params.templateVersionId.toLowerCase()]);

        if (!versionRes.rowCount) {
          return sendError(res, 404, 'The selected form version was not found.');
        }
        const version = versionRes.rows[0];
        if (version.state !== 'published' || version.archived_at) {
          return sendError(res, 400, 'Voice input requires an active published form version.');
        }

        const isExtractOnly = String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json');
        let transcript;

        if (isExtractOnly) {
          const text = req.body?.transcript;
          if (typeof text !== 'string' || !text.trim() || text.length > 2000) {
            return sendError(res, 400, 'Enter transcript text (1-2000 characters) to re-run extraction.');
          }
          transcript = text.trim();
        } else {
          if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
            return sendError(res, 400, 'Voice recording was empty.');
          }
          if (req.body.length > MAX_AUDIO_BYTES) {
            return sendError(res, 413, 'Voice clip exceeds the 100 KiB limit.');
          }

          if (cfg.mode === 'fixture') {
            const hint = String(req.headers['x-capture-voice-fixture'] || '').trim().toLowerCase();
            transcript = scriptedFixtureTranscript(version, hint);
          } else {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
            try {
              const upstream = await fetch(cfg.providerUrl, {
                method: 'POST',
                headers: {
                  'Content-Type': 'audio/webm',
                  'X-Language-Code': cfg.language,
                },
                body: req.body,
                signal: controller.signal,
              });
              if (!upstream.ok) {
                return sendError(res, 503, 'Speech service could not transcribe this clip. Continue by hand.');
              }
              const data = await upstream.json();
              transcript = typeof data?.transcript === 'string' ? data.transcript.trim() : '';
              if (!transcript) {
                return sendError(res, 503, 'Speech service returned an empty transcript. Continue by hand.');
              }
            } catch {
              return sendError(res, 503, 'Speech service timed out or is unavailable. Continue by hand.');
            } finally {
              clearTimeout(timer);
            }
          }
        }

        const suggestions = extractSuggestions(transcript, version.fields);
        return res.set('Cache-Control', 'no-store').json({
          mode: cfg.mode,
          simulated: cfg.simulated,
          language: cfg.language,
          transcript,
          suggestions,
        });
      } catch (error) {
        if (['42P01', '42703', '42501'].includes(error?.code)) return captureUnavailable(res);
        return sendError(res, 503, 'Voice capture is unavailable. Continue by hand.');
      } finally {
        inFlightByStaff.delete(staffId);
      }
    },
  );
}

module.exports = {
  MAX_AUDIO_BYTES,
  MAX_CLIP_SECONDS,
  resolveVoiceConfig,
  extractSuggestions,
  attachVoiceRoutes,
};

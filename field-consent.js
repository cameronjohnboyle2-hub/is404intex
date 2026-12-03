// Consent for field reports: recording rows, and the plain-language state shown to Admins.
// The rule that decides what is public lives in the database (srca_demo.report_consent_state and
// srca_demo.public_field_activity) so dashboards, queues, public totals and feeds always agree.
const { randomUUID } = require('node:crypto');

const METHODS = ['verbal', 'written'];

// Short, nontechnical text for each state. Used by the Admin review screen.
const STATE_TEXT = {
  recorded: 'Permission recorded',
  legacy: 'Old checkbox only (needs confirmation)',
  missing: 'No permission recorded',
  declined: 'Permission declined',
  withdrawn: 'Permission withdrawn',
  incomplete: 'Guardian reference missing',
};

// A report sent by the new form carries consent.method. Reports queued on a phone before this change
// carry only the old yes/no boxes; those are stored as legacy attestations, never as recorded consent.
function isRecordedConsent(entry) {
  return METHODS.includes(entry?.consent?.method);
}

function consentErrors(entry) {
  const fields = {};
  if (!isRecordedConsent(entry)) return fields; // legacy payload: validated by the old rules
  if (typeof entry.consent.subjectRef !== 'string' || !entry.consent.subjectRef.trim() || entry.consent.subjectRef.length > 200) {
    fields.subjectRef = 'Enter a private reference for who gave permission (not their full name).';
  }
  if (entry.involvesChild && (typeof entry.consent.guardianRef !== 'string' || !entry.consent.guardianRef.trim() ||
      entry.consent.guardianRef.length > 200)) {
    fields.guardianRef = 'Enter the private reference for the guardian who gave permission.';
  }
  return fields;
}

// Writes the two report-level consent rows. The employee comes from the session, never from the form.
async function recordReportConsents(db, staff, entryId, entry) {
  const recorded = isRecordedConsent(entry);
  const child = entry.involvesChild === true;
  const rows = [
    ['record_activity', entry.consent.participant === true && (!child || entry.consent.guardian === true)],
    ['share_anonymous_result', entry.consent.publicShare === true && (!child || entry.consent.guardian === true)],
  ];
  for (const [purpose, granted] of rows) {
    await db.query(`
      INSERT INTO srca_demo.consent
        (consent_id, field_entry_id, purpose, origin, subject_ref, guardian_required, guardian_ref,
         recorded_by_staff_id, decision, recorded_at, method)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), $10)`,
      [randomUUID(), entryId, purpose, recorded ? 'recorded' : 'legacy_checkbox',
        recorded ? entry.consent.subjectRef.trim() : null, child,
        recorded && child ? entry.consent.guardianRef.trim() : null,
        staff.staff_id, granted ? 'granted' : 'declined', recorded ? entry.consent.method : 'legacy checkbox']);
  }
}

module.exports = { METHODS, STATE_TEXT, isRecordedConsent, consentErrors, recordReportConsents };

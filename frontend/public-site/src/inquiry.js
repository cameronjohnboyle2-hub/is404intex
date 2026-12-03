// Public inquiry JavaScript builds and validates the API payload and restricts submission to a configured same-origin endpoint to protect contact data.
/**
 * Public inquiry API adapter.
 *
 * Configure VITE_INQUIRY_ENDPOINT as a same-origin path (for example,
 * /api/inquiries) when Nolan's public inquiry contract is ready. Leaving it
 * unset keeps the form available for review without sending or storing data.
 * The API accepts JSON containing contact, organization, location,
 * supportInterests, givingRange, program, message, and consentToContact.
 */
// Resolve the configured inquiry endpoint or return null when submission is not connected.
export function inquiryEndpoint() {
  const configuredEndpoint = import.meta.env?.VITE_INQUIRY_ENDPOINT?.trim();
  if (!configuredEndpoint) return null;

  return validateInquiryEndpoint(configuredEndpoint);
}

// Reject endpoints that could send contact details outside the current origin.
export function validateInquiryEndpoint(configuredEndpoint, origin = globalThis.location?.origin || 'https://srnc.invalid') {
  if (!configuredEndpoint) return null;
  if (!configuredEndpoint.startsWith('/') || configuredEndpoint.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(configuredEndpoint)) {
    throw new Error('VITE_INQUIRY_ENDPOINT must be a same-origin path beginning with one slash and no backslashes or control characters.');
  }

  const parsedEndpoint = new URL(configuredEndpoint, origin);
  if (parsedEndpoint.origin !== origin) {
    throw new Error('VITE_INQUIRY_ENDPOINT must resolve to the current site origin.');
  }
  return configuredEndpoint;
}

const inquiryTypes = {
  donor: 'donation',
  funder: 'donation',
  university: 'university',
  business: 'business',
  volunteer: 'volunteer',
  mentor: 'mentor',
  other: 'other',
  'own-entry': 'other',
};
const programTypes = new Set(['education', 'basic-needs', 'housing', 'water', 'humanitarian', 'livelihoods']);

// Read supported inquiry type/program values from the query string and ignore unsupported values.
export function inquiryPrefill(search = globalThis.location?.search || '') {
  const params = new URLSearchParams(search);
  const type = params.get('type')?.toLowerCase();
  const program = params.get('program')?.toLowerCase();
  return {
    supportInterest: type && Object.hasOwn(inquiryTypes, type) ? inquiryTypes[type] : '',
    program: program && programTypes.has(program) ? program : '',
  };
}

// Trim form values and build the contact/consent JSON shape expected by the inquiry API.
export function buildInquiryPayload(values) {
  return {
    contact: {
      name: values.name.trim(),
      email: values.email.trim(),
      phone: values.phone.trim(),
    },
    organization: values.organization.trim(),
    location: values.location.trim(),
    supportInterests: [...values.supportInterests],
    givingRange: values.givingRange,
    program: values.program,
    message: values.message.trim(),
    consentToContact: values.consentToContact,
  };
}

// Return client-side field errors so staff receive complete, consented contact requests.
export function validateInquiry(values) {
  const errors = {};
  if (!values.name.trim()) errors.name = 'Enter your name.';
  if (!values.email.trim()) {
    errors.email = 'Enter your email address.';
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) {
    errors.email = 'Enter an email address in a valid format.';
  }
  if (!values.supportInterests.length) errors.supportInterests = 'Choose at least one way you would like to support.';
  if (!values.message.trim()) errors.message = 'Add a short message.';
  if (!values.consentToContact) errors.consentToContact = 'Please confirm that SR&C may contact you about this inquiry.';
  for (const [field, maximum] of Object.entries({ name: 200, email: 254, phone: 100, organization: 200, location: 200, message: 10000 })) {
    if (typeof values[field] === 'string' && values[field].length > maximum) errors[field] = `Use at most ${maximum} characters.`;
  }
  return errors;
}

// POST the validated inquiry to its configured same-origin endpoint and reject unconfirmed saves.
export async function submitInquiry(payload, fetchRequest = fetch, configuredEndpoint = inquiryEndpoint()) {
  const endpoint = validateInquiryEndpoint(configuredEndpoint);
  if (!endpoint) throw new Error('Inquiry submission is not connected yet. Your information has not been sent.');

  let response;
  try {
    response = await fetchRequest(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'same-origin',
      redirect: 'error',
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error('We could not confirm your inquiry. Your entries are still here. Retry this unchanged form to use the same submission reference.');
  }

  if (!response.ok) {
    let details;
    try { details = await response.json(); } catch {}
    const message = response.status === 429 ? 'Too many inquiries were submitted. Please wait before trying again.'
      : [400,409].includes(response.status) && details?.error ? details.error
      : 'We could not confirm your inquiry. Your entries are still here. Please try again later.';
    const error = new Error(message);
    if (response.status === 400 && details?.fields) error.fields = details.fields;
    throw error;
  }
  if (response.status === 204) return response;

  const responseType = response.headers.get('content-type') || '';
  if (!/^application\/(?:[a-z0-9.+-]*\+)?json(?:\s*;|$)/i.test(responseType)) {
    throw new Error('The inquiry service returned an unexpected response. Your entries are still here. Please try again.');
  }
  try {
    await response.json();
  } catch {
    throw new Error('The inquiry service returned an unexpected response. Your entries are still here. Please try again.');
  }
  return response;
}

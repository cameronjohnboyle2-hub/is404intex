// The public React inquiry form handles prefills, accessible validation and explicit server acknowledgment before reporting a successful submission.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import './inquiry.css';
import {useSiteCopy, LineBreaks} from './SiteCopy.jsx';
import { buildInquiryPayload, inquiryEndpoint, inquiryPrefill, submitInquiry, validateInquiry } from './inquiry.js';

const interestOptions = [
  ['donation', 'Make a donation or fund a project'],
  ['university', 'Explore a university partnership'],
  ['business', 'Offer business skills or services'],
  ['volunteer', 'Volunteer'],
  ['mentor', 'Mentor a student or community member'],
  ['other', 'Another kind of support'],
];

// Build a blank inquiry form with only supported query-string prefills.
function initialValues() {
  const prefill = inquiryPrefill();
  return {
    name: '', email: '', phone: '', organization: '', location: '',
    supportInterests: prefill.supportInterest ? [prefill.supportInterest] : [],
    givingRange: '', program: prefill.program, message: '', consentToContact: false,
  };
}

// Render the public contact form, retain validation failures and show success only after the API confirms saving.
export default function InquiryPage() {
  const copy = useSiteCopy();
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState('idle');
  const [submitError, setSubmitError] = useState('');
  const [endpointAvailable, setEndpointAvailable] = useState(false);
  const nameRef = useRef(null);
  const requestId = useRef(null);
  const alertRef = useRef(null);
  const successRef = useRef(null);
  const errorRefs = useMemo(() => ({}), []);

  useEffect(() => {
    try { setEndpointAvailable(Boolean(inquiryEndpoint())); } catch { setEndpointAvailable(false); }
  }, []);

  useEffect(() => {
    if (status === 'success') successRef.current?.focus();
  }, [status]);

  // Update the chosen form field and clear its stale validation/submission error.
  const update = (field, value) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    if (status === 'error') setStatus('idle');
    setSubmitError('');
  };

  // Toggle a support-interest checkbox without duplicating the selected value.
  const toggleInterest = (interest) => {
    setValues((current) => ({
      ...current,
      supportInterests: current.supportInterests.includes(interest)
        ? current.supportInterests.filter((item) => item !== interest)
        : [...current.supportInterests, interest],
    }));
    setErrors((current) => ({ ...current, supportInterests: undefined }));
  };

  // Validate and focus the first invalid field, then submit once and show success only after acknowledgment.
  async function handleSubmit(event) {
    event.preventDefault();
    if (status === 'submitting') return;

    const validationErrors = validateInquiry(values);
    setErrors(validationErrors);
    const firstInvalid = Object.keys(validationErrors)[0];
    if (firstInvalid) {
      if (firstInvalid === 'supportInterests' || firstInvalid === 'consentToContact') {
        document.getElementById(`${firstInvalid}-field`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        document.getElementById(firstInvalid === 'supportInterests' ? 'interest-donation' : 'consentToContact')?.focus();
      } else {
        errorRefs[firstInvalid]?.focus();
      }
      setStatus('invalid');
      return;
    }

    setStatus('submitting');
    setSubmitError('');
    try {
      if (!requestId.current) {
        if (!globalThis.crypto?.randomUUID) throw new Error('Please use a current browser over HTTPS or localhost to submit this form safely.');
        requestId.current = globalThis.crypto.randomUUID();
      }
      await submitInquiry({ ...buildInquiryPayload(values), requestId: requestId.current });
      setStatus('success');
    } catch (error) {
      if (error.fields) setErrors(error.fields);
      setSubmitError(error.message || 'We could not send your inquiry. Your entries are still here. Please try again.');
      setStatus('error');
      requestAnimationFrame(() => alertRef.current?.focus());
    }
  }

  return <section className="inquiry-page" aria-labelledby="inquiry-page-title" tabIndex="-1">
    <header className="inquiry-heading">
      <p className="inquiry-kicker">A note to SR&amp;C</p>
      <h1 id="inquiry-page-title"><LineBreaks text={copy("inquire", "intro").title}/></h1>
      <p>{copy("inquire", "intro").body}</p>
    </header>

    {!endpointAvailable && status !== 'success' && <p className="inquiry-notice" role="status">
      The inquiry service is not connected yet. You can review this form, but it will not send or save your information until the service is connected.
    </p>}

    {status === 'success' ? <section className="inquiry-success" tabIndex="-1" ref={successRef} aria-labelledby="inquiry-success-title">
      <p className="inquiry-kicker">Message received</p>
      <h2 id="inquiry-success-title">{copy("inquire", "success").title}</h2>
      <p>{copy("inquire", "success").body}</p>
      <a href="/">Return to the homepage</a>
    </section> : <form className="inquiry-form" onSubmit={handleSubmit} noValidate>
      <div className="inquiry-form-intro"><span>Your details</span><span>Fields marked required are needed to send your message.</span></div>
      <div className="inquiry-grid">
        <div className="inquiry-field">
          <label htmlFor="inquiry-name">Your name <span aria-hidden="true">*</span></label>
          <input id="inquiry-name" name="name" autoComplete="name" required value={values.name} onChange={(event) => update('name', event.target.value)} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'error-name' : undefined} ref={(node) => { nameRef.current = node; errorRefs.name = node; }} />
          {errors.name && <span className="inquiry-error" id="error-name">{errors.name}</span>}
        </div>
        <div className="inquiry-field">
          <label htmlFor="inquiry-email">Email address <span aria-hidden="true">*</span></label>
          <input id="inquiry-email" name="email" type="email" autoComplete="email" inputMode="email" required value={values.email} onChange={(event) => update('email', event.target.value)} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'error-email' : undefined} ref={(node) => { errorRefs.email = node; }} />
          {errors.email && <span className="inquiry-error" id="error-email">{errors.email}</span>}
        </div>
        <div className="inquiry-field">
          <label htmlFor="inquiry-phone">Phone <span className="field-optional">optional</span></label>
          <input id="inquiry-phone" name="phone" type="tel" autoComplete="tel" value={values.phone} onChange={(event) => update('phone', event.target.value)} />
        </div>
        <div className="inquiry-field">
          <label htmlFor="inquiry-organization">Organization <span className="field-optional">optional</span></label>
          <input id="inquiry-organization" name="organization" autoComplete="organization" value={values.organization} onChange={(event) => update('organization', event.target.value)} />
        </div>
        <div className="inquiry-field">
          <label htmlFor="inquiry-location">Location <span className="field-optional">optional</span></label>
          <input id="inquiry-location" name="location" autoComplete="address-level2" placeholder="Town, province, or country" value={values.location} onChange={(event) => update('location', event.target.value)} />
        </div>
      </div>

      <fieldset className="inquiry-choice-group" id="supportInterests-field" aria-invalid={Boolean(errors.supportInterests)} aria-describedby={errors.supportInterests ? 'error-supportInterests' : undefined}>
        <legend>How would you like to support SR&amp;C? <span aria-hidden="true">*</span><small>Select at least one option. Choose all that apply.</small></legend>
        <div className="inquiry-options">{interestOptions.map(([value, label]) => <label className="inquiry-option" key={value} htmlFor={`interest-${value}`}>
          <input id={`interest-${value}`} type="checkbox" name="supportInterests" value={value} checked={values.supportInterests.includes(value)} aria-invalid={Boolean(errors.supportInterests)} aria-describedby={errors.supportInterests ? 'error-supportInterests' : undefined} onChange={() => toggleInterest(value)} />
          <span>{label}</span>
        </label>)}</div>
        {errors.supportInterests && <span className="inquiry-error" id="error-supportInterests">{errors.supportInterests}</span>}
      </fieldset>

      <div className="inquiry-grid inquiry-grid-details">
        <div className="inquiry-field">
          <label htmlFor="inquiry-giving">Giving range <span className="field-optional">optional</span></label>
          <select id="inquiry-giving" name="givingRange" value={values.givingRange} onChange={(event) => update('givingRange', event.target.value)}>
            <option value="">Choose a range, if helpful</option><option value="under-500">Under $500</option><option value="500-2499">$500–$2,499</option><option value="2500-9999">$2,500–$9,999</option><option value="10000-plus">$10,000 or more</option><option value="discuss">I would prefer to discuss</option>
          </select>
          <span className="inquiry-hint">USD, for planning only. You can leave this blank.</span>
        </div>
        <div className="inquiry-field">
          <label htmlFor="inquiry-program">Program interest <span className="field-optional">optional</span></label>
          <select id="inquiry-program" name="program" value={values.program} onChange={(event) => update('program', event.target.value)}>
            <option value="">Any program or unsure</option><option value="education">Education support</option><option value="basic-needs">Basic needs</option><option value="housing">Housing repair and home improvement</option><option value="water">Clean water and sanitation</option><option value="humanitarian">Humanitarian assistance</option><option value="livelihoods">Livelihoods and skills</option>
          </select>
        </div>
      </div>

      <div className="inquiry-field inquiry-message">
        <label htmlFor="inquiry-message">What would you like us to know? <span aria-hidden="true">*</span></label>
        <textarea id="inquiry-message" name="message" rows="5" required value={values.message} onChange={(event) => update('message', event.target.value)} aria-invalid={Boolean(errors.message)} aria-describedby={errors.message ? 'error-message' : undefined} ref={(node) => { errorRefs.message = node; }} />
        {errors.message && <span className="inquiry-error" id="error-message">{errors.message}</span>}
      </div>

      <fieldset className="inquiry-consent" id="consentToContact-field" aria-describedby={errors.consentToContact ? 'error-consentToContact' : undefined}>
        <label htmlFor="consentToContact"><input id="consentToContact" type="checkbox" name="consentToContact" required checked={values.consentToContact} onChange={(event) => update('consentToContact', event.target.checked)} aria-invalid={Boolean(errors.consentToContact)} aria-describedby={errors.consentToContact ? 'error-consentToContact' : undefined} />
          <span>I agree that Solomon Rise &amp; Care Association may contact me about this inquiry. <span aria-hidden="true">*</span></span></label>
        {errors.consentToContact && <span className="inquiry-error" id="error-consentToContact">{errors.consentToContact}</span>}
      </fieldset>

      {submitError && <p className="inquiry-submit-error" role="alert" tabIndex="-1" ref={alertRef}>{submitError}</p>}
      {status === 'invalid' && <p className="inquiry-summary-error" role="status">Please check the fields marked above.</p>}
      <div className="inquiry-submit-row">
        <button className="inquiry-submit" type="submit" disabled={status === 'submitting'}>
          {status === 'submitting' ? 'Sending…' : endpointAvailable ? 'Send inquiry' : 'Submission unavailable'} <span aria-hidden="true">↗</span>
        </button>
        <p>Your information is used to respond to this inquiry. It is not saved by this page.</p>
      </div>
    </form>}
    <aside className="inquiry-contact-note"><p>Solomon Rise &amp; Care Association</p><p>Honiara, Solomon Islands · <a href="mailto:solomonriseandcare@gmail.com">solomonriseandcare@gmail.com</a></p><nav aria-label="Inquiry page links"><a href="/privacy">Privacy</a><a href="/">Back to SR&amp;C</a></nav></aside>
  </section>;
}

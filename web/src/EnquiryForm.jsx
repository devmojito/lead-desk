import { useRef, useState } from 'react';
import { api } from './api.js';

const empty = { name: '', email: '', phone: '', message: '', team: 'sales' };

const ALERT_CLASS_BY_TYPE = {
  success: 'alert alert-success',
  error: 'alert alert-error',
  pending: 'alert alert-info',
};

function validateField(field, value) {
  const trimmed = value.trim();
  if (field === 'name' && !trimmed) return 'Please enter your name.';
  if (field === 'email') {
    if (!trimmed) return 'Please enter your email address.';
    if (!trimmed.includes('@') || !trimmed.includes('.')) {
      return 'Please enter a valid email address.';
    }
  }
  if (field === 'message' && !trimmed) return 'Please tell us how we can help.';
  return '';
}

export default function EnquiryForm() {
  const [form, setForm] = useState(empty);
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [submissionId, setSubmissionId] = useState(() => crypto.randomUUID());
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState(null);
  const nameRef = useRef(null);
  const emailRef = useRef(null);
  const messageRef = useRef(null);

  const update = (field) => (e) => {
    const value = e.target.value;
    setForm((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: validateField(field, value) }));
    }
    if (status?.type === 'error') setStatus(null);
  };

  const handleBlur = (field) => () => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    setErrors((prev) => ({ ...prev, [field]: validateField(field, form[field]) }));
  };

  async function submit(e) {
    e.preventDefault();
    const nextErrors = {
      name: validateField('name', form.name),
      email: validateField('email', form.email),
      message: validateField('message', form.message),
    };
    setErrors(nextErrors);
    setTouched({ name: true, email: true, message: true });

    if (nextErrors.name) {
      nameRef.current?.focus();
      return;
    }
    if (nextErrors.email) {
      emailRef.current?.focus();
      return;
    }
    if (nextErrors.message) {
      messageRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setStatus({ type: 'pending', text: 'Submitting enquiry…' });
    try {
      const result = await api('/leads', {
        method: 'POST',
        body: { ...form, submission_id: submissionId },
      });
      setStatus({
        type: 'success',
        text: `Logged as Lead #${String(result.id).padStart(
          4,
          '0',
        )}. Confirmation queued in outbox.`,
      });
      setForm(empty);
      setErrors({});
      setTouched({});
      setSubmissionId(crypto.randomUUID());
    } catch (err) {
      setStatus({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-label="Embedded client enquiry form">
      <div className="specimen-grid">
        <div className="specimen-dark">
          <p className="eyebrow-pill eyebrow-pill-dark" style={{ margin: 0, alignSelf: 'start' }}>
            Public Embed Form
          </p>
          <h1>
            Send us your brief<span className="brand-dot">.</span>
          </h1>
          <p>
            This exact form runs on client websites. Every submission carries a unique idempotency
            key so slow mobile networks and double-taps only create one lead and send one email.
          </p>

          <ol className="flow-steps">
            <li>
              <span className="flow-num flow-num-lime">01</span>
              <div>
                <strong>Unique key issued</strong>
                <span>Fresh UUID generated once per enquiry draft.</span>
              </div>
            </li>
            <li>
              <span className="flow-num flow-num-yellow">02</span>
              <div>
                <strong>Saved before dispatch</strong>
                <span>Database unique index prevents concurrent duplicates.</span>
              </div>
            </li>
            <li>
              <span className="flow-num flow-num-teal">03</span>
              <div>
                <strong>Instant team routing</strong>
                <span>Drops straight into the Sales or Accounts inbox.</span>
              </div>
            </li>
          </ol>
        </div>

        <article className="card" style={{ padding: '1.75rem' }}>
          <h2 id="enquiry-form-heading" className="form-title">
            New enquiry<span className="brand-dot">.</span>
          </h2>

          <form
            className="enquiry-stack"
            aria-labelledby="enquiry-form-heading"
            onSubmit={submit}
            noValidate
          >
            <div className="field">
              <label htmlFor="enquiry-name">
                Full name{' '}
                <span className="req-star" aria-hidden="true">
                  *
                </span>
              </label>
              <input
                ref={nameRef}
                id="enquiry-name"
                name="name"
                type="text"
                className="input"
                autoComplete="name"
                enterKeyHint="next"
                required
                placeholder="e.g. Aarav Kapoor"
                value={form.name}
                aria-invalid={touched.name && errors.name ? 'true' : undefined}
                aria-describedby={touched.name && errors.name ? 'enquiry-name-error' : undefined}
                onChange={update('name')}
                onBlur={handleBlur('name')}
              />
              {touched.name && errors.name && (
                <span id="enquiry-name-error" className="field-error">
                  {errors.name}
                </span>
              )}
            </div>

            <div className="field">
              <label htmlFor="enquiry-email">
                Work email{' '}
                <span className="req-star" aria-hidden="true">
                  *
                </span>
              </label>
              <input
                ref={emailRef}
                id="enquiry-email"
                name="email"
                type="email"
                className="input"
                autoComplete="email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="next"
                required
                placeholder="you@company.com"
                value={form.email}
                aria-invalid={touched.email && errors.email ? 'true' : undefined}
                aria-describedby={touched.email && errors.email ? 'enquiry-email-error' : undefined}
                onChange={update('email')}
                onBlur={handleBlur('email')}
              />
              {touched.email && errors.email && (
                <span id="enquiry-email-error" className="field-error">
                  {errors.email}
                </span>
              )}
            </div>

            <div className="field">
              <label htmlFor="enquiry-phone">
                Phone <span className="opt-tag">(optional)</span>
              </label>
              <input
                id="enquiry-phone"
                name="phone"
                type="tel"
                inputMode="tel"
                className="input"
                autoComplete="tel"
                enterKeyHint="next"
                placeholder="+91 98765 43210"
                value={form.phone}
                onChange={update('phone')}
              />
            </div>

            <fieldset className="team-fieldset">
              <legend>Route enquiry to</legend>
              <div className="radio-pair">
                <label className="radio-tile" htmlFor="team-sales">
                  <input
                    id="team-sales"
                    name="team"
                    type="radio"
                    value="sales"
                    checked={form.team === 'sales'}
                    onChange={update('team')}
                  />
                  <strong>New project</strong>
                  <small>Sales desk</small>
                </label>

                <label className="radio-tile" htmlFor="team-accounts">
                  <input
                    id="team-accounts"
                    name="team"
                    type="radio"
                    value="accounts"
                    checked={form.team === 'accounts'}
                    onChange={update('team')}
                  />
                  <strong>Billing question</strong>
                  <small>Accounts desk</small>
                </label>
              </div>
            </fieldset>

            <div className="field">
              <label htmlFor="enquiry-message">
                How can we help?{' '}
                <span className="req-star" aria-hidden="true">
                  *
                </span>
              </label>
              <textarea
                ref={messageRef}
                id="enquiry-message"
                name="message"
                className="textarea"
                rows={4}
                required
                placeholder="Share a quick summary of your project or billing question…"
                value={form.message}
                aria-invalid={touched.message && errors.message ? 'true' : undefined}
                aria-describedby={
                  touched.message && errors.message ? 'enquiry-message-error' : undefined
                }
                onChange={update('message')}
                onBlur={handleBlur('message')}
              />
              {touched.message && errors.message && (
                <span id="enquiry-message-error" className="field-error">
                  {errors.message}
                </span>
              )}
            </div>

            <button
              type="submit"
              className="btn btn-mojito btn-pill btn-block"
              disabled={submitting}
            >
              {submitting ? 'Submitting…' : 'Send enquiry →'}
            </button>

            {status &&
              (status.type === 'error' ? (
                <div className={ALERT_CLASS_BY_TYPE.error} role="alert">
                  {status.text}
                </div>
              ) : (
                <output className={ALERT_CLASS_BY_TYPE[status.type] ?? 'alert alert-info'}>
                  {status.text}
                </output>
              ))}
          </form>
        </article>
      </div>
    </section>
  );
}

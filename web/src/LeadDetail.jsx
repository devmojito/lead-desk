import { useCallback, useEffect, useState } from 'react';
import { api, formatIST } from './api.js';
import { StampAvatar, TeamStamp } from './theme.jsx';

export default function LeadDetail({ id, onBack }) {
  const [lead, setLead] = useState(null);
  const [text, setText] = useState('');
  const [noteError, setNoteError] = useState('');
  const [noteStatus, setNoteStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    return api(`/leads/${id}`)
      .then(setLead)
      .catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function addNote(e) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) {
      setNoteError('Write a brief note before saving.');
      return;
    }
    setNoteError('');
    setNoteStatus('');
    setSaving(true);
    try {
      await api(`/leads/${id}/notes`, { method: 'POST', body: { text: trimmed } });
      setText('');
      setNoteStatus('Note saved to lead.');
      await load();
    } catch (err) {
      setNoteError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="Client dossier">
      <div style={{ marginBlockEnd: '1rem' }}>
        <button type="button" className="btn btn-secondary btn-sm btn-pill" onClick={onBack}>
          ← Back to enquiries
        </button>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm btn-pill" onClick={onBack}>
            Return to inbox
          </button>
        </div>
      )}

      {!error && !lead && (
        <div className="card">
          <div className="tape-list" aria-label="Loading lead details">
            <div className="skeleton-row" style={{ height: '108px' }} />
            <div className="skeleton-row" />
          </div>
        </div>
      )}

      {lead && (
        <div className="dossier-grid">
          <div className="dossier-main">
            <article className="card">
              <div className="dossier-top">
                <StampAvatar name={lead.name} tone={lead.team} size="lg" />
                <div style={{ flex: 1, minInlineSize: '180px' }}>
                  <p className="eyebrow-pill" style={{ marginBlockEnd: '0.45rem' }}>
                    Lead #{String(lead.id).padStart(4, '0')}
                  </p>
                  <h1 className="dossier-name">
                    {lead.name}
                    <span className="brand-dot">.</span>
                  </h1>
                </div>
                <TeamStamp team={lead.team} />
              </div>

              <div className="quote-block">
                <span className="quote-glyph" aria-hidden="true">
                  &ldquo;
                </span>
                <p className="quote-text">{lead.message}</p>
              </div>
            </article>

            <article className="card">
              <div className="queue-head" style={{ marginBlockEnd: '1rem' }}>
                <h2 className="card-label">Activity notes ({lead.notes.length})</h2>
                <span className="time-badge">Chronological</span>
              </div>

              {lead.notes.length === 0 ? (
                <p className="muted" style={{ margin: '0 0 1rem', fontSize: '0.9rem' }}>
                  No notes recorded yet. Add the first follow-up below.
                </p>
              ) : (
                <ul className="timeline">
                  {lead.notes.map((n) => (
                    <li key={n.id} className="timeline-item">
                      <StampAvatar name={n.author} tone={lead.team} size="sm" />
                      <div className="timeline-body">
                        <div className="timeline-head">
                          <strong>{n.author}</strong>
                          <span className="muted tabular" style={{ fontSize: '0.75rem' }}>
                            {formatIST(n.created_at)}
                          </span>
                        </div>
                        <p className="timeline-text">{n.text}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <form className="note-composer" onSubmit={addNote} noValidate>
                <div className="field">
                  <label htmlFor="lead-note-text">Record a new note</label>
                  <textarea
                    id="lead-note-text"
                    name="note_text"
                    className="textarea"
                    rows={3}
                    placeholder="Call outcome, next step, pricing shared…"
                    value={text}
                    aria-invalid={noteError ? 'true' : undefined}
                    aria-describedby={noteError ? 'note-error' : 'note-help'}
                    onChange={(e) => {
                      setText(e.target.value);
                      if (noteError) setNoteError('');
                      if (noteStatus) setNoteStatus('');
                    }}
                  />
                  {noteError ? (
                    <span id="note-error" className="field-error" role="alert">
                      {noteError}
                    </span>
                  ) : (
                    <span id="note-help" className="field-hint tabular">
                      {text.trim().length} chars · visible to team members with access
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                  <button type="submit" className="btn btn-mojito btn-pill" disabled={saving}>
                    {saving ? 'Saving…' : 'Save note'}
                  </button>
                  {noteStatus && (
                    <output
                      style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--mm-green-dk)' }}
                    >
                      {noteStatus}
                    </output>
                  )}
                </div>
              </form>
            </article>
          </div>

          <aside className="card meta-card" aria-label="Lead metadata">
            <div className="queue-head" style={{ marginBlockEnd: '1rem' }}>
              <h2 className="card-label">Contact record</h2>
            </div>
            <dl className="meta-dl">
              <div>
                <dt>Email</dt>
                <dd>
                  <a href={`mailto:${lead.email}`}>{lead.email}</a>
                </dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd>
                  {lead.phone ? (
                    <a href={`tel:${lead.phone}`}>{lead.phone}</a>
                  ) : (
                    <span className="muted">Not provided</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Assigned team</dt>
                <dd>
                  <TeamStamp team={lead.team} />
                </dd>
              </div>
              <div>
                <dt>Reference ID</dt>
                <dd className="mono">#{String(lead.id).padStart(4, '0')}</dd>
              </div>
              <div>
                <dt>Source</dt>
                <dd style={{ textTransform: 'capitalize' }}>{lead.source || 'website'}</dd>
              </div>
              <div>
                <dt>Received</dt>
                <dd className="tabular" style={{ fontSize: '0.84rem' }}>
                  {formatIST(lead.created_at)} IST
                </dd>
              </div>
            </dl>
          </aside>
        </div>
      )}
    </section>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { api, formatIST } from './api.js';
import { StampAvatar, TeamStamp } from './theme.jsx';

function getScopeLabel(user) {
  if (!user) return 'Loading scope…';
  if (user.role === 'admin') return 'All teams · Sales & Accounts';
  if (user.role === 'manager') return `${user.team} team inbox`;
  return `Assigned & unassigned · ${user.team}`;
}

export default function Dashboard({ currentUser, onOpenLead, onViewAll, onOpenForm }) {
  const [stats, setStats] = useState(null);
  const [leads, setLeads] = useState(null);
  const [digest, setDigest] = useState(null);
  const [sendingDigest, setSendingDigest] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [statsRes, leadsRes] = await Promise.all([api('/stats'), api('/leads')]);
      setStats(statsRes);
      setLeads(leadsRes);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      api('/stats')
        .then(setStats)
        .catch(() => {});
    }, 10000);
    return () => clearInterval(timer);
  }, [load]);

  async function sendDigest() {
    setError('');
    setSendingDigest(true);
    try {
      const result = await api('/internal/digest', { method: 'POST' });
      setDigest(result);
    } catch (e) {
      setError(e.message);
    } finally {
      setSendingDigest(false);
    }
  }

  const totalVisible = leads?.length ?? 0;
  const salesCount = leads ? leads.filter((l) => l.team === 'sales').length : 0;
  const accountsCount = leads ? leads.filter((l) => l.team === 'accounts').length : 0;
  const unassignedCount = leads ? leads.filter((l) => !l.owner_id).length : 0;
  const salesPct = totalVisible > 0 ? Math.round((salesCount / totalVisible) * 100) : 0;
  const recentLeads = leads ? leads.slice(0, 6) : [];
  const scopeText = getScopeLabel(currentUser);

  let recentContent;
  if (!leads) {
    recentContent = (
      <div className="tape-list" aria-label="Loading recent arrivals">
        <div className="skeleton-row" />
        <div className="skeleton-row" />
        <div className="skeleton-row" />
      </div>
    );
  } else if (recentLeads.length === 0) {
    recentContent = (
      <div className="empty-box">
        <p>No enquiries visible for this operator yet.</p>
        <button type="button" className="btn btn-mojito btn-pill" onClick={onOpenForm}>
          Submit a test enquiry
        </button>
      </div>
    );
  } else {
    recentContent = (
      <ul className="tape-list">
        {recentLeads.map((lead) => (
          <li key={lead.id}>
            <button type="button" className="tape-row" onClick={() => onOpenLead(lead.id)}>
              <span className="tape-id">#{String(lead.id).padStart(4, '0')}</span>
              <StampAvatar name={lead.name} tone={lead.team} size="sm" />
              <span className="tape-person">
                <span className="tape-name">{lead.name}</span>
                <span className="tape-email">{lead.email}</span>
              </span>
              <TeamStamp team={lead.team} />
              <span className="tape-owner">
                {lead.owner_name ?? <span className="unassigned-pill">Unassigned</span>}
              </span>
              <span className="tape-time">{formatIST(lead.created_at)}</span>
              <span className="arrow-chip" aria-hidden="true">
                ↗
              </span>
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-label="Desk overview">
      <header className="masthead">
        <div>
          <p className="eyebrow-pill">Operations Workspace</p>
          <h1>
            Today&apos;s desk<span className="brand-dot">.</span>
          </h1>
          <p className="masthead-sub">
            <span>Active scope</span>
            <span className="scope-chip">{scopeText}</span>
          </p>
        </div>
        <div className="masthead-actions">
          <button type="button" className="btn btn-secondary btn-pill" onClick={() => onViewAll()}>
            View all enquiries →
          </button>
          <button
            type="button"
            className="btn btn-mojito btn-pill mobile-only-cta"
            onClick={onOpenForm}
          >
            + Log enquiry
          </button>
        </div>
      </header>

      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBlockStart: '1.1rem' }}>
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm btn-pill" onClick={load}>
            Retry
          </button>
        </div>
      )}

      <div className="bento-grid" style={{ marginBlockStart: '1.25rem' }}>
        <article className="card-dark hero-counter-card">
          <div className="hero-top">
            <h2 className="card-label card-label-dark">Leads received today</h2>
            <span className="live-pill">
              <span className="pulse-dot" aria-hidden="true" /> Live count
            </span>
          </div>

          <div className="hero-metric-row">
            <div className="hero-number">{stats ? stats.leadsToday : '—'}</div>
            <button
              type="button"
              className="hero-jump-btn"
              aria-label="Open enquiries inbox"
              onClick={() => onViewAll()}
            >
              ↗
            </button>
          </div>

          <div className="hero-bottom">
            <span className="mono">00:00 → 23:59 IST</span>
            <span>Synced across instances</span>
          </div>
        </article>

        <article className="card-mint queue-card">
          <div className="queue-head">
            <h2 className="card-label">Queue split</h2>
            <button
              type="button"
              className="quick-filter-btn"
              onClick={() => onViewAll({ owner: 'unassigned' })}
            >
              {unassignedCount} unassigned
            </button>
          </div>

          <div className="queue-figures">
            <strong className="queue-total">{leads ? totalVisible : '—'}</strong>
            <span className="muted" style={{ fontSize: '0.84rem' }}>
              visible enquiries
            </span>
          </div>

          <div
            className="split-meter"
            role="img"
            aria-label={`Sales ${salesCount}, Accounts ${accountsCount}`}
          >
            <span className="split-meter-sales" style={{ width: `${salesPct}%` }} />
          </div>

          <div className="split-chips">
            <button
              type="button"
              className="split-chip"
              onClick={() => onViewAll({ team: 'sales' })}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <span
                  className="split-dot"
                  style={{ background: 'var(--mm-green)' }}
                  aria-hidden="true"
                />{' '}
                Sales
              </span>
              <strong>{salesCount}</strong>
            </button>
            <button
              type="button"
              className="split-chip"
              onClick={() => onViewAll({ team: 'accounts' })}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <span
                  className="split-dot"
                  style={{ background: 'var(--mm-teal)' }}
                  aria-hidden="true"
                />{' '}
                Accounts
              </span>
              <strong>{accountsCount}</strong>
            </button>
          </div>
        </article>

        <article className="card digest-card">
          <div className="queue-head">
            <h2 className="card-label">Morning digest</h2>
            <span className="time-badge">09:00 IST</span>
          </div>

          <p className="digest-meta">
            Queues yesterday&apos;s IST leads summary to:
            <br />
            <code>sales-head@leaddesk.example</code>
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <button
              type="button"
              className="btn btn-citrus btn-pill"
              onClick={sendDigest}
              disabled={sendingDigest}
            >
              {sendingDigest ? 'Sending summary…' : "Send yesterday's summary →"}
            </button>
            {digest && (
              <output className="alert alert-success">
                <span>
                  Queued <strong>{digest.date}</strong> · {digest.count}{' '}
                  {digest.count === 1 ? 'lead' : 'leads'} in outbox.
                </span>
              </output>
            )}
          </div>
        </article>
      </div>

      <article className="card" style={{ marginBlockStart: '1.25rem' }}>
        <div className="section-head">
          <h2>Recent arrivals</h2>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-pill"
            onClick={() => onViewAll()}
          >
            Open full inbox →
          </button>
        </div>
        {recentContent}
      </article>
    </section>
  );
}

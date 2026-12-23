import { useEffect, useMemo, useState } from 'react';
import { api, formatIST } from './api.js';
import { StampAvatar, TeamStamp } from './theme.jsx';

const PAGE_SIZE = 25;

export default function LeadList({ initialFilter, onOpen, onOpenForm }) {
  const [leads, setLeads] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [teamFilter, setTeamFilter] = useState(initialFilter?.team ?? 'all');
  const [ownerFilter, setOwnerFilter] = useState(initialFilter?.owner ?? 'all');
  const [pageIndex, setPageIndex] = useState(0);

  useEffect(() => {
    api('/leads')
      .then(setLeads)
      .catch((e) => setError(e.message));
  }, []);

  const teamsAvailable = useMemo(() => {
    if (!leads) return [];
    return Array.from(new Set(leads.map((l) => l.team))).sort((a, b) => a.localeCompare(b));
  }, [leads]);

  const filtered = useMemo(() => {
    if (!leads) return [];
    const q = query.trim().toLowerCase();
    return leads.filter((lead) => {
      if (teamFilter !== 'all' && lead.team !== teamFilter) return false;
      if (ownerFilter === 'unassigned' && lead.owner_id !== null) return false;
      if (ownerFilter === 'assigned' && lead.owner_id === null) return false;
      if (!q) return true;
      return (
        lead.name.toLowerCase().includes(q) ||
        lead.email.toLowerCase().includes(q) ||
        (lead.phone ?? '').toLowerCase().includes(q) ||
        (lead.owner_name ?? '').toLowerCase().includes(q) ||
        (lead.message ?? '').toLowerCase().includes(q)
      );
    });
  }, [leads, query, teamFilter, ownerFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(pageIndex, totalPages - 1);
  const pageStart = safePage * PAGE_SIZE;
  const pageRows = filtered.slice(pageStart, pageStart + PAGE_SIZE);
  const hasFilters = query.trim() !== '' || teamFilter !== 'all' || ownerFilter !== 'all';

  function resetFilters() {
    setQuery('');
    setTeamFilter('all');
    setOwnerFilter('all');
    setPageIndex(0);
  }

  let bodyContent;
  if (!leads) {
    bodyContent = (
      <div className="card" style={{ marginBlockStart: '1.15rem' }}>
        <div className="tape-list" aria-label="Loading enquiries">
          <div className="skeleton-row" />
          <div className="skeleton-row" />
          <div className="skeleton-row" />
          <div className="skeleton-row" />
        </div>
      </div>
    );
  } else if (filtered.length === 0) {
    bodyContent = (
      <div className="card empty-box" style={{ marginBlockStart: '1.15rem' }}>
        <p>No enquiries match your current filters.</p>
        <button type="button" className="btn btn-secondary btn-pill" onClick={resetFilters}>
          Reset filters
        </button>
      </div>
    );
  } else {
    bodyContent = (
      <div className="card table-card" style={{ marginBlockStart: '1.15rem' }}>
        <section aria-labelledby="leads-table-caption" className="table-scroll">
          <table className="data-table">
            <caption id="leads-table-caption" className="visually-hidden">
              Enquiries accessible to your account
            </caption>
            <thead>
              <tr>
                <th scope="col">Client</th>
                <th scope="col">Ref</th>
                <th scope="col">Team</th>
                <th scope="col">Owner</th>
                <th scope="col">Notes</th>
                <th scope="col">Received (IST)</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((lead) => (
                <tr key={lead.id}>
                  <th scope="row">
                    <button type="button" className="row-trigger" onClick={() => onOpen(lead.id)}>
                      <StampAvatar name={lead.name} tone={lead.team} size="sm" />
                      <span className="row-identity">
                        <span className="row-name">{lead.name}</span>
                        <span className="row-email">{lead.email}</span>
                      </span>
                    </button>
                  </th>
                  <td data-label="Ref" className="mono muted">
                    #{String(lead.id).padStart(4, '0')}
                  </td>
                  <td data-label="Team">
                    <TeamStamp team={lead.team} />
                  </td>
                  <td data-label="Owner">
                    {lead.owner_name ?? <span className="unassigned-pill">Unassigned</span>}
                  </td>
                  <td data-label="Notes">
                    <span className="note-count-chip">{lead.notes_count}</span>
                  </td>
                  <td data-label="Received">
                    <span className="received-cell">
                      <span>{formatIST(lead.created_at)}</span>
                      <span className="arrow-chip" aria-hidden="true">
                        ↗
                      </span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <div className="pager">
          <span className="muted tabular" style={{ fontSize: '0.8rem' }}>
            Showing {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, filtered.length)} of{' '}
            {filtered.length}
          </span>
          <div className="pager-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm btn-pill"
              disabled={safePage === 0}
              onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
            >
              ← Prev
            </button>
            <span className="muted tabular" style={{ fontSize: '0.8rem', fontWeight: 600 }}>
              {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm btn-pill"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPageIndex((p) => Math.min(totalPages - 1, p + 1))}
            >
              Next →
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <section aria-label="Enquiries inbox">
      <header className="masthead">
        <div>
          <p className="eyebrow-pill">Team Inbox</p>
          <h1>
            Enquiries<span className="brand-dot">.</span>
            {leads && <span className="count-pill">{filtered.length}</span>}
          </h1>
          <p className="masthead-sub">
            {leads
              ? `Showing ${filtered.length} of ${leads.length} accessible leads.`
              : 'Loading accessible leads…'}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-mojito btn-pill mobile-only-cta"
          onClick={onOpenForm}
        >
          + Log enquiry
        </button>
      </header>

      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBlockStart: '1.1rem' }}>
          <span>{error}</span>
        </div>
      )}

      <div className="card" style={{ marginBlockStart: '1.25rem', padding: '0.9rem 1rem' }}>
        <search className="toolbar">
          <div className="search-box">
            <label htmlFor="lead-search" className="visually-hidden">
              Search enquiries
            </label>
            <input
              id="lead-search"
              name="q"
              type="search"
              className="input input-pill"
              placeholder="Search name, email, phone, owner, or message…"
              value={query}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => {
                setQuery(e.target.value);
                setPageIndex(0);
              }}
            />
          </div>

          <fieldset className="tab-strip">
            <legend className="visually-hidden">Filter by team</legend>
            <button
              type="button"
              className="tab-btn"
              aria-pressed={teamFilter === 'all'}
              onClick={() => {
                setTeamFilter('all');
                setPageIndex(0);
              }}
            >
              All
            </button>
            {teamsAvailable.map((team) => (
              <button
                key={team}
                type="button"
                className="tab-btn"
                aria-pressed={teamFilter === team}
                onClick={() => {
                  setTeamFilter(team);
                  setPageIndex(0);
                }}
              >
                {team}
              </button>
            ))}
          </fieldset>

          <div style={{ minInlineSize: '175px' }}>
            <label htmlFor="owner-filter" className="visually-hidden">
              Filter by assignment
            </label>
            <select
              id="owner-filter"
              name="owner_filter"
              className="select select-pill"
              value={ownerFilter}
              onChange={(e) => {
                setOwnerFilter(e.target.value);
                setPageIndex(0);
              }}
            >
              <option value="all">All assignments</option>
              <option value="assigned">Assigned only</option>
              <option value="unassigned">Unassigned only</option>
            </select>
          </div>

          {hasFilters && (
            <button type="button" className="btn btn-ghost btn-sm btn-pill" onClick={resetFilters}>
              Clear
            </button>
          )}
        </search>
      </div>

      {bodyContent}
    </section>
  );
}

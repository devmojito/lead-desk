import { useEffect, useState } from 'react';
import Dashboard from './Dashboard.jsx';
import EnquiryForm from './EnquiryForm.jsx';
import LeadDetail from './LeadDetail.jsx';
import LeadList from './LeadList.jsx';
import { api, formatISTClock, formatISTToday, getUser, setUser } from './api.js';
import { DeskStyles, LogoMark, StampAvatar } from './theme.jsx';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Overview' },
  { id: 'leads', label: 'Enquiries' },
  { id: 'form', label: 'Contact form' },
];

export default function App() {
  const [users, setUsers] = useState([]);
  const [userId, setUserId] = useState(getUser());
  const [page, setPage] = useState({ name: 'dashboard' });
  const [listPreset, setListPreset] = useState(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    api('/users')
      .then((list) => {
        setUsers(list);
        if (list.length > 0 && !list.some((u) => u.id === getUser())) {
          setUser(list[0].id);
          setUserId(list[0].id);
        }
      })
      .catch(() => setUsers([]));
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const currentUser = users.find((u) => u.id === userId) ?? null;

  function switchUser(id) {
    setUser(id);
    setUserId(id);
    setListPreset(null);
    setPage((prev) => (prev.name === 'lead' ? { name: 'leads' } : prev));
  }

  function openLeads(preset = null) {
    setListPreset(preset ? { ...preset, nonce: Date.now() } : null);
    setPage({ name: 'leads' });
  }

  return (
    <>
      <DeskStyles />
      <div className="desk-shell">
        <header className="topbar-wrap">
          <div className="topbar">
            <button
              type="button"
              className="brand-btn"
              onClick={() => setPage({ name: 'dashboard' })}
            >
              <LogoMark />
              <span className="brand-stack">
                <span className="brand-title">
                  Lead Desk<span className="brand-dot">.</span>
                </span>
                <span className="brand-kicker">Marketing Mojito</span>
              </span>
            </button>

            <nav className="nav-pill" aria-label="Primary">
              {NAV_ITEMS.map((item) => {
                const isCurrent =
                  page.name === item.id || (item.id === 'leads' && page.name === 'lead');
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="nav-pill-btn"
                    aria-current={isCurrent ? 'page' : undefined}
                    onClick={() => {
                      if (item.id === 'leads') {
                        openLeads(null);
                      } else {
                        setPage({ name: item.id });
                      }
                    }}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <div className="topbar-right">
              <div className="clock-pill" aria-label="Current time in India">
                <span className="clock-dot" aria-hidden="true" /> {formatISTClock(now)} IST
              </div>

              <div className="operator-pill">
                <StampAvatar name={currentUser?.name ?? 'User'} tone="dark" size="sm" />
                <label htmlFor="current-user" className="visually-hidden">
                  Switch operator
                </label>
                <select
                  id="current-user"
                  name="current_user"
                  className="operator-select"
                  value={userId}
                  onChange={(e) => switchUser(Number(e.target.value))}
                >
                  {users.length === 0 ? (
                    <option value={userId}>Loading…</option>
                  ) : (
                    users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} · {u.role}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <button
                type="button"
                className="btn btn-mojito btn-pill btn-sm topbar-cta"
                onClick={() => setPage({ name: 'form' })}
              >
                + Log enquiry
              </button>
            </div>
          </div>
        </header>

        <main className="workspace">
          <div className="workspace-inner">
            {page.name === 'dashboard' && (
              <Dashboard
                key={userId}
                currentUser={currentUser}
                onOpenLead={(id) => setPage({ name: 'lead', id })}
                onViewAll={(preset) => openLeads(preset)}
                onOpenForm={() => setPage({ name: 'form' })}
              />
            )}
            {page.name === 'leads' && (
              <LeadList
                key={`${userId}-${listPreset?.nonce ?? 0}`}
                initialFilter={listPreset}
                onOpen={(id) => setPage({ name: 'lead', id })}
                onOpenForm={() => setPage({ name: 'form' })}
              />
            )}
            {page.name === 'lead' && (
              <LeadDetail
                key={`${userId}-${page.id}`}
                id={page.id}
                onBack={() => setPage({ name: 'leads' })}
              />
            )}
            {page.name === 'form' && <EnquiryForm />}
          </div>
        </main>

        <footer className="desk-footer">
          <span className="desk-footer-brand">
            <strong>Lead Desk</strong> · Enquiry routing &amp; daily IST digests
          </span>
          <span>
            {formatISTToday()} ·{' '}
            {currentUser ? `${currentUser.name} (${currentUser.team})` : 'Connecting…'}
          </span>
        </footer>
      </div>
    </>
  );
}

import { getInitials } from './api.js';

export const GLOBAL_STYLES = `
:root {
  /* Marketing Mojito inspired brand palette */
  --mm-green: #82c341;
  --mm-green-dk: #3f7d1f;
  --mm-green-deep: #2e5d16;
  --mm-teal: #09ce91;
  --mm-teal-dk: #047857;
  --mm-yellow: #fdb913;
  --mm-orange: #f5a623;
  --mm-amber-dk: #92400e;

  --mm-ink: #1c1c1c;
  --mm-ink-2: #242424;
  --mm-ink-3: #2e2e2e;
  --mm-ink-line: #3a3a3a;
  --mm-mute: #525252;
  --mm-mute-soft: #737373;
  --mm-mute-dk: #bdbdbd;

  --mm-white: #ffffff;
  --mm-surface: #f7f9f5;
  --mm-mint: #eef7e8;
  --mm-mint-2: #e4f2d8;
  --mm-mint-line: #c8e3b2;
  --mm-aqua: #d9f5eb;
  --mm-aqua-line: #9fe2cb;
  --mm-cream: #fff4d6;
  --mm-cream-line: #f5d37d;
  --mm-line: #e6e8e3;
  --mm-line-strong: #d0d5ca;

  --mm-danger: #b91c1c;
  --mm-danger-soft: #fef2f2;
  --mm-danger-line: #fecaca;

  --mm-grad: linear-gradient(135deg, #82c341 0%, #09ce91 100%);
  --mm-grad-hover: linear-gradient(135deg, #74b435 0%, #07ba83 100%);
  --mm-grad-cta: linear-gradient(135deg, #fdb913 0%, #f5a623 100%);
  --mm-grad-cta-hover: linear-gradient(135deg, #f3ae0a 0%, #e69515 100%);

  --font-display: "Unbounded", system-ui, -apple-system, sans-serif;
  --font-body: "Poppins", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --font-mono: ui-monospace, "Cascadia Mono", "SFMono-Regular", Menlo, Consolas, monospace;

  --mm-ease: cubic-bezier(0.16, 1, 0.3, 1);
  --shadow-nav: 0 2px 6px rgba(28, 28, 28, 0.04), 0 14px 36px -14px rgba(28, 28, 28, 0.12);
  --shadow-card: 0 1px 2px rgba(28, 28, 28, 0.03), 0 10px 28px -14px rgba(28, 28, 28, 0.08);
  --shadow-card-hover: 0 4px 12px rgba(28, 28, 28, 0.05), 0 18px 36px -16px rgba(63, 125, 31, 0.16);
  --shadow-cta: 0 6px 20px -6px rgba(130, 195, 65, 0.55);
  --shadow-gold: 0 6px 20px -6px rgba(253, 185, 19, 0.55);
}

*, *::before, *::after {
  box-sizing: border-box;
}

html {
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

body {
  margin: 0;
  font-family: var(--font-body);
  font-size: 15px;
  line-height: 1.55;
  color: var(--mm-ink);
  background-color: var(--mm-white);
  background-image:
    radial-gradient(640px 420px at 6% 0%, rgba(238, 247, 232, 0.9) 0%, transparent 70%),
    radial-gradient(560px 380px at 96% 4%, rgba(217, 245, 235, 0.72) 0%, transparent 68%),
    radial-gradient(480px 360px at 52% 100%, rgba(255, 244, 214, 0.45) 0%, transparent 70%);
  background-attachment: fixed;
  min-height: 100dvh;
}

a {
  color: var(--mm-green-dk);
  text-decoration: none;
  font-weight: 500;
}

a:hover {
  color: var(--mm-green-deep);
  text-decoration: underline;
  text-underline-offset: 3px;
}

:is(button, a, input, select, textarea):focus-visible {
  outline: 2.5px solid var(--mm-green-dk);
  outline-offset: 2px;
}

.visually-hidden {
  position: absolute;
  clip-path: inset(50%);
  overflow: hidden;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  white-space: nowrap;
}

.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.tabular {
  font-variant-numeric: tabular-nums;
}

.muted {
  color: var(--mm-mute);
}

.brand-dot {
  color: var(--mm-green);
}

/* App Shell: Floating Pill Header + Airy Workspace */
.desk-shell {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
}

.topbar-wrap {
  position: sticky;
  inset-block-start: 0;
  z-index: 40;
  padding: 0.9rem clamp(1rem, 3vw, 2rem) 0.5rem;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.92) 55%, rgba(255, 255, 255, 0) 100%);
  pointer-events: none;
}

.topbar {
  pointer-events: auto;
  max-inline-size: 1240px;
  margin-inline: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.85rem;
  padding: 0.55rem 0.65rem 0.55rem 0.85rem;
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid var(--mm-line);
  border-radius: 999px;
  box-shadow: var(--shadow-nav);
}

.brand-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.65rem;
  border: 0;
  background: transparent;
  padding: 0.2rem 0.35rem 0.2rem 0.1rem;
  cursor: pointer;
  color: var(--mm-ink);
  text-align: start;
  border-radius: 999px;
  flex-shrink: 0;
}

.brand-mark {
  inline-size: 36px;
  block-size: 36px;
  flex-shrink: 0;
  display: block;
}

.brand-stack {
  display: flex;
  flex-direction: column;
  line-height: 1.1;
}

.brand-title {
  font-family: var(--font-display);
  font-size: 0.98rem;
  font-weight: 600;
  letter-spacing: -0.03em;
  color: var(--mm-ink);
}

.brand-kicker {
  font-size: 0.66rem;
  font-weight: 500;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--mm-mute-soft);
  margin-block-start: 0.12rem;
}

.nav-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  padding: 0.28rem;
  background: var(--mm-surface);
  border: 1px solid var(--mm-line);
  border-radius: 999px;
}

.nav-pill-btn {
  border: 0;
  background: transparent;
  color: var(--mm-mute);
  font-family: var(--font-body);
  font-size: 0.86rem;
  font-weight: 500;
  padding: 0.48rem 1rem;
  border-radius: 999px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.2s var(--mm-ease), color 0.2s var(--mm-ease), box-shadow 0.2s var(--mm-ease);
}

.nav-pill-btn:hover {
  color: var(--mm-ink);
  background: rgba(255, 255, 255, 0.7);
}

.nav-pill-btn[aria-current="page"] {
  background: var(--mm-ink);
  color: var(--mm-white);
  font-weight: 600;
  box-shadow: 0 2px 8px rgba(28, 28, 28, 0.18);
}

.topbar-right {
  display: inline-flex;
  align-items: center;
  gap: 0.55rem;
  flex-shrink: 0;
}

.clock-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.42rem 0.78rem;
  border-radius: 999px;
  background: var(--mm-mint);
  border: 1px solid var(--mm-mint-line);
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--mm-green-deep);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.clock-dot {
  inline-size: 6px;
  block-size: 6px;
  border-radius: 999px;
  background: var(--mm-teal);
  flex-shrink: 0;
}

.operator-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.24rem 0.45rem 0.24rem 0.28rem;
  background: var(--mm-surface);
  border: 1px solid var(--mm-line);
  border-radius: 999px;
  transition: border-color 0.15s ease;
}

.operator-pill:hover {
  border-color: var(--mm-line-strong);
}

.operator-select {
  appearance: none;
  border: 0;
  background-color: transparent;
  font-family: var(--font-body);
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--mm-ink);
  padding: 0.28rem 1.35rem 0.28rem 0.1rem;
  cursor: pointer;
  max-inline-size: 168px;
  text-overflow: ellipsis;
  background-image: linear-gradient(45deg, transparent 50%, #525252 50%),
    linear-gradient(135deg, #525252 50%, transparent 50%);
  background-position: calc(100% - 8px) 50%, calc(100% - 3px) 50%;
  background-size: 5px 5px;
  background-repeat: no-repeat;
  border-radius: 999px;
}

/* Main Workspace */
.workspace {
  flex: 1;
  padding: 1.5rem clamp(1rem, 3vw, 2rem) 3rem;
}

.workspace-inner {
  max-inline-size: 1200px;
  margin-inline: auto;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

/* Footer */
.desk-footer {
  max-inline-size: 1200px;
  width: calc(100% - 2rem);
  margin: 0 auto 1.5rem;
  padding: 1rem 0.25rem 0;
  border-block-start: 1px solid var(--mm-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  font-size: 0.78rem;
  color: var(--mm-mute-soft);
}

.desk-footer-brand {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  font-weight: 500;
  color: var(--mm-mute);
}

/* Masthead */
.masthead {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1.25rem;
  flex-wrap: wrap;
  padding-block-end: 0.25rem;
}

.eyebrow-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.28rem 0.78rem;
  border-radius: 999px;
  background: var(--mm-mint);
  border: 1px solid var(--mm-mint-line);
  color: var(--mm-green-dk);
  font-size: 0.72rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  margin: 0 0 0.65rem;
}

.eyebrow-pill-dark {
  background: rgba(130, 195, 65, 0.14);
  border-color: rgba(130, 195, 65, 0.38);
  color: #b7f079;
}

.masthead h1 {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.85rem, 3.2vw, 2.55rem);
  font-weight: 600;
  line-height: 1.1;
  letter-spacing: -0.035em;
  color: var(--mm-ink);
}

.masthead-sub {
  margin: 0.45rem 0 0;
  color: var(--mm-mute);
  font-size: 0.92rem;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.scope-chip {
  display: inline-flex;
  align-items: center;
  padding: 0.16rem 0.62rem;
  border-radius: 999px;
  background: var(--mm-surface);
  border: 1px solid var(--mm-line);
  color: var(--mm-ink);
  font-size: 0.8rem;
  font-weight: 500;
}

.masthead-actions {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
}

/* Buttons — Mojito Pill System */
.btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  font-family: var(--font-body);
  font-size: 0.875rem;
  font-weight: 600;
  padding: 0.64rem 1.25rem;
  min-block-size: 42px;
  border-radius: 12px;
  border: 1px solid transparent;
  cursor: pointer;
  white-space: nowrap;
  transition: transform 0.18s var(--mm-ease), box-shadow 0.18s var(--mm-ease), background-color 0.18s ease, border-color 0.18s ease;
}

.btn:disabled {
  opacity: 0.58;
  cursor: not-allowed;
  transform: none !important;
}

.btn-pill {
  border-radius: 999px;
}

.btn-sm {
  min-block-size: 36px;
  padding: 0.38rem 0.92rem;
  font-size: 0.8125rem;
}

.btn-block {
  width: 100%;
  min-block-size: 48px;
  font-size: 0.94rem;
}

.btn-mojito {
  background: var(--mm-grad);
  color: var(--mm-ink);
  box-shadow: var(--shadow-cta);
}

.btn-mojito:hover:not(:disabled) {
  background: var(--mm-grad-hover);
  transform: translateY(-1px);
  box-shadow: 0 10px 24px -8px rgba(9, 206, 145, 0.55);
}

.btn-mojito:active:not(:disabled) {
  transform: translateY(0);
}

.btn-citrus {
  background: var(--mm-grad-cta);
  color: var(--mm-ink);
  box-shadow: var(--shadow-gold);
}

.btn-citrus:hover:not(:disabled) {
  background: var(--mm-grad-cta-hover);
  transform: translateY(-1px);
  box-shadow: 0 10px 24px -8px rgba(245, 166, 35, 0.6);
}

.btn-ink {
  background: var(--mm-ink);
  color: var(--mm-white);
}

.btn-ink:hover:not(:disabled) {
  background: var(--mm-ink-3);
  transform: translateY(-1px);
  box-shadow: 0 8px 20px -8px rgba(28, 28, 28, 0.45);
}

.btn-secondary {
  background: var(--mm-white);
  color: var(--mm-ink);
  border-color: var(--mm-line-strong);
}

.btn-secondary:hover:not(:disabled) {
  border-color: var(--mm-ink);
  background: var(--mm-surface);
}

.btn-ghost {
  background: transparent;
  color: var(--mm-mute);
  padding-inline: 0.65rem;
}

.btn-ghost:hover:not(:disabled) {
  color: var(--mm-ink);
  background: var(--mm-surface);
}

/* Cards */
.card {
  background: var(--mm-white);
  border: 1px solid var(--mm-line);
  border-radius: 20px;
  padding: 1.4rem;
  box-shadow: var(--shadow-card);
}

.card-mint {
  background: var(--mm-mint);
  border: 1px solid var(--mm-mint-line);
  border-radius: 20px;
  padding: 1.4rem;
}

.card-dark {
  background: var(--mm-ink);
  color: var(--mm-white);
  border: 1px solid var(--mm-ink-line);
  border-radius: 22px;
  padding: 1.55rem;
  box-shadow: 0 18px 40px -22px rgba(28, 28, 28, 0.45);
}

/* Circular Arrow Affordance (Signature MM Detail) */
.arrow-chip {
  display: inline-grid;
  place-items: center;
  inline-size: 30px;
  block-size: 30px;
  border-radius: 999px;
  background: var(--mm-surface);
  color: var(--mm-ink);
  font-size: 0.88rem;
  line-height: 1;
  flex-shrink: 0;
  transition: transform 0.2s var(--mm-ease), background 0.2s ease, color 0.2s ease;
}

.arrow-chip-lime {
  background: var(--mm-green);
  color: var(--mm-ink);
}

.arrow-chip-teal {
  background: var(--mm-teal);
  color: var(--mm-ink);
}

.arrow-chip-yellow {
  background: var(--mm-yellow);
  color: var(--mm-ink);
}

/* Avatars & Team Pills */
.avatar {
  display: inline-grid;
  place-items: center;
  flex-shrink: 0;
  inline-size: 36px;
  block-size: 36px;
  border-radius: 999px;
  font-family: var(--font-body);
  font-size: 0.76rem;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.avatar-sm {
  inline-size: 30px;
  block-size: 30px;
  font-size: 0.68rem;
}

.avatar-lg {
  inline-size: 56px;
  block-size: 56px;
  font-size: 1.05rem;
  font-family: var(--font-display);
  font-weight: 600;
}

.avatar-dark {
  background: var(--mm-grad);
  color: var(--mm-ink);
}

.avatar-sales {
  background: var(--mm-mint-2);
  color: var(--mm-green-deep);
  border: 1px solid var(--mm-mint-line);
}

.avatar-accounts {
  background: var(--mm-aqua);
  color: var(--mm-teal-dk);
  border: 1px solid var(--mm-aqua-line);
}

.team-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.22rem 0.68rem;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 600;
  text-transform: capitalize;
  letter-spacing: 0.01em;
  white-space: nowrap;
}

.team-pill::before {
  content: "";
  inline-size: 6px;
  block-size: 6px;
  border-radius: 999px;
  flex-shrink: 0;
}

.team-pill-sales {
  background: var(--mm-mint-2);
  color: var(--mm-green-deep);
  border: 1px solid var(--mm-mint-line);
}

.team-pill-sales::before {
  background: var(--mm-green-dk);
}

.team-pill-accounts {
  background: var(--mm-aqua);
  color: var(--mm-teal-dk);
  border: 1px solid var(--mm-aqua-line);
}

.team-pill-accounts::before {
  background: var(--mm-teal);
}

.unassigned-pill {
  display: inline-flex;
  align-items: center;
  padding: 0.18rem 0.58rem;
  border-radius: 999px;
  background: var(--mm-cream);
  border: 1px solid var(--mm-cream-line);
  color: var(--mm-amber-dk);
  font-size: 0.73rem;
  font-weight: 600;
  white-space: nowrap;
}

.count-pill {
  display: inline-flex;
  align-items: center;
  padding: 0.15rem 0.68rem;
  border-radius: 999px;
  background: var(--mm-mint-2);
  border: 1px solid var(--mm-mint-line);
  color: var(--mm-green-deep);
  font-family: var(--font-body);
  font-size: 0.88rem;
  font-weight: 700;
  vertical-align: middle;
  margin-inline-start: 0.5rem;
  font-variant-numeric: tabular-nums;
}

/* Alerts */
.alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.85rem;
  padding: 0.78rem 1rem;
  border-radius: 14px;
  border: 1px solid transparent;
  font-size: 0.86rem;
  font-weight: 500;
}

.alert-error {
  background: var(--mm-danger-soft);
  color: var(--mm-danger);
  border-color: var(--mm-danger-line);
}

.alert-success {
  background: var(--mm-mint);
  color: var(--mm-green-deep);
  border-color: var(--mm-mint-line);
}

.alert-info {
  background: var(--mm-surface);
  color: var(--mm-ink);
  border-color: var(--mm-line);
}

/* Dashboard Bento Grid */
.bento-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr) minmax(0, 1fr);
  gap: 1.15rem;
  align-items: stretch;
}

.hero-counter-card {
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 1.1rem;
  background:
    radial-gradient(280px 200px at 92% 8%, rgba(9, 206, 145, 0.24) 0%, transparent 72%),
    radial-gradient(220px 180px at 8% 96%, rgba(130, 195, 65, 0.2) 0%, transparent 70%),
    var(--mm-ink);
}

.hero-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  flex-wrap: wrap;
}

.card-label {
  margin: 0;
  font-size: 0.74rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.09em;
  color: var(--mm-mute);
}

.card-label-dark {
  color: #cfcfcf;
}

@keyframes pulseDot {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.8); }
}

.live-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.24rem 0.68rem;
  border-radius: 999px;
  background: rgba(9, 206, 145, 0.14);
  border: 1px solid rgba(9, 206, 145, 0.4);
  color: #7df5ce;
  font-size: 0.68rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.pulse-dot {
  inline-size: 7px;
  block-size: 7px;
  border-radius: 999px;
  background: var(--mm-teal);
  animation: pulseDot 2s ease-in-out infinite;
}

.hero-metric-row {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 0.75rem;
}

.hero-number {
  font-family: var(--font-display);
  font-size: clamp(3.3rem, 5.5vw, 4.4rem);
  font-weight: 600;
  line-height: 0.96;
  letter-spacing: -0.04em;
  color: var(--mm-white);
  font-variant-numeric: tabular-nums;
}

.hero-jump-btn {
  border: 0;
  cursor: pointer;
  inline-size: 40px;
  block-size: 40px;
  border-radius: 999px;
  background: var(--mm-grad);
  color: var(--mm-ink);
  font-size: 1.15rem;
  font-weight: 700;
  display: inline-grid;
  place-items: center;
  transition: transform 0.2s var(--mm-ease), box-shadow 0.2s ease;
}

.hero-jump-btn:hover {
  transform: translate(2px, -2px);
  box-shadow: var(--shadow-cta);
}

.hero-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding-block-start: 0.85rem;
  border-block-start: 1px solid rgba(255, 255, 255, 0.12);
  font-size: 0.76rem;
  color: var(--mm-mute-dk);
  flex-wrap: wrap;
}

.queue-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 1rem;
}

.queue-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  flex-wrap: wrap;
}

.quick-filter-btn {
  appearance: none;
  border: 1px solid var(--mm-cream-line);
  background: var(--mm-cream);
  color: var(--mm-amber-dk);
  font-family: var(--font-body);
  font-size: 0.72rem;
  font-weight: 600;
  padding: 0.24rem 0.66rem;
  border-radius: 999px;
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}

.quick-filter-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 4px 10px -4px rgba(245, 166, 35, 0.45);
}

.queue-figures {
  display: flex;
  align-items: baseline;
  gap: 0.55rem;
  flex-wrap: wrap;
}

.queue-total {
  font-family: var(--font-display);
  font-size: 2.3rem;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.03em;
  color: var(--mm-ink);
  font-variant-numeric: tabular-nums;
}

.split-meter {
  block-size: 11px;
  border-radius: 999px;
  background: var(--mm-white);
  border: 1px solid var(--mm-mint-line);
  overflow: hidden;
  display: flex;
  padding: 1px;
}

.split-meter-sales {
  background: var(--mm-grad);
  block-size: 100%;
  border-radius: 999px;
  transition: width 0.35s var(--mm-ease);
}

.split-chips {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.55rem;
}

.split-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  padding: 0.48rem 0.72rem;
  border-radius: 12px;
  background: var(--mm-white);
  border: 1px solid var(--mm-mint-line);
  cursor: pointer;
  font-family: var(--font-body);
  font-size: 0.78rem;
  color: var(--mm-ink);
  transition: border-color 0.15s ease, transform 0.15s ease;
}

.split-chip:hover {
  border-color: var(--mm-green-dk);
  transform: translateY(-1px);
}

.split-chip strong {
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}

.split-dot {
  inline-size: 8px;
  block-size: 8px;
  border-radius: 999px;
  flex-shrink: 0;
}

.digest-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 0.9rem;
  background:
    radial-gradient(220px 140px at 100% 0%, rgba(255, 244, 214, 0.85) 0%, transparent 72%),
    var(--mm-white);
}

.time-badge {
  font-size: 0.71rem;
  font-weight: 600;
  padding: 0.2rem 0.62rem;
  border-radius: 999px;
  background: var(--mm-surface);
  border: 1px solid var(--mm-line);
  color: var(--mm-mute);
  font-variant-numeric: tabular-nums;
}

.digest-meta {
  margin: 0;
  font-size: 0.85rem;
  line-height: 1.55;
  color: var(--mm-mute);
}

.digest-meta code {
  display: inline-block;
  margin-block-start: 0.3rem;
  font-family: var(--font-mono);
  font-size: 0.74rem;
  background: var(--mm-surface);
  border: 1px solid var(--mm-line);
  padding: 0.14rem 0.48rem;
  border-radius: 8px;
  color: var(--mm-ink);
  white-space: nowrap;
}

/* Recent Arrivals Feed */
.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-block-end: 0.9rem;
  flex-wrap: wrap;
}

.section-head h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.2rem;
  font-weight: 600;
  letter-spacing: -0.025em;
}

.tape-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.tape-row {
  width: 100%;
  border: 1px solid var(--mm-line);
  background: var(--mm-white);
  border-radius: 14px;
  padding: 0.72rem 0.95rem;
  display: grid;
  grid-template-columns: 62px auto minmax(0, 1fr) auto 132px auto auto;
  align-items: center;
  gap: 0.85rem;
  text-align: start;
  cursor: pointer;
  color: var(--mm-ink);
  font: inherit;
  transition: background-color 0.16s ease, border-color 0.16s ease, transform 0.16s var(--mm-ease), box-shadow 0.16s ease;
}

.tape-row:hover {
  background: var(--mm-mint);
  border-color: var(--mm-mint-line);
  transform: translateY(-1px);
  box-shadow: var(--shadow-card-hover);
}

.tape-row:hover .arrow-chip {
  background: var(--mm-ink);
  color: var(--mm-white);
  transform: translate(1px, -1px);
}

.tape-id {
  font-family: var(--font-mono);
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--mm-mute-soft);
}

.tape-person {
  display: flex;
  flex-direction: column;
  min-inline-size: 0;
}

.tape-name {
  font-weight: 600;
  font-size: 0.92rem;
  color: var(--mm-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tape-email {
  font-size: 0.78rem;
  color: var(--mm-mute);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tape-owner {
  font-size: 0.82rem;
  color: var(--mm-mute);
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
}

.tape-time {
  font-size: 0.76rem;
  color: var(--mm-mute-soft);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

/* Shimmer Loading Skeleton */
@keyframes shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

.skeleton-row {
  height: 56px;
  border-radius: 14px;
  background: linear-gradient(90deg, #f2f5f0 25%, #e6eee1 50%, #f2f5f0 75%);
  background-size: 200% 100%;
  animation: shimmer 1.4s ease-in-out infinite;
}

/* Search & Filter Toolbar */
.toolbar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.search-box {
  flex: 1 1 260px;
}

.tab-strip {
  display: inline-flex;
  margin: 0;
  padding: 0.24rem;
  border: 1px solid var(--mm-line);
  border-radius: 999px;
  background: var(--mm-surface);
  gap: 0.15rem;
}

.tab-btn {
  border: 0;
  background: transparent;
  color: var(--mm-mute);
  font-family: var(--font-body);
  font-size: 0.8rem;
  font-weight: 600;
  text-transform: capitalize;
  padding: 0.44rem 0.95rem;
  border-radius: 999px;
  cursor: pointer;
  transition: background-color 0.16s ease, color 0.16s ease;
}

.tab-btn:hover {
  color: var(--mm-ink);
}

.tab-btn[aria-pressed="true"] {
  background: var(--mm-ink);
  color: var(--mm-white);
}

/* Form Controls */
.field {
  display: flex;
  flex-direction: column;
  gap: 0.36rem;
}

.field label {
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--mm-ink);
}

.req-star {
  color: var(--mm-orange);
}

.opt-tag {
  font-weight: 400;
  color: var(--mm-mute-soft);
  font-size: 0.78rem;
}

.input,
.select,
.textarea {
  font-family: var(--font-body);
  font-size: 0.92rem;
  color: var(--mm-ink);
  background: var(--mm-white);
  border: 1.5px solid var(--mm-line-strong);
  border-radius: 12px;
  padding: 0.62rem 0.9rem;
  min-block-size: 44px;
  width: 100%;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease;
}

.input-pill {
  border-radius: 999px;
  padding-inline: 1rem;
  min-block-size: 40px;
}

.select-pill {
  appearance: none;
  border-radius: 999px;
  padding: 0.5rem 2.2rem 0.5rem 1rem;
  min-block-size: 40px;
  cursor: pointer;
  background-image: linear-gradient(45deg, transparent 50%, #525252 50%),
    linear-gradient(135deg, #525252 50%, transparent 50%);
  background-position: calc(100% - 16px) 50%, calc(100% - 11px) 50%;
  background-size: 5px 5px;
  background-repeat: no-repeat;
}

.textarea {
  min-block-size: 108px;
  resize: vertical;
  line-height: 1.55;
}

.input:focus,
.select:focus,
.textarea:focus {
  outline: none;
  border-color: var(--mm-green-dk);
  box-shadow: 0 0 0 4px rgba(130, 195, 65, 0.22);
}

.input:user-invalid,
.textarea:user-invalid,
.input[aria-invalid="true"],
.textarea[aria-invalid="true"] {
  border-color: var(--mm-danger);
}

.field-error {
  font-size: 0.79rem;
  font-weight: 500;
  color: var(--mm-danger);
}

.field-hint {
  font-size: 0.76rem;
  color: var(--mm-mute-soft);
}

/* Enquiries Table */
.table-card {
  padding: 0;
  overflow: hidden;
}

.table-scroll {
  overflow-x: auto;
  container-type: inline-size;
}

.data-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 0.87rem;
}

.data-table thead th {
  text-align: start;
  padding: 0.85rem 1.05rem;
  background: var(--mm-surface);
  color: var(--mm-mute);
  font-size: 0.72rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  border-block-end: 1px solid var(--mm-line);
  white-space: nowrap;
}

.data-table thead th:last-child,
.data-table tbody td:last-child {
  text-align: end;
}

.data-table tbody tr {
  position: relative;
  cursor: pointer;
}

.data-table tbody tr:hover th,
.data-table tbody tr:hover td {
  background: var(--mm-mint);
}

.data-table tbody tr:hover .arrow-chip {
  background: var(--mm-ink);
  color: var(--mm-white);
  transform: translate(1px, -1px);
}

.data-table tbody th,
.data-table tbody td {
  padding: 0.78rem 1.05rem;
  border-block-end: 1px solid var(--mm-line);
  vertical-align: middle;
  background: var(--mm-white);
  transition: background-color 0.14s ease;
}

.data-table tbody tr:last-child th,
.data-table tbody tr:last-child td {
  border-block-end: 0;
}

.row-trigger {
  display: inline-flex;
  align-items: center;
  gap: 0.75rem;
  border: 0;
  background: transparent;
  padding: 0.1rem 0;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
}

.row-trigger::after {
  content: "";
  position: absolute;
  inset: 0;
}

.row-identity {
  display: flex;
  flex-direction: column;
}

.row-name {
  font-weight: 600;
  color: var(--mm-ink);
}

.row-email {
  font-size: 0.77rem;
  color: var(--mm-mute);
  font-weight: 400;
}

.note-count-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-inline-size: 28px;
  padding: 0.14rem 0.52rem;
  border-radius: 999px;
  background: var(--mm-surface);
  border: 1px solid var(--mm-line);
  color: var(--mm-ink);
  font-size: 0.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.received-cell {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  justify-content: flex-end;
  font-size: 0.8rem;
  color: var(--mm-mute);
  font-variant-numeric: tabular-nums;
}

@container (width < 700px) {
  .data-table,
  .data-table thead,
  .data-table tbody,
  .data-table tr,
  .data-table th,
  .data-table td {
    display: block;
  }
  .data-table thead {
    display: none;
  }
  .data-table tbody {
    padding: 0.9rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .data-table tbody tr {
    border: 1px solid var(--mm-line);
    border-radius: 16px;
    overflow: hidden;
  }
  .data-table tbody th {
    background: var(--mm-surface);
  }
  .data-table tbody td {
    display: flex;
    justify-content: space-between;
    align-items: center;
    text-align: end;
  }
  .data-table tbody td::before {
    content: attr(data-label);
    font-size: 0.72rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--mm-mute-soft);
  }
}

.pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.85rem 1.05rem;
  background: var(--mm-surface);
  border-block-start: 1px solid var(--mm-line);
  flex-wrap: wrap;
}

.pager-actions {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

/* Client Dossier (Lead Detail) */
.dossier-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 1.25rem;
  align-items: start;
}

.dossier-main {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.dossier-top {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding-block-end: 1.15rem;
  border-block-end: 1px solid var(--mm-line);
  flex-wrap: wrap;
}

.dossier-name {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.35rem, 2.5vw, 1.85rem);
  font-weight: 600;
  line-height: 1.15;
  letter-spacing: -0.03em;
}

.quote-block {
  position: relative;
  margin-block-start: 1.1rem;
  padding: 1.15rem 1.3rem 1.15rem 2.7rem;
  background: var(--mm-mint);
  border: 1px solid var(--mm-mint-line);
  border-inline-start: 4px solid var(--mm-green);
  border-radius: 0 16px 16px 0;
}

.quote-glyph {
  position: absolute;
  inset-inline-start: 0.85rem;
  inset-block-start: 0.45rem;
  font-family: var(--font-display);
  font-size: 2rem;
  line-height: 1;
  color: var(--mm-green-dk);
  opacity: 0.45;
}

.quote-text {
  margin: 0;
  font-size: 0.96rem;
  line-height: 1.65;
  white-space: pre-wrap;
}

.timeline {
  list-style: none;
  margin: 0 0 1.25rem;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.timeline-item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0.75rem;
  align-items: start;
}

.timeline-body {
  background: var(--mm-surface);
  border: 1px solid var(--mm-line);
  border-radius: 14px;
  padding: 0.85rem 1rem;
}

.timeline-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.5rem;
  margin-block-end: 0.25rem;
  flex-wrap: wrap;
}

.timeline-text {
  margin: 0;
  font-size: 0.9rem;
  line-height: 1.55;
  white-space: pre-wrap;
}

.note-composer {
  padding-block-start: 1.1rem;
  border-block-start: 1px solid var(--mm-line);
  display: flex;
  flex-direction: column;
  gap: 0.8rem;
}

.meta-card {
  position: sticky;
  inset-block-start: 5.5rem;
}

.meta-dl {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0.95rem;
}

.meta-dl > div {
  padding-block-end: 0.8rem;
  border-block-end: 1px solid var(--mm-line);
}

.meta-dl > div:last-child {
  padding-block-end: 0;
  border-block-end: 0;
}

.meta-dl dt {
  font-size: 0.7rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--mm-mute-soft);
  margin-block-end: 0.2rem;
}

.meta-dl dd {
  margin: 0;
  font-size: 0.9rem;
  font-weight: 500;
  word-break: break-word;
}

/* Split Enquiry Specimen */
.specimen-grid {
  display: grid;
  grid-template-columns: minmax(0, 0.95fr) minmax(320px, 1.05fr);
  gap: 1.5rem;
  align-items: start;
}

.specimen-dark {
  background:
    radial-gradient(320px 240px at 94% 6%, rgba(130, 195, 65, 0.22) 0%, transparent 72%),
    radial-gradient(280px 220px at 6% 96%, rgba(9, 206, 145, 0.2) 0%, transparent 72%),
    var(--mm-ink);
  color: var(--mm-white);
  border: 1px solid var(--mm-ink-line);
  border-radius: 24px;
  padding: 2.15rem;
  box-shadow: 0 22px 44px -24px rgba(28, 28, 28, 0.45);
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.specimen-dark h1 {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.9rem, 3.4vw, 2.55rem);
  font-weight: 600;
  line-height: 1.1;
  letter-spacing: -0.03em;
}

.specimen-dark p {
  margin: 0;
  color: #cfcfcf;
  font-size: 0.92rem;
  line-height: 1.65;
}

.flow-steps {
  list-style: none;
  margin: 0.4rem 0 0;
  padding: 1.2rem 0 0;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  border-block-start: 1px solid rgba(255, 255, 255, 0.14);
}

.flow-steps li {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr);
  gap: 0.85rem;
  align-items: start;
}

.flow-num {
  inline-size: 36px;
  block-size: 36px;
  border-radius: 999px;
  display: inline-grid;
  place-items: center;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--mm-ink);
}

.flow-num-lime {
  background: var(--mm-green);
}

.flow-num-yellow {
  background: var(--mm-yellow);
}

.flow-num-teal {
  background: var(--mm-teal);
}

.flow-steps strong {
  display: block;
  font-size: 0.9rem;
  color: var(--mm-white);
}

.flow-steps li > div span {
  font-size: 0.82rem;
  color: #bdbdbd;
}

.form-title {
  margin: 0 0 1.2rem;
  font-family: var(--font-display);
  font-size: 1.28rem;
  font-weight: 600;
  letter-spacing: -0.025em;
}

.enquiry-stack {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.team-fieldset {
  border: 0;
  margin: 0;
  padding: 0;
}

.team-fieldset legend {
  font-size: 0.82rem;
  font-weight: 600;
  margin-block-end: 0.45rem;
}

.radio-pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.7rem;
}

.radio-tile {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  column-gap: 0.6rem;
  row-gap: 0.08rem;
  align-items: start;
  padding: 0.85rem 0.95rem;
  border: 1.5px solid var(--mm-line-strong);
  border-radius: 14px;
  background: var(--mm-white);
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease;
}

.radio-tile:hover {
  border-color: var(--mm-green);
}

.radio-tile:has(input:checked) {
  border-color: var(--mm-green-dk);
  background: var(--mm-mint);
  box-shadow: 0 0 0 3px rgba(130, 195, 65, 0.18);
}

.radio-tile input {
  grid-row: 1 / span 2;
  margin-block-start: 0.24rem;
  accent-color: var(--mm-green-dk);
}

.radio-tile strong {
  display: block;
  font-size: 0.88rem;
}

.radio-tile small {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--mm-green-dk);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

/* Empty State */
.empty-box {
  text-align: center;
  padding: 2.5rem 1.25rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.85rem;
  color: var(--mm-mute);
}

.empty-box p {
  margin: 0;
}

/* Responsive breakpoints */
@media (max-width: 1080px) {
  .bento-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .hero-counter-card {
    grid-column: 1 / -1;
  }
  .clock-pill {
    display: none;
  }
}

@media (max-width: 900px) {
  .topbar {
    border-radius: 22px;
    flex-wrap: wrap;
    padding: 0.65rem 0.85rem;
  }
  .nav-pill {
    order: 3;
    width: 100%;
    justify-content: center;
  }
  .nav-pill-btn {
    flex: 1;
    text-align: center;
    padding-inline: 0.6rem;
    font-size: 0.82rem;
  }
  .dossier-grid,
  .specimen-grid {
    grid-template-columns: 1fr;
  }
  .meta-card {
    position: static;
  }
  .tape-row {
    grid-template-columns: auto minmax(0, 1fr) auto auto;
  }
  .tape-id,
  .tape-owner,
  .tape-time {
    display: none;
  }
}

.mobile-only-cta {
  display: none;
}

@media (max-width: 640px) {
  .bento-grid {
    grid-template-columns: 1fr;
  }
  .radio-pair {
    grid-template-columns: 1fr;
  }
  .operator-select {
    max-inline-size: 132px;
  }
  .topbar-cta {
    display: none;
  }
  .mobile-only-cta {
    display: inline-flex;
  }
}

@media (prefers-reduced-motion: reduce) {
  * {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
`;

export function DeskStyles() {
  return <style>{GLOBAL_STYLES}</style>;
}

export function LogoMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <defs>
        <linearGradient
          id="mmLogoGrad"
          x1="0"
          y1="36"
          x2="36"
          y2="0"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#82c341" />
          <stop offset="100%" stopColor="#09ce91" />
        </linearGradient>
      </defs>
      <rect width="36" height="36" rx="11" fill="url(#mmLogoGrad)" />
      <rect x="8.5" y="10.5" width="19" height="15" rx="4" fill="#1c1c1c" />
      <path
        d="M12 14.5L18 19L24 14.5"
        stroke="#ffffff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="26.5" cy="9.5" r="3.5" fill="#fdb913" stroke="#1c1c1c" strokeWidth="1.2" />
    </svg>
  );
}

const AVATAR_SIZE_CLASS = {
  sm: 'avatar-sm',
  md: '',
  lg: 'avatar-lg',
};

const AVATAR_TONE_CLASS = {
  dark: 'avatar-dark',
  accounts: 'avatar-accounts',
  sales: 'avatar-sales',
};

export function StampAvatar({ name, tone = 'sales', size = 'md' }) {
  const sizeClass = AVATAR_SIZE_CLASS[size] ?? '';
  const toneClass = AVATAR_TONE_CLASS[tone] ?? 'avatar-sales';
  return (
    <span className={`avatar ${toneClass} ${sizeClass}`.trim()} aria-hidden="true">
      {getInitials(name)}
    </span>
  );
}

export function TeamStamp({ team }) {
  const tone = team === 'accounts' ? 'team-pill-accounts' : 'team-pill-sales';
  return <span className={`team-pill ${tone}`}>{team}</span>;
}

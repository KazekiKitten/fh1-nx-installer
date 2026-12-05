<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>FH1-nx Installer</title>
<style>
  :root {
    --bg: #f5f6f8;
    --surface: #ffffff;
    --surface-alt: #f0f2f5;
    --fg: #111318;
    --muted: #5c6370;
    --border: #e2e5eb;
    --border-strong: #cbd1dc;
    --accent: #d43d1a;
    --accent-hover: #b83213;
    --accent-soft: rgba(212, 61, 26, 0.08);
    --ok: #15803d;
    --ok-soft: rgba(21, 128, 61, 0.1);
    --bad: #c62828;
    --bad-soft: rgba(198, 40, 40, 0.07);
    --bad-border: rgba(198, 40, 40, 0.28);
    --info-soft: rgba(37, 99, 235, 0.07);
    --info-border: rgba(37, 99, 235, 0.25);
    --info-fg: #1d4ed8;
    --code-bg: #eef0f4;
    --term-bg: #121419;
    --term-fg: #e2e6ee;
    --term-muted: #8b94a5;
    --shadow-sm: 0 1px 2px rgba(16, 24, 40, 0.05);
    --shadow-md: 0 4px 14px rgba(16, 24, 40, 0.06);
    --radius: 12px;
    --radius-sm: 8px;
  }

  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --bg: #0e1014;
      --surface: #161920;
      --surface-alt: #1e222b;
      --fg: #f0f2f6;
      --muted: #98a1b2;
      --border: #272c38;
      --border-strong: #3a4152;
      --accent: #f05a30;
      --accent-hover: #ff6e45;
      --accent-soft: rgba(240, 90, 48, 0.14);
      --ok: #4ade80;
      --ok-soft: rgba(74, 222, 128, 0.14);
      --bad: #f87171;
      --bad-soft: rgba(248, 113, 113, 0.1);
      --bad-border: rgba(248, 113, 113, 0.32);
      --info-soft: rgba(96, 165, 250, 0.1);
      --info-border: rgba(96, 165, 250, 0.28);
      --info-fg: #93c5fd;
      --code-bg: #222733;
      --term-bg: #0a0c10;
      --term-fg: #e2e6ee;
      --term-muted: #7f899c;
      --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.3);
      --shadow-md: 0 6px 18px rgba(0, 0, 0, 0.35);
    }
  }

  :root[data-theme="dark"] {
    --bg: #0e1014;
    --surface: #161920;
    --surface-alt: #1e222b;
    --fg: #f0f2f6;
    --muted: #98a1b2;
    --border: #272c38;
    --border-strong: #3a4152;
    --accent: #f05a30;
    --accent-hover: #ff6e45;
    --accent-soft: rgba(240, 90, 48, 0.14);
    --ok: #4ade80;
    --ok-soft: rgba(74, 222, 128, 0.14);
    --bad: #f87171;
    --bad-soft: rgba(248, 113, 113, 0.1);
    --bad-border: rgba(248, 113, 113, 0.32);
    --info-soft: rgba(96, 165, 250, 0.1);
    --info-border: rgba(96, 165, 250, 0.28);
    --info-fg: #93c5fd;
    --code-bg: #222733;
    --term-bg: #0a0c10;
    --term-fg: #e2e6ee;
    --term-muted: #7f899c;
    --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.3);
    --shadow-md: 0 6px 18px rgba(0, 0, 0, 0.35);
  }

  *, *::before, *::after { box-sizing: border-box; }
  [hidden] { display: none !important; }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  body {
    margin: 0;
    background: var(--bg);
    color: var(--fg);
    font: 15px/1.6 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }

  a {
    color: var(--accent);
    text-decoration: none;
    font-weight: 500;
  }
  a:hover { text-decoration: underline; }

  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 0.86em;
    background: var(--code-bg);
    padding: 0.12em 0.42em;
    border-radius: 5px;
  }

  main {
    max-width: 780px;
    margin: 0 auto;
    padding: 32px 18px 64px;
  }

  /* Header */
  .hero {
    margin-bottom: 24px;
  }

  .hero-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 10px;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .brand-mark {
    width: 38px;
    height: 38px;
    border-radius: 10px;
    background: var(--accent);
    color: #fff;
    display: grid;
    place-items: center;
    font-weight: 800;
    font-size: 14px;
    letter-spacing: -0.04em;
    flex-shrink: 0;
    box-shadow: var(--shadow-sm);
  }

  h1 {
    font-size: 1.55rem;
    line-height: 1.2;
    letter-spacing: -0.025em;
    margin: 0;
  }

  .subtitle {
    margin: 2px 0 0;
    color: var(--muted);
    font-size: 0.92rem;
  }

  .theme-btn {
    background: var(--surface);
    color: var(--muted);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 7px 10px;
    font: 500 13px/1 inherit;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    box-shadow: var(--shadow-sm);
    transition: border-color 0.15s, color 0.15s;
  }
  .theme-btn:hover {
    color: var(--fg);
    border-color: var(--border-strong);
  }

  .trust-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 14px 0 16px;
  }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--muted);
    background: var(--surface);
    border: 1px solid var(--border);
    padding: 4px 10px;
    border-radius: 999px;
  }
  .pill svg { flex-shrink: 0; color: var(--ok); }

  .lead {
    margin: 0 0 16px;
    color: var(--muted);
  }

  /* Alert banner */
  .warning {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    background: var(--bad-soft);
    border: 1px solid var(--bad-border);
    border-left: 4px solid var(--bad);
    border-radius: var(--radius-sm);
    padding: 12px 14px;
    margin: 0 0 24px;
    font-size: 0.9rem;
    line-height: 1.5;
  }
  .warning svg {
    color: var(--bad);
    flex-shrink: 0;
    margin-top: 2px;
  }
  .warning p { margin: 0; }
  .warning strong { color: var(--bad); }

  /* Step Cards (styled fieldsets so app.js hooks stay intact) */
  fieldset.card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 20px;
    margin: 0 0 16px;
    box-shadow: var(--shadow-sm);
    transition: border-color 0.2s ease, box-shadow 0.2s ease;
  }

  fieldset.card.has-selection {
    border-color: var(--ok);
    box-shadow: 0 0 0 1px var(--ok-soft), var(--shadow-sm);
  }

  .card-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 8px;
  }

  .card-title-group {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .step-num {
    font-family: ui-monospace, SFMono-Regular, monospace;
    font-size: 12px;
    font-weight: 700;
    color: var(--accent);
    background: var(--accent-soft);
    padding: 2px 7px;
    border-radius: 6px;
  }

  .card-title {
    font-size: 1.05rem;
    font-weight: 650;
    letter-spacing: -0.01em;
    margin: 0;
  }

  .badge {
    font-size: 12px;
    font-weight: 600;
    padding: 2px 9px;
    border-radius: 999px;
    white-space: nowrap;
  }
  .badge-optional {
    background: var(--surface-alt);
    color: var(--muted);
    border: 1px solid var(--border);
  }
  .badge-ready {
    display: none;
    background: var(--ok-soft);
    color: var(--ok);
    border: 1px solid transparent;
  }
  fieldset.card.has-selection .badge-optional { display: none; }
  fieldset.card.has-selection .badge-ready { display: inline-flex; align-items: center; gap: 4px; }

  .card-desc {
    margin: 0 0 14px;
    color: var(--muted);
    font-size: 0.9rem;
  }

  .meta-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: -6px 0 14px;
  }
  .meta-tag {
    font-family: ui-monospace, SFMono-Regular, monospace;
    font-size: 11.5px;
    color: var(--muted);
    background: var(--surface-alt);
    border: 1px solid var(--border);
    padding: 1px 7px;
    border-radius: 5px;
  }

  /* Segmented Radio Controls */
  .segmented {
    display: inline-flex;
    flex-wrap: wrap;
    background: var(--surface-alt);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 3px;
    gap: 3px;
    margin-bottom: 12px;
  }

  .seg-option {
    position: relative;
    margin: 0;
    cursor: pointer;
  }

  .seg-option input[type="radio"] {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
    pointer-events: none;
  }

  .seg-option span {
    display: block;
    padding: 6px 13px;
    border-radius: 7px;
    font-size: 0.85rem;
    font-weight: 550;
    color: var(--muted);
    transition: background 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
    user-select: none;
  }

  .seg-option:hover span { color: var(--fg); }

  .seg-option input[type="radio"]:checked + span {
    background: var(--surface);
    color: var(--fg);
    box-shadow: var(--shadow-sm);
  }

  .seg-option input[type="radio"]:focus-visible + span {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  /* File Picker Row */
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0;
  }

  input[type="file"] {
    flex: 1;
    min-width: 0;
    font: 0.88rem/1.4 inherit;
    color: var(--muted);
    background: var(--surface-alt);
    border: 1.5px dashed var(--border-strong);
    border-radius: var(--radius-sm);
    padding: 10px 12px;
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s;
  }

  input[type="file"]:hover,
  input[type="file"].drag-over {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  input[type="file"]::file-selector-button {
    font: 600 0.84rem/1 inherit;
    padding: 7px 12px;
    margin-right: 12px;
    border-radius: 6px;
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--fg);
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s;
  }

  input[type="file"]::file-selector-button:hover {
    border-color: var(--accent);
  }

  .summary-text {
    margin: 10px 0 0;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .summary-text:empty { display: none; }

  /* Buttons */
  button {
    font: 600 0.95rem/1.2 inherit;
    border-radius: var(--radius-sm);
    border: 0;
    cursor: pointer;
    transition: background 0.15s ease, transform 0.08s ease, opacity 0.15s ease, border-color 0.15s ease;
  }

  button.secondary {
    background: var(--surface);
    color: var(--muted);
    border: 1px solid var(--border-strong);
    padding: 10px 14px;
    font-size: 0.85rem;
    flex-shrink: 0;
  }
  button.secondary:hover {
    color: var(--bad);
    border-color: var(--bad-border);
    background: var(--bad-soft);
  }

  /* Build & Output Panel */
  .action-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 20px;
    margin: 20px 0 32px;
    box-shadow: var(--shadow-md);
  }

  .action-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
  }

  #start {
    width: 100%;
    padding: 13px 20px;
    background: var(--accent);
    color: #fff;
    font-size: 1rem;
    letter-spacing: -0.01em;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }
  #start:hover:not(:disabled) { background: var(--accent-hover); }
  #start:active:not(:disabled) { transform: translateY(1px); }
  #start:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .stream-hint {
    margin: 10px 0 0;
    font-size: 0.83rem;
    color: var(--muted);
    text-align: center;
  }

  progress {
    width: 100%;
    height: 10px;
    margin: 16px 0 6px;
    appearance: none;
    border: none;
    border-radius: 999px;
    overflow: hidden;
    background: var(--surface-alt);
  }
  progress::-webkit-progress-bar {
    background: var(--surface-alt);
    border-radius: 999px;
  }
  progress::-webkit-progress-value {
    background: var(--accent);
    border-radius: 999px;
    transition: width 0.15s ease;
  }
  progress::-moz-progress-bar {
    background: var(--accent);
    border-radius: 999px;
  }

  #status {
    margin: 8px 0 0;
    font-size: 0.88rem;
    color: var(--muted);
  }
  #status:empty { display: none; }

  .error {
    color: var(--bad) !important;
    font-weight: 600;
  }

  #log {
    background: var(--term-bg);
    color: var(--term-fg);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 12px 14px;
    font: 12.5px/1.55 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 280px;
    overflow: auto;
    margin-top: 12px;
  }
  #log:empty { display: none; }

  /* Post-Install Guide */
  .guide-section {
    margin-top: 36px;
  }

  .guide-section h2 {
    font-size: 1.2rem;
    letter-spacing: -0.02em;
    margin: 0 0 14px;
  }

  .steps-list {
    list-style: none;
    padding: 0;
    margin: 0 0 18px;
    display: grid;
    gap: 12px;
  }

  .steps-list li {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 13px 15px;
    font-size: 0.92rem;
  }

  .steps-list .idx {
    width: 24px;
    height: 24px;
    border-radius: 999px;
    background: var(--surface-alt);
    border: 1px solid var(--border-strong);
    color: var(--fg);
    font-size: 12px;
    font-weight: 700;
    display: grid;
    place-items: center;
    flex-shrink: 0;
    margin-top: 1px;
  }

  .tree-card {
    background: var(--term-bg);
    color: var(--term-fg);
    border-radius: var(--radius);
    border: 1px solid var(--border);
    overflow: hidden;
    margin: 16px 0;
  }

  .tree-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 9px 14px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    font: 600 12.5px/1 ui-monospace, SFMono-Regular, monospace;
    color: var(--term-muted);
  }

  .copy-btn {
    background: rgba(255, 255, 255, 0.08);
    color: var(--term-fg);
    border: 1px solid rgba(255, 255, 255, 0.14);
    padding: 4px 10px;
    font-size: 11.5px;
    border-radius: 6px;
  }
  .copy-btn:hover { background: rgba(255, 255, 255, 0.15); }

  .tree-card pre {
    margin: 0;
    padding: 14px 16px;
    overflow-x: auto;
    font: 13px/1.6 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    background: transparent;
  }
  .tree-card .t-dir { color: #7dd3fc; font-weight: 600; }
  .tree-card .t-file { color: #f8fafc; }
  .tree-card .t-note { color: var(--term-muted); }
  .tree-card .t-gen { color: #86efac; }

  .callout-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 12px;
    margin-top: 16px;
  }

  .callout {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 13px 15px;
    font-size: 0.88rem;
  }
  .callout-title {
    font-weight: 650;
    margin: 0 0 4px;
    font-size: 0.9rem;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .callout p { margin: 0; color: var(--muted); }
  .callout.info {
    background: var(--info-soft);
    border-color: var(--info-border);
  }
  .callout.info .callout-title { color: var(--info-fg); }

  footer {
    margin-top: 40px;
    padding-top: 20px;
    border-top: 1px solid var(--border);
    color: var(--muted);
    font-size: 0.83rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 8px 16px;
  }
  footer p { margin: 0; }

  @media (max-width: 560px) {
    main { padding: 20px 14px 48px; }
    fieldset.card, .action-panel { padding: 16px; }
    .row { flex-direction: column; align-items: stretch; }
    .segmented { width: 100%; }
    .seg-option { flex: 1; text-align: center; }
  }
</style>
</head>
<body>
<main>
  <header class="hero">
    <div class="hero-top">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true">FH1</div>
        <div>
          <h1>FH1-nx Installer</h1>
          <p class="subtitle">Browser-based packager for Nintendo Switch</p>
        </div>
      </div>
      <button type="button" class="theme-btn" id="theme-toggle" aria-label="Toggle color theme">
        <span id="theme-label">Theme</span>
      </button>
    </div>

    <div class="trust-strip">
      <span class="pill">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
        100% local in browser
      </span>
      <span class="pill">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
        Files are never uploaded
      </span>
      <span class="pill">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        Streams directly to .zip
      </span>
    </div>

    <p class="lead">Builds FH1-nx's <code>game_root</code>, <code>title-update-v4</code>, and <code>dlc</code> folders
      from your own Forza Horizon disc, Title Update 4, and Xbox 360 DLC packs. The homebrew executable itself comes from
      the <a href="https://github.com/KazekiKitten/fh1-nx/releases" target="_blank" rel="noopener">GitHub releases page</a>.</p>

    <div class="warning" role="note">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
      <p><strong>Official sources only:</strong> this page and
        <a href="https://github.com/KazekiKitten/fh1-nx/releases" target="_blank" rel="noopener">github.com/KazekiKitten/fh1-nx/releases</a>.
        FH1-nx is free and never includes game files. If you paid for it, or got an NSP with the game bundled inside,
        it's an unofficial pirated repack (possibly modified and not supported).</p>
    </div>
  </header>

  <!-- Step 1: Base Game -->
  <fieldset class="card" data-step="game">
    <legend class="sr-only">Base game (optional if packaging DLC / TU4 only)</legend>
    <div class="card-header">
      <div class="card-title-group">
        <span class="step-num">01</span>
        <h2 class="card-title">Base Game</h2>
      </div>
      <span class="badge badge-optional">Optional if add-ons only</span>
      <span class="badge badge-ready">Ready</span>
    </div>
    <p class="card-desc">USA retail disc as an <code>.iso</code> or extracted folder containing <code>default.xex</code> and <code>media</code>.</p>
    <div class="meta-tags">
      <span class="meta-tag">MS-2505</span>
      <span class="meta-tag">USA Retail</span>
      <span class="meta-tag">→ game_root/</span>
    </div>

    <div class="segmented" role="radiogroup" aria-label="Base game source format">
      <label class="seg-option">
        <input type="radio" name="kind" value="iso" checked>
        <span>Disc image (.iso)</span>
      </label>
      <label class="seg-option">
        <input type="radio" name="kind" value="folder">
        <span>Extracted folder</span>
      </label>
    </div>

    <div class="row">
      <input type="file" id="iso" accept=".iso">
      <input type="file" id="folder" webkitdirectory hidden>
      <button type="button" id="clear-game" class="secondary" hidden>Clear</button>
    </div>
  </fieldset>

  <!-- Step 2: Title Update 4 -->
  <fieldset class="card" data-step="tu4">
    <legend class="sr-only">Title Update 4 (optional)</legend>
    <div class="card-header">
      <div class="card-title-group">
        <span class="step-num">02</span>
        <h2 class="card-title">Title Update 4</h2>
      </div>
      <span class="badge badge-optional">Optional</span>
      <span class="badge badge-ready">Ready</span>
    </div>
    <p class="card-desc">Official Xbox 360 Title Update 4: raw STFS package, <code>.zip</code> archive, or extracted folder
      with <code>default.xexp</code>, <code>media.zip</code>, and facade patches. Required for <code>fh1nx_v4.nro</code>
      and the 1000 Club Expansion.</p>
    <div class="meta-tags">
      <span class="meta-tag">4000D145</span>
      <span class="meta-tag">STFS / ZIP / Folder</span>
      <span class="meta-tag">→ title-update-v4/</span>
    </div>

    <div class="segmented" role="radiogroup" aria-label="Title Update 4 source format">
      <label class="seg-option">
        <input type="radio" name="tu4-kind" value="file" checked>
        <span>TU4 package / .zip file(s)</span>
      </label>
      <label class="seg-option">
        <input type="radio" name="tu4-kind" value="folder">
        <span>Extracted TU4 folder</span>
      </label>
    </div>

    <div class="row">
      <input type="file" id="tu4-file" multiple>
      <input type="file" id="tu4-folder" webkitdirectory hidden>
      <button type="button" id="clear-tu4" class="secondary" hidden>Clear</button>
    </div>
    <p id="tu4-summary" class="summary-text muted"></p>
  </fieldset>

  <!-- Step 3: DLC Packs -->
  <fieldset class="card" data-step="dlc">
    <legend class="sr-only">DLC packs (optional)</legend>
    <div class="card-header">
      <div class="card-title-group">
        <span class="step-num">03</span>
        <h2 class="card-title">DLC Packs</h2>
      </div>
      <span class="badge badge-optional">Optional</span>
      <span class="badge badge-ready">Ready</span>
    </div>
    <p class="card-desc">One or more Xbox 360 Marketplace STFS packages, <code>.zip</code> archives containing them, or an
      extracted <code>4D5309C9</code> folder. Verified and unpacked with exact <code>.header</code> metadata
      (known corrupt Rally dumps are automatically rejected).</p>
    <div class="meta-tags">
      <span class="meta-tag">4D5309C9</span>
      <span class="meta-tag">Verified + .header</span>
      <span class="meta-tag">→ dlc/</span>
    </div>

    <div class="segmented" role="radiogroup" aria-label="DLC source format">
      <label class="seg-option">
        <input type="radio" name="dlc-kind" value="files" checked>
        <span>DLC STFS / .zip file(s)</span>
      </label>
      <label class="seg-option">
        <input type="radio" name="dlc-kind" value="folder">
        <span>DLC folder</span>
      </label>
    </div>

    <div class="row">
      <input type="file" id="dlc-files" multiple>
      <input type="file" id="dlc-folder" webkitdirectory hidden>
      <button type="button" id="clear-dlc" class="secondary" hidden>Clear</button>
    </div>
    <p id="dlc-summary" class="summary-text muted"></p>
  </fieldset>

  <!-- Action & Progress Panel -->
  <section class="action-panel" aria-label="Build output">
    <div class="action-top">
      <button id="start" disabled>Create fh1-nx.zip</button>
    </div>
    <p class="stream-hint">Keep this tab open while downloading. Works best in Chrome or Edge on desktop.</p>

    <progress id="progress" max="1" value="0" hidden></progress>
    <p id="status" class="muted" aria-live="polite"></p>
    <div id="log" role="log" aria-live="polite"></div>
  </section>

  <!-- Post-Install Instructions -->
  <section class="guide-section">
    <h2>Install on your Switch</h2>

    <ol class="steps-list">
      <li>
        <span class="idx">1</span>
        <div>Extract your generated zip (<code>fh1-nx.zip</code> or <code>fh1-nx-addons.zip</code>) directly into
          <code>sdmc:/switch/</code>.</div>
      </li>
      <li>
        <span class="idx">2</span>
        <div>Download the latest <code>fh1-nx-vX.Y.Z.zip</code> from the
          <a href="https://github.com/KazekiKitten/fh1-nx/releases" target="_blank" rel="noopener">releases page</a>
          and extract it into <code>sdmc:/switch/</code> as well.</div>
      </li>
      <li>
        <span class="idx">3</span>
        <div>Launch via <strong>Title Override</strong> (hold <code>R</code> while opening any installed game) or a
          forwarder configured with a <strong>39-bit address space</strong>.</div>
      </li>
    </ol>

    <div class="tree-card">
      <div class="tree-bar">
        <span>Expected SD card layout</span>
        <button type="button" class="copy-btn" id="copy-path">Copy /switch/fh1-nx/</button>
      </div>
      <pre><span class="t-dir">/switch/fh1-nx/</span>
  <span class="t-file">fh1nx.nro</span>             <span class="t-note"># release: base disc build</span>
  <span class="t-file">fh1nx_v4.nro</span>          <span class="t-note"># release: optional TU4 build</span>
  <span class="t-file">deko3d_glsl.bin</span>       <span class="t-note"># release: shaders</span>
  <span class="t-file">fh1_shaders.nfsspv</span>    <span class="t-note"># release: shaders</span>
  <span class="t-file">shadercache_dksh.bin</span>  <span class="t-note"># release: compiled Switch shaders</span>
  <span class="t-file">fh1nx.toml</span>            <span class="t-note"># release: settings</span>
  <span class="t-gen">game_root/</span>            <span class="t-note"># this page: base game files</span>
  <span class="t-gen">title-update-v4/</span>      <span class="t-note"># this page: verified TU4 files (optional)</span>
  <span class="t-gen">dlc/</span>                  <span class="t-note"># this page: unpacked DLC + headers (optional)</span></pre>
    </div>

    <div class="callout-grid">
      <div class="callout">
        <p class="callout-title">Avoid Album / Applet Mode</p>
        <p>Applet mode does not provide enough memory to run FH1-nx. Always use Title Override or a 39-bit forwarder.</p>
      </div>
      <div class="callout info">
        <p class="callout-title">Managing & Importing DLC</p>
        <p>Toggle packs in-game under <strong>Settings &rarr; DLC</strong>, or drop raw Xbox 360 STFS files into
          <code>sdmc:/switch/fh1-nx/dlc/import/</code> to unpack them automatically on launch.</p>
      </div>
    </div>
  </section>

  <footer>
    <p>FH1-nx is an unofficial fan project, not affiliated with Microsoft, Playground Games, or Turn 10. Game, update, and DLC files come from your own copies.</p>
    <p>Source: <a href="https://github.com/KazekiKitten/fh1-nx" target="_blank" rel="noopener">github.com/KazekiKitten/fh1-nx</a> (GPL-3.0)</p>
  </footer>
</main>

<script type="module" src="app.js"></script>
<script>
  // Non-invasive UI enhancements (leaves app.js state and handlers untouched)
  (() => {
    const root = document.documentElement;
    const themeBtn = document.getElementById('theme-toggle');
    const themeLabel = document.getElementById('theme-label');

    const getEffectiveTheme = () =>
      root.getAttribute('data-theme') ||
      (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

    const syncThemeLabel = () => {
      themeLabel.textContent = getEffectiveTheme() === 'dark' ? 'Light mode' : 'Dark mode';
    };

    const saved = localStorage.getItem('fh1nx-theme');
    if (saved === 'light' || saved === 'dark') root.setAttribute('data-theme', saved);
    syncThemeLabel();

    themeBtn.addEventListener('click', () => {
      const next = getEffectiveTheme() === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      localStorage.setItem('fh1nx-theme', next);
      syncThemeLabel();
    });

    // Reflect selected state on each card without interfering with app.js
    const updateCardState = (card) => {
      const inputs = card.querySelectorAll('input[type="file"]');
      const hasFiles = Array.from(inputs).some((el) => el.files && el.files.length > 0);
      card.classList.toggle('has-selection', hasFiles);
    };

    document.querySelectorAll('fieldset.card').forEach((card) => {
      card.addEventListener('change', () => setTimeout(() => updateCardState(card), 0));
      card.querySelectorAll('button.secondary').forEach((btn) => {
        btn.addEventListener('click', () => setTimeout(() => updateCardState(card), 0));
      });
    });

    // Drag-over visual feedback on native file inputs
    document.querySelectorAll('input[type="file"]').forEach((input) => {
      ['dragenter', 'dragover'].forEach((evt) =>
        input.addEventListener(evt, () => input.classList.add('drag-over'))
      );
      ['dragleave', 'drop'].forEach((evt) =>
        input.addEventListener(evt, () => input.classList.remove('drag-over'))
      );
    });

    // Auto-scroll log output as app.js appends messages
    const logEl = document.getElementById('log');
    if (logEl) {
      new MutationObserver(() => {
        logEl.scrollTop = logEl.scrollHeight;
      }).observe(logEl, { childList: true, characterData: true, subtree: true });
    }

    // Copy SD card path helper
    const copyBtn = document.getElementById('copy-path');
    if (copyBtn && navigator.clipboard) {
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText('/switch/fh1-nx/');
          const orig = copyBtn.textContent;
          copyBtn.textContent = 'Copied!';
          setTimeout(() => { copyBtn.textContent = orig; }, 1600);
        } catch {}
      });
    }
  })();
</script>
</body>
</html>

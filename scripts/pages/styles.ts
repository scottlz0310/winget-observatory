// GitHub Pages ダッシュボード用の埋め込み CSS 定数

export const DASHBOARD_CSS = `    :root {
      --bg-color: #f8fafc;
      --card-bg: #ffffff;
      --text-color: #0f172a;
      --text-muted: #64748b;
      --border-color: #e2e8f0;
      --primary: #2563eb;
      --primary-light: #eff6ff;
      --queue-frontier-band: var(--primary-light);
      --success: #16a34a;
      --warning: #d97706;
      --danger: #dc2626;
      --code-bg: #f1f5f9;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg-color: #0f172a;
        --card-bg: #1e293b;
        --text-color: #f8fafc;
        --text-muted: #94a3b8;
        --border-color: #334155;
        --primary: #3b82f6;
        --primary-light: #1e3a8a;
        --queue-frontier-band: rgb(255 255 255 / 4%);
        --success: #22c55e;
        --warning: #f59e0b;
        --danger: #ef4444;
        --code-bg: #0f172a;
      }
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background-color: var(--bg-color);
      color: var(--text-color);
      line-height: 1.6;
      padding: 1.5rem;
    }
    .container { max-width: 1100px; margin: 0 auto; }
    header {
      margin-bottom: 2rem;
      border-bottom: 1px solid var(--border-color);
      padding-bottom: 1.5rem;
    }
    h1 { font-size: 1.875rem; font-weight: 700; margin-bottom: 0.5rem; display: flex; align-items: center; gap: 0.5rem; }
    .meta-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 1rem;
      font-size: 0.875rem;
      color: var(--text-muted);
      align-items: center;
    }
    .badge {
      display: inline-block;
      padding: 0.25rem 0.6rem;
      border-radius: 9999px;
      font-size: 0.75rem;
      font-weight: 600;
      background-color: var(--primary-light);
      color: var(--primary);
      text-decoration: none;
    }
    .delta-badge {
      display: inline-block;
      padding: 0.15rem 0.45rem;
      border-radius: 4px;
      font-size: 0.75rem;
      font-weight: 600;
      line-height: 1.2;
    }
    .delta-progress {
      background-color: #dcfce7;
      color: #15803d;
    }
    .delta-rewind {
      background-color: #fee2e2;
      color: #b91c1c;
    }
    .delta-neutral {
      background-color: var(--code-bg);
      color: var(--text-muted);
    }
    @media (prefers-color-scheme: dark) {
      .delta-progress {
        background-color: #14532d;
        color: #86efac;
      }
      .delta-rewind {
        background-color: #7f1d1d;
        color: #fca5a5;
      }
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 1.25rem;
      margin-bottom: 2rem;
    }
    .card {
      background-color: var(--card-bg);
      border: 1px solid var(--border-color);
      border-radius: 0.75rem;
      padding: 1.25rem;
      box-shadow: 0 1px 3px rgba(0,0,0,0.05);
      min-width: 0;
    }
    .card-title {
      font-size: 0.875rem;
      color: var(--text-muted);
      font-weight: 500;
      margin-bottom: 0.5rem;
    }
    .card-value {
      font-size: 1.75rem;
      font-weight: 700;
      color: var(--text-color);
    }
    .card-subtext {
      font-size: 0.75rem;
      color: var(--text-muted);
      margin-top: 0.35rem;
      display: flex;
      align-items: center;
      gap: 0.4rem;
      flex-wrap: wrap;
    }
    .stat-card {
      padding: 1rem 1.25rem;
    }
    .flow-container {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      background-color: var(--card-bg);
      border: 1px solid var(--border-color);
      border-radius: 0.75rem;
      padding: 1.5rem;
      margin-bottom: 2rem;
      overflow-x: auto;
    }
    .flow-node {
      background-color: var(--code-bg);
      border: 1px solid var(--border-color);
      border-radius: 0.5rem;
      padding: 0.75rem 1rem;
      text-align: center;
      min-width: 120px;
      flex-shrink: 0;
    }
    .flow-node.target {
      border: 2px solid var(--primary);
      background-color: var(--primary-light);
    }
    .flow-arrow {
      color: var(--text-muted);
      font-weight: bold;
      font-size: 1rem;
      text-align: center;
      white-space: nowrap;
    }
    .flow-arrow-note {
      font-size: 0.75rem;
      font-weight: normal;
    }
    .section-title {
      font-size: 1.25rem;
      font-weight: 600;
      margin: 2rem 0 1rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 1.5rem;
      font-size: 0.875rem;
      background-color: var(--card-bg);
      border-radius: 0.75rem;
      overflow: hidden;
      border: 1px solid var(--border-color);
    }
    th, td {
      padding: 0.75rem 1rem;
      text-align: left;
      border-bottom: 1px solid var(--border-color);
    }
    th {
      background-color: var(--code-bg);
      font-weight: 600;
      color: var(--text-muted);
    }
    tr:last-child td { border-bottom: none; }
    tr:hover td { background-color: rgba(148, 163, 184, 0.05); }
    .progress-bar { height: 6px; background-color: var(--code-bg); border-radius: 3px; margin-top: 0.4rem; overflow: hidden; }
    .progress-bar > div { height: 100%; background-color: var(--success); border-radius: 3px; }
    .samples-summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 0.75rem;
      margin-bottom: 1rem;
    }
    .samples-summary-card {
      background-color: var(--card-bg);
      border: 1px solid var(--border-color);
      border-radius: 0.65rem;
      padding: 0.85rem 1rem;
    }
    .sample-filter-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-bottom: 0.75rem;
      align-items: center;
    }
    .chart-controls {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem 1rem;
      margin-bottom: 0.75rem;
    }
    .chart-controls .sample-filter-bar {
      margin-bottom: 0;
    }
    .sample-filter-btn {
      cursor: pointer;
      border: 1px solid var(--border-color);
      background-color: var(--card-bg);
      color: var(--text-color);
      border-radius: 9999px;
      padding: 0.35rem 0.85rem;
      font-size: 0.8125rem;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }
    .sample-filter-btn:hover {
      border-color: var(--primary);
    }
    .sample-filter-btn.is-active {
      background-color: var(--primary-light);
      border-color: var(--primary);
      color: var(--primary);
    }
    .sample-filter-count {
      font-size: 0.75rem;
      opacity: 0.85;
    }
    .sample-nowrap {
      white-space: nowrap;
    }
    .sample-table th, .sample-table td {
      padding: 0.65rem 0.75rem;
    }
    .sample-row-first-timer td {
      background-color: rgba(22, 163, 74, 0.04);
    }
    .sample-row-same-condition td {
      background-color: rgba(22, 163, 74, 0.09);
    }
    .sample-row-same-condition td:first-child {
      border-left: 4px solid var(--success);
    }
    .dashboard-hero-split,
    .dashboard-split {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 1.5rem;
      margin-bottom: 1.5rem;
    }
    .dashboard-hero-split > *,
    .dashboard-split > *,
    .dashboard-stack > * {
      min-width: 0;
    }
    .dashboard-stack {
      display: flex;
      flex-direction: column;
    }
    .kpi-grid {
      margin-bottom: 0;
    }
    .hero-timeline {
      margin: 0.75rem 0;
    }
    .hero-timeline svg {
      max-width: 820px;
      max-height: 155px;
      margin: 0 auto;
    }
    .chart-card svg {
      max-width: 960px;
      max-height: 420px;
      margin: 0 auto;
    }
    .forecast-panel { margin-bottom: 0.5rem; }
    .hero-band-card {
      border: 2px solid var(--primary);
      margin-bottom: 0;
      background: linear-gradient(to bottom right, var(--card-bg), rgba(37, 99, 235, 0.04));
    }
    .hero-band-summary {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 1rem;
      margin: 0.75rem 0;
    }
    .hero-band-box {
      background-color: var(--card-bg);
      border: 1px solid var(--border-color);
      border-radius: 0.5rem;
      padding: 0.85rem 1rem;
    }
    .hero-band-box.is-mainstream {
      border-left: 4px solid var(--primary);
    }
    .hero-asymmetry {
      margin-top: 0.45rem;
      padding: 0.4rem 0.6rem;
      background-color: var(--code-bg);
      border-radius: 0.375rem;
      border-left: 3px solid var(--warning);
      font-size: 0.75rem;
      color: var(--text-color);
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }
    .hero-asymmetry-row {
      line-height: 1.45;
    }
    .hero-status-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 0.75rem;
      margin-top: 0.75rem;
    }
    .hero-status-item {
      background-color: var(--code-bg);
      border: 1px solid var(--border-color);
      border-radius: 0.5rem;
      padding: 0.65rem 0.9rem;
    }
    .hero-details {
      margin-top: 1rem;
      padding-top: 0.75rem;
      border-top: 1px solid var(--border-color);
    }
    .hero-details summary {
      cursor: pointer;
      color: var(--text-muted);
      font-size: 0.875rem;
      font-weight: 600;
    }
    .section-note { font-size: 0.875rem; color: var(--text-muted); margin: -0.5rem 0 1rem; }
    .matrix-quadrant-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 1.5rem;
      margin-bottom: 1.5rem;
    }
    .matrix-phase-column {
      min-width: 0;
    }
    .matrix-phase-header {
      font-size: 1rem;
      font-weight: 700;
      color: var(--text-color);
      margin: 0 0 0.75rem;
      padding-bottom: 0.35rem;
      border-bottom: 2px solid var(--border-color);
    }
    .matrix-phase-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1.5rem;
    }
    .matrix-bottom-table th,
    .matrix-bottom-table td {
      padding: 0.65rem 0.75rem;
    }
    .matrix-bottom-table th:not(:last-child),
    .matrix-bottom-table td:not(:last-child) {
      white-space: nowrap;
    }
    .matrix-pr-cell {
      min-width: 170px;
    }
    .table-scroll {
      width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      margin-bottom: 1.5rem;
    }
    .table-scroll table {
      margin-bottom: 0;
    }
    @media (min-width: 1600px) {
      .container {
        max-width: 2400px;
      }
      .dashboard-hero-split {
        grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
        align-items: start;
      }
      .dashboard-hero-split .kpi-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .dashboard-split--chart-exit {
        grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
        align-items: start;
      }
      .dashboard-split--stats-context {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
        align-items: start;
      }
      .dashboard-split > section > .section-title:first-child,
      .dashboard-stack > .section-title:first-of-type {
        margin-top: 0;
      }
      .dashboard-split--stats-context .flow-container {
        padding: 1rem;
        gap: 0.5rem;
      }
      .dashboard-split--stats-context .flow-node {
        min-width: 96px;
        flex-shrink: 1;
        padding: 0.6rem 0.7rem;
      }
      .dashboard-split--stats-context .flow-arrow {
        white-space: normal;
        min-width: 0;
        font-size: 0.875rem;
      }
      .matrix-quadrant-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        align-items: start;
      }
      .matrix-quadrant-grid .matrix-phase-grid {
        grid-template-columns: minmax(0, 1fr);
      }
      .matrix-quadrant-grid .sample-table th,
      .matrix-quadrant-grid .sample-table td,
      .matrix-quadrant-grid .matrix-bottom-table th,
      .matrix-quadrant-grid .matrix-bottom-table td {
        padding: 0.6rem 0.7rem;
      }
      .matrix-pr-cell {
        min-width: 220px;
      }
      .section-note {
        max-width: 95ch;
      }
    }
    @media (max-width: 960px) {
      .matrix-phase-grid {
        grid-template-columns: 1fr;
      }
    }
    @media (max-width: 640px) {
      body {
        padding: 0.75rem;
      }
      h1 {
        font-size: 1.45rem;
      }
      .grid,
      .hero-band-summary,
      .hero-status-grid,
      .samples-summary-grid {
        grid-template-columns: 1fr;
      }
      .flow-container {
        flex-direction: column;
        align-items: stretch;
        padding: 1rem;
      }
      .flow-node {
        min-width: 0;
      }
      .flow-arrow {
        white-space: normal;
      }
    }
    .queue-dist-section { margin-bottom: 1.5rem; }
    .queue-dist-section > .section-title { margin-top: 0; }
    .queue-dist-details { padding: 0; }
    .queue-dist-summary-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem 1rem;
      padding: 1rem 1.25rem;
    }
    .queue-dist-summary-header::-webkit-details-marker { display: none; }
    .queue-dist-summary-main {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      min-width: 0;
    }
    .queue-dist-asymmetry {
      font-size: 0.875rem;
      color: var(--text-color);
      line-height: 1.5;
    }
    .queue-dist-vs {
      display: inline-block;
      margin: 0 0.35rem;
      padding: 0.05rem 0.4rem;
      border-radius: 9999px;
      background-color: var(--code-bg);
      color: var(--text-muted);
      font-size: 0.75rem;
      font-weight: 600;
    }
    .queue-dist-summary {
      font-size: 0.8125rem;
      color: var(--text-muted);
      line-height: 1.5;
      margin-bottom: 0;
    }
    .queue-dist-toggle-hint {
      flex-shrink: 0;
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--primary);
      white-space: nowrap;
    }
    .queue-dist-toggle-hint::before {
      content: "▶ ";
      display: inline-block;
    }
    .queue-dist-details[open] .queue-dist-toggle-hint::before {
      content: "▼ ";
    }
    .queue-dist-body {
      padding: 0.75rem 1.25rem 1.25rem;
      border-top: 1px solid var(--border-color);
    }
    .queue-dist-note {
      margin: 0 0 0.75rem;
    }
    .queue-dist {
      list-style: none;
      padding: 0;
      margin: 0;
      font-size: 0.8125rem;
    }
    .queue-dist-row {
      display: grid;
      grid-template-columns: 6.5em minmax(0, 1fr) 8em;
      align-items: center;
      column-gap: 0.5rem;
      min-height: 1.5rem;
    }
    .queue-dist-label,
    .queue-dist-count {
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .queue-dist-count { text-align: right; }
    .queue-dist-count small,
    .queue-dist-legend { color: var(--text-muted); }
    .queue-dist-track {
      display: flex;
      height: 0.875rem;
      min-width: 0;
    }
    .queue-dist-healthy { background-color: var(--primary); }
    .queue-dist-unhealthy { background-color: var(--text-muted); opacity: 0.5; }
    .queue-dist-key {
      display: inline-block;
      width: 0.75rem;
      height: 0.75rem;
      margin-right: 0.25rem;
    }
    .queue-dist-marker {
      grid-column: 1 / -1;
      color: var(--text-color);
      font-weight: 600;
      padding: 0.15rem 0 0.35rem;
    }
    .queue-frontier-pace {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.8rem;
      margin: 0.75rem 0;
    }
    .queue-frontier-pace caption { text-align: left; font-weight: 700; }
    .queue-frontier-pace th, .queue-frontier-pace td {
      text-align: left;
      vertical-align: top;
      border-bottom: 1px solid var(--border-color);
      padding: 0.35rem 0.25rem;
    }
    .queue-frontier-pace small { display: block; font-weight: normal; color: var(--text-muted); }
    .fold-section { margin-bottom: 1.5rem; }
    .fold-summary { cursor: pointer; }
    .fold-title { display: inline; margin: 0; }
    .fold-hint { margin-left: 0.75rem; font-size: 0.8125rem; color: var(--text-muted); }
    .fold-body { margin-top: 0.75rem; }
    .pulse-hero { margin-bottom: 1.5rem; }
    .pulse-total { margin: 0.75rem 0; }
    .speed-chart { margin: 0.75rem 0; }
    .speed-chart svg { max-width: 820px; margin: 0 auto; }
    .speed-chart-title { font-weight: 700; font-size: 0.9rem; margin-bottom: 0.4rem; }
    .speed-readout {
      list-style: none;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 0.4rem 1rem;
      margin-bottom: 0.5rem;
      font-size: 0.8125rem;
    }
    .speed-readout-item {
      display: flex;
      flex-wrap: wrap;
      gap: 0.1rem 0.75rem;
      padding-left: 0.6rem;
      border-left: 4px solid var(--speed-color);
    }
    .speed-readout-name { font-weight: 700; flex-basis: 100%; }
    .speed-chart-note { margin-top: 0.4rem; }
    .queue-dist-frontier-gap { margin-top: 0.3rem; }
    .queue-dist-frontier {
      display: block;
      grid-column: 1 / -1;
      padding: 0.2rem 0.3rem;
      border-top: 2px solid var(--primary);
      font-weight: 600;
    }
    .queue-dist-frontier--initial { border-top-style: dashed; }
    .queue-dist-row--frontier-band { background-color: var(--queue-frontier-band); }
    .queue-dist-legend { font-size: 0.75rem; text-align: right; margin-top: 0.5rem; }
    .queue-dist-card {
      padding: 0;
      overflow: hidden;
    }
    .queue-dist-row.is-lookup-match {
      background-color: var(--primary-light);
      border-radius: 0.35rem;
      padding: 0.15rem 0.35rem;
      margin: 0.1rem -0.35rem;
    }
    .queue-dist-lookup-marker {
      color: var(--primary);
    }
    .pr-lookup-bar {
      margin-bottom: 1.5rem;
      border-left: 4px solid var(--primary);
    }
    .pr-lookup-form {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }
    .pr-lookup-title {
      font-size: 0.95rem;
      font-weight: 700;
      color: var(--text-color);
    }
    .pr-lookup-controls {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
    }
    .pr-lookup-input {
      flex: 1 1 280px;
      min-width: 0;
      padding: 0.55rem 0.75rem;
      border: 1px solid var(--border-color);
      border-radius: 0.5rem;
      background-color: var(--bg-color);
      color: var(--text-color);
      font-size: 0.875rem;
    }
    .pr-lookup-input:focus {
      outline: 2px solid var(--primary);
      outline-offset: 1px;
    }
    .pr-lookup-btn {
      padding: 0.55rem 1rem;
      border-radius: 0.5rem;
      border: 1px solid var(--border-color);
      background-color: var(--card-bg);
      color: var(--text-color);
      font-size: 0.875rem;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    .pr-lookup-btn.is-primary {
      background-color: var(--primary);
      border-color: var(--primary);
      color: #ffffff;
    }
    .pr-lookup-btn:hover {
      opacity: 0.9;
    }
    .pr-lookup-feedback {
      font-size: 0.8125rem;
      color: var(--text-muted);
    }
    .pr-lookup-feedback.is-error {
      color: var(--danger);
      font-weight: 600;
    }
    .pr-lookup-panel {
      margin-top: 1rem;
      padding-top: 1rem;
      border-top: 1px solid var(--border-color);
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }
    .pr-status-banner {
      padding: 0.85rem 1rem;
      border-radius: 0.6rem;
      border: 1px solid transparent;
    }
    .pr-status-banner-title {
      font-size: 1rem;
      font-weight: 700;
      margin-bottom: 0.2rem;
    }
    .pr-status-banner-sub {
      font-size: 0.85rem;
      line-height: 1.5;
    }
    .pr-status-banner.is-healthy {
      background-color: #dcfce7;
      border-color: #86efac;
      color: #14532d;
    }
    .pr-status-banner.is-pending {
      background-color: #dbeafe;
      border-color: #93c5fd;
      color: #1e3a8a;
    }
    .pr-status-banner.is-warning {
      background-color: #fef3c7;
      border-color: #fcd34d;
      color: #78350f;
    }
    .pr-status-banner.is-merged {
      background-color: #f3e8ff;
      border-color: #d8b4fe;
      color: #581c87;
    }
    .pr-status-banner.is-closed {
      background-color: #fee2e2;
      border-color: #fca5a5;
      color: #7f1d1d;
    }
    @media (prefers-color-scheme: dark) {
      .pr-status-banner.is-healthy {
        background-color: #14532d;
        border-color: #166534;
        color: #dcfce7;
      }
      .pr-status-banner.is-pending {
        background-color: #1e3a8a;
        border-color: #1d4ed8;
        color: #dbeafe;
      }
      .pr-status-banner.is-warning {
        background-color: #78350f;
        border-color: #b45309;
        color: #fef3c7;
      }
      .pr-status-banner.is-merged {
        background-color: #581c87;
        border-color: #7e22ce;
        color: #f3e8ff;
      }
      .pr-status-banner.is-closed {
        background-color: #7f1d1d;
        border-color: #991b1b;
        color: #fee2e2;
      }
    }
    .pr-lookup-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.5rem;
      font-size: 0.95rem;
    }
    .pr-lookup-link {
      font-weight: 700;
      margin-right: 0.35rem;
    }
    .pr-lookup-reset-link {
      background: none;
      border: none;
      color: var(--text-muted);
      font-size: 0.8125rem;
      cursor: pointer;
      padding: 0.2rem 0.4rem;
    }
    .pr-lookup-reset-link:hover {
      color: var(--text-color);
      text-decoration: underline;
    }
    .pr-lookup-metrics {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 0.75rem;
    }
    .pr-lookup-metric {
      background-color: var(--bg-color);
      border: 1px solid var(--border-color);
      border-radius: 0.5rem;
      padding: 0.75rem 0.9rem;
    }
    .pr-lookup-metric-label {
      font-size: 0.75rem;
      color: var(--text-muted);
      margin-bottom: 0.25rem;
    }
    .pr-lookup-metric-value {
      font-size: 0.95rem;
    }
    .pr-lookup-labels {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
    }
    .pr-lookup-badges {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }
    .pr-meta-badge {
      display: inline-block;
      padding: 0.2rem 0.6rem;
      border-radius: 9999px;
      font-size: 0.75rem;
      font-weight: 600;
      background-color: var(--code-bg);
      color: var(--text-color);
      border: 1px solid var(--border-color);
    }
    .pr-meta-badge.is-pipeline-auto {
      border-color: #86efac;
      color: #166534;
    }
    .pr-meta-badge.is-pipeline-manual {
      border-color: #93c5fd;
      color: #1d4ed8;
    }
    .pr-meta-badge.is-pipeline-pending {
      border-color: #fcd34d;
      color: #92400e;
    }
    @media (prefers-color-scheme: dark) {
      .pr-meta-badge.is-pipeline-auto {
        border-color: #166534;
        color: #86efac;
      }
      .pr-meta-badge.is-pipeline-manual {
        border-color: #1d4ed8;
        color: #93c5fd;
      }
      .pr-meta-badge.is-pipeline-pending {
        border-color: #b45309;
        color: #fcd34d;
      }
    }
    .speed-card {
      margin-bottom: 1.5rem;
    }
    .speed-filter-row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      margin-bottom: 0.9rem;
    }
    .speed-bar-track {
      display: flex;
      width: 100%;
      height: 1.75rem;
      border-radius: 0.5rem;
      overflow: hidden;
      background-color: var(--code-bg);
      border: 1px solid var(--border-color);
      margin-bottom: 0.85rem;
    }
    .speed-bar-seg {
      display: flex;
      align-items: center;
      justify-content: center;
      color: #ffffff;
      font-size: 0.75rem;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      min-width: 0;
    }
    .speed-legend-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 0.6rem;
      margin-bottom: 0.75rem;
    }
    .speed-legend-item {
      padding: 0.55rem 0.7rem;
      border-radius: 0.45rem;
      background-color: var(--bg-color);
      border: 1px solid var(--border-color);
      min-width: 0;
    }
    .speed-legend-head {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      font-size: 0.82rem;
      margin-bottom: 0.15rem;
    }
    .speed-legend-dot {
      width: 0.65rem;
      height: 0.65rem;
      border-radius: 9999px;
      flex-shrink: 0;
    }
    .speed-legend-val {
      font-size: 1rem;
      font-weight: 700;
    }
    .speed-meta-row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }
    .pr-label-chip {
      display: inline-block;
      padding: 0.15rem 0.5rem;
      border-radius: 9999px;
      font-size: 0.72rem;
      font-weight: 600;
      background-color: var(--code-bg);
      color: var(--text-muted);
      border: 1px solid var(--border-color);
    }
    .pr-label-chip.is-required {
      background-color: #dcfce7;
      color: #15803d;
      border-color: #86efac;
    }
    .pr-label-chip.is-blocked {
      background-color: #fee2e2;
      color: #b91c1c;
      border-color: #fca5a5;
    }
    @media (prefers-color-scheme: dark) {
      .pr-label-chip.is-required {
        background-color: #14532d;
        color: #86efac;
        border-color: #166534;
      }
      .pr-label-chip.is-blocked {
        background-color: #7f1d1d;
        color: #fca5a5;
        border-color: #991b1b;
      }
    }
    @media (max-width: 640px) {
      .queue-dist-summary-header {
        flex-direction: column;
        align-items: flex-start;
        padding: 0.85rem 1rem;
      }
      .queue-dist-body {
        padding: 0.75rem 1rem 1rem;
      }
      .queue-dist-row {
        grid-template-columns: 6.25em minmax(0, 1fr) 6.5em;
        column-gap: 0.35rem;
      }
      .pr-lookup-controls {
        flex-direction: column;
        align-items: stretch;
      }
      .pr-lookup-input {
        flex: 1 1 auto;
      }
    }
    a { color: var(--primary); text-decoration: none; }
    a:hover { text-decoration: underline; }
    footer {
      margin-top: 3rem;
      padding-top: 1.5rem;
      border-top: 1px solid var(--border-color);
      text-align: center;
      font-size: 0.875rem;
      color: var(--text-muted);
    }`;

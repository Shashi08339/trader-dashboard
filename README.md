# Trader Skill — Interactive Charts & Portfolio Dashboard

A local, zero-dependency Python web dashboard for visualizing US stock market data, famous investors' SEC 13F filings, company earnings, news, and US Congress stock disclosures — with **interactive charts** and a live **`₹ INR` / `$ USD` toggle**.

> **Important:** This project is for **education, research, and visualization only** — not financial or tax advice. Paper trading is the default, and this dashboard **never places real or paper brokerage orders**.

---

## What Is This Repo?

This repo is a **visual web terminal** built on top of [`Jakeschincariol/trader-skill`](https://github.com/Jakeschincariol/trader-skill) (11 open-source Python skills that read free, public financial data from SEC EDGAR, the US House Clerk, and Yahoo Finance).

- **Backend (`dashboard/server.py`)**: Standard-library Python HTTP server (no `pip install` needed). It calls the `trader-skill` scripts locally, caches slow API responses, fetches live OHLCV price history and the live `USD/INR` exchange rate, and serves a local REST API on `http://127.0.0.1:8787`.
- **Frontend (`dashboard/index.html`, `styles.css`, `app.js`)**: Dark-mode interactive terminal powered by **Apache ECharts 5** with 6 focused tabs and instant currency switching between Indian Rupees (`₹`) and US Dollars (`$`).
- **Workspace data (`trader/`)**: Stores your local configuration, target weights, sized orders, and risk-check verdicts. Personal files (`config.json`, `orders.json`, `state/`) are automatically git-ignored.

```mermaid
flowchart LR
    SEC["SEC EDGAR\n(13F-HR, XBRL, 8-K)"] --> PY["dashboard/server.py\n(Local Python API)"]
    HOUSE["House Clerk\n(STOCK Act PTRs)"] --> PY
    YF["Yahoo Finance\n(OHLCV, Quotes, USD/INR)"] --> PY
    SKILLS["trader-skill Scripts\n(copycat, budget, risk,\nanalyst, news, pelosi)"] --> PY
    PY --> UI["Web Dashboard\n(Apache ECharts 5)\n₹ INR / $ USD Toggle"]
```

---

## Why We Created It

The original `trader-skill` tools run in the terminal/chat and output plain text and JSON files. While accurate, raw tables make it hard to:

1. **Read market charts visually** — candlesticks, moving averages (`SMA 20` / `SMA 50`), volume spikes, daily returns, and multi-stock performance comparisons.
2. **Understand portfolio allocation & risk at a glance** — seeing how a 25% per-stock cap shifts money between holdings, or how much sits in your cash buffer.
3. **Compare SEC fundamentals quickly** — spotting revenue growth, margin expansion, and EPS trends across quarters without digging through 10-Q/10-K filings.
4. **View US stocks in Indian Rupees (`₹`)** — automatically converting prices, budgets, orders, and company financials using a live `USD/INR` rate, with Indian digit grouping (`en-IN`) and Crores (`Cr` / `L Cr`).
5. **Run everything safely from one screen** — exploring ideas and testing budget/risk rules with zero risk of accidentally sending an order to a broker.

---

## How to Use It

### 1. Prerequisites

- **Python 3.8+** installed (uses standard library only — nothing to `pip install`)
- **[`trader-skill`](https://github.com/Jakeschincariol/trader-skill)** installed at:
  - `~/.gemini/config/plugins/trader-skill/skills` (default), **or**
  - any folder path passed via the `TRADER_SKILLS_DIR` environment variable

### 2. Configure Your SEC User-Agent (Required by SEC EDGAR)

SEC asks every automated tool to identify itself with a name and email.

```bash
cp trader/config.example.json trader/config.json
```

Open `trader/config.json` and replace the placeholder with your own name and email:

```json
"sec_user_agent": "Your Name you@example.com"
```

*(You can also adjust your default `budget`, `cash_buffer_pct`, `max_position_pct`, and `blocked` tickers here — or later inside the web UI.)*

### 3. Start the Dashboard

```bash
python dashboard/server.py
```

Open **`http://127.0.0.1:8787`** in your browser.

*(Optional: override the port with `TRADER_DASHBOARD_PORT=9000 python dashboard/server.py`.)*

### 4. Using Each Tab

| Tab | What You Can Do |
| :--- | :--- |
| **Overview & Allocation** | Live ticker tape (`S&P 500`, `NASDAQ`, `AAPL`, `MSFT`, `NVDA`, `GOOGL`, `AMZN`, `META`, `TSLA`, etc.) with **auto-refresh every 15s**, customizable **Live Watchlist** (`+ Add` / `× Remove`), KPI cards (Total Budget, Allocated, Cash Buffer, Left Idle, Risk Gate, 13F Filing Date), target allocation donut chart, position size vs. max cap bar chart, multi-stock normalized return comparison (`1D`–`2Y`), and proposed orders table. Click **Chart ↗** on any row to jump to its candlestick chart. |
| **Price Charts** | Click any target ticker pill or type any US ticker (e.g., `NVDA`, `MSFT`, `TSLA`, `^GSPC`). Switch timeframes (`1D` 5m intraday, `5D` 15m, `1M`, `3M`, `6M`, `1Y`, `2Y`, `5Y`) to inspect interactive candlesticks, `SMA 20`, `SMA 50`, volume bars, zoom slider, and daily return volatility. |
| **13F Copycat** | Choose any of 23 well-known institutional filers (Berkshire Hathaway, Pershing Square, Bridgewater, ARK, Duquesne, Appaloosa, etc.). Inspect their holdings treemap and quarter-over-quarter share-count changes, then click **Apply to Targets & Re-size** to copy their Top N stocks and automatically re-run sizing and risk checks. |
| **Budget & Risk** | Change your Budget, Cash Buffer %, Max Position Cap %, Min/Max Order sizes, and Blocked Tickers live. Click **Recalculate Sizing & Run Risk Check** to save `trader/config.json`, compare target vs. capped weights, and inspect every `PASS` / `BLOCK` verdict plus the exact Alpaca order JSON payload. |
| **Earnings & Margins** | Pick any ticker and number of quarters (`6`, `8`, or `12`) to pull SEC XBRL financials (`10-Q` / `10-K`) and plot Revenue & Net Income with YoY growth %, Gross/Operating/Net margins, and Diluted EPS. |
| **Congress & News** | Enter any US House member's last name (default `pelosi`) to view public Periodic Transaction Reports (with links to official House Clerk PDFs), and monitor recent headlines + SEC 8-K filings for your target tickers. |

### 5. Switching Between `₹ INR` and `$ USD`

- Use the **`₹ INR` / `$ USD`** toggle in the top bar at any time.
- Default is **`₹ INR`**, converted using the live `USDINR=X` rate shown right next to the toggle (`1 USD = ₹XX.XX`).
- Large numbers (13F totals, revenue, net income) display in **Crores (`Cr`)** and **Lakh Crores (`L Cr`)** in INR mode and **Billions (`$B`)** in USD mode.
- **Behind the scenes**, `trader/config.json`, `trader/orders.json`, and Alpaca order JSON payloads remain in **USD** (since US stocks and US brokers settle in USD). When you submit budget changes in `₹`, the dashboard automatically converts them back to USD before saving.

---

## Project Structure

```text
trader-workspace/
├── dashboard/
│   ├── server.py         # Local Python API server (calls trader-skill & Yahoo Finance)
│   ├── index.html        # 6-tab terminal layout & Apache ECharts 5 loader
│   ├── styles.css        # Dark-mode responsive financial terminal styling
│   └── app.js            # Interactive charts, INR/USD conversion, UI state
├── trader/
│   ├── config.example.json  # Safe template config (copy to config.json)
│   ├── targets.json         # Example Berkshire Hathaway top-5 target weights
│   ├── config.json          # (git-ignored) Your personal SEC email & rules
│   ├── orders.json          # (git-ignored) Generated proposed orders
│   ├── prices.json          # (git-ignored) Cached quote snapshots
│   └── state/               # (git-ignored) Risk verdicts & local logs
├── .gitignore
└── README.md
```

---

## Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `TRADER_DASHBOARD_PORT` | `8787` | Port for the local web server |
| `TRADER_SKILLS_DIR` | `~/.gemini/config/plugins/trader-skill/skills` | Path to the installed `trader-skill` skills folder |

---

## Data Caveats & Safety

- **13F filings are delayed & partial**: Institutional managers file 13F-HR reports up to 45 days after quarter end. They list long US-listed equities only (no shorts, cash, bonds, foreign stocks, or intra-quarter trades/prices).
- **Congress trades are public disclosures**: House PTRs are filed up to 45 days after a trade under the STOCK Act. They contain no inside information.
- **Unofficial market feed**: Price bars, quotes, RSS headlines, and `USDINR=X` come from Yahoo Finance's public endpoints and may be delayed or change without notice.
- **Privacy & safety by default**:
  - `trader/config.json`, `trader/state/`, `trader/orders.json`, and `trader/prices.json` are excluded by `.gitignore`.
  - No brokerage API keys are stored or required.
  - `paper: true`, `allow_options: false`, `allow_margin: false`, and `allow_short: false` stay enforced.
- **Not financial advice**: Always verify data against your broker and make your own decisions.

---

## Credits

Powered by [`Jakeschincariol/trader-skill`](https://github.com/Jakeschincariol/trader-skill) (MIT) and [Apache ECharts](https://echarts.apache.org/).

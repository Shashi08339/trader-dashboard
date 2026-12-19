# Trader Skill — Interactive Charts Dashboard

A local dark-mode web dashboard built with **standard-library Python** and **Apache ECharts 5** that wraps [`Jakeschincariol/trader-skill`](https://github.com/Jakeschincariol/trader-skill) to visualize SEC 13F filings, live/delayed market charts, budget sizing, risk verdicts, quarterly earnings, news, and Congress (House PTR) disclosures — with a live **`₹ INR` / `$ USD` toggle**.

> **Education and tooling only — not financial or tax advice.** Paper trading is enabled by default (`"paper": true`), and this dashboard never places brokerage orders.

## Features

- **Overview & Allocation**: KPI cards (Budget, Allocated, Cash Buffer, Left Idle, Risk Gate, 13F filing date), donut allocation chart, position size vs. max cap bar chart, normalized multi-ticker performance comparison (`1M`–`2Y`), and proposed orders table.
- **Price Charts**: Interactive candlestick + SMA20 + SMA50 + volume chart with zoom slider and daily return bar chart for any US ticker (`1M`–`5Y`).
- **13F Copycat**: Browse 23 well-known 13F filers (Berkshire Hathaway, Pershing Square, Bridgewater, ARK, Duquesne, Appaloosa, etc.), view holdings treemap and quarter-over-quarter share count changes, and apply any investor's Top N directly to `trader/targets.json`.
- **Budget & Risk Simulator**: Adjust budget, cash buffer, max position cap, order limits, and blocked tickers live; recalculates sizing and runs `trader-risk` (`PASS` / `BLOCK`) with Alpaca JSON previews.
- **Earnings & Margins**: Quarterly SEC EDGAR XBRL revenue, net income, YoY growth, gross/operating/net margins, and diluted EPS charts.
- **Congress & News**: House Clerk Periodic Transaction Reports (STOCK Act public disclosures) and live headlines + SEC 8-K feed.
- **INR / USD Toggle**: Defaults to Indian Rupees (`₹`) using a live `USDINR=X` rate from Yahoo Finance (`en-IN` grouping, Crores / Lakh Crores for large financials). Underlying `trader/config.json`, `trader/orders.json`, and Alpaca payloads stay in USD.

## Quick Start

1. **Prerequisites**
   - Python 3.8+ (no `pip install` needed)
   - [`trader-skill`](https://github.com/Jakeschincariol/trader-skill) installed at `~/.gemini/config/plugins/trader-skill/skills` (or set the `TRADER_SKILLS_DIR` environment variable to your copy's skills folder)

2. **Configure SEC User-Agent**
   ```bash
   cp trader/config.example.json trader/config.json
   ```
   Edit `trader/config.json` and set `"sec_user_agent": "Your Name you@example.com"` (required by SEC EDGAR).

3. **Run the dashboard**
   ```bash
   python dashboard/server.py
   ```
   Open `http://127.0.0.1:8787` in your browser.

## Environment Variables

- `TRADER_DASHBOARD_PORT` — optional port override (default `8787`)
- `TRADER_SKILLS_DIR` — path to the `trader-skill` skills directory (defaults to `~/.gemini/config/plugins/trader-skill/skills`)

## Data Sources

- **SEC EDGAR** (13F-HR filings, XBRL company facts, 8-K filings) — requires a valid `sec_user_agent`
- **House Clerk** (`disclosures-clerk.house.gov`) — public STOCK Act PTR disclosures (filed up to 45 days after the trade)
- **Yahoo Finance** (unofficial chart & RSS endpoints) — delayed price bars, quotes, headlines, and `USDINR=X` rate

## Safety

- No broker API keys are stored or used by this dashboard.
- `paper: true`, `allow_options: false`, `allow_margin: false`, and `allow_short: false` are kept enforced.
- `trader/config.json` and `trader/state/` are git-ignored so personal info and local state stay private.

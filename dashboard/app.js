/* Trader Skill Interactive Dashboard — Apache ECharts 5 (INR ₹ default + USD toggle) */
(function () {
  const PALETTE = ["#38bdf8", "#10b981", "#a78bfa", "#f59e0b", "#f472b6", "#22d3ee", "#fb923c", "#84cc16"];
  const charts = {};
  const state = {
    app: null,
    quotes: {},
    watchlist: [],
    liveEnabled: true,
    liveTimer: null,
    currency: "INR",
    fxRate: 92.31,
    fxLive: false,
    activeTab: "overview",
    activeSymbol: "AAPL",
    chartRange: "6mo",
    compareRange: "6mo",
    analystSymbol: "AAPL",
    lastChartData: null,
    lastCopycatData: null,
    lastAnalystEntry: null,
    loaded: { charts: false, copycat: false, analyst: false, signals: false },
  };

  const TITLES = {
    overview: ["Overview & Allocation", "Live target weights, budget sizing, risk checks, and cross-stock performance"],
    charts: ["Price Charts", "Interactive candlestick, SMA20, SMA50, volume, and daily return charts"],
    copycat: ["13F Copycat", "Inspect any famous investor's latest SEC 13F-HR filing & quarter-over-quarter changes"],
    budget: ["Budget & Risk", "Adjust rules live, re-size positions, and preview PASS / BLOCK risk verdicts"],
    analyst: ["Earnings & Margins", "Quarterly SEC XBRL revenue, net income, EPS, and profitability margins"],
    signals: ["Congress & News", "Public House PTR filings (STOCK Act) and news / SEC 8-K feed"],
  };

  function el(id) {
    return document.getElementById(id);
  }

  function mult() {
    return state.currency === "INR" ? state.fxRate : 1;
  }

  function ccySym() {
    return state.currency === "INR" ? "₹" : "$";
  }

  function toDisplay(usd) {
    if (usd === null || usd === undefined || Number.isNaN(Number(usd))) return null;
    return Number(usd) * mult();
  }

  function fmtMoney(usd, decimals = 0) {
    if (usd === null || usd === undefined || Number.isNaN(Number(usd))) return "—";
    const val = Number(usd) * mult();
    const locale = state.currency === "INR" ? "en-IN" : "en-US";
    return ccySym() + val.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }

  function fmtMoneyRaw(displayVal, decimals = 0) {
    if (displayVal === null || displayVal === undefined || Number.isNaN(Number(displayVal))) return "—";
    const locale = state.currency === "INR" ? "en-IN" : "en-US";
    return ccySym() + Number(displayVal).toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }

  function fmtBig(usd) {
    if (usd === null || usd === undefined || Number.isNaN(Number(usd))) return "—";
    if (state.currency === "INR") {
      const crores = (Number(usd) * state.fxRate) / 1e7; // 1 Crore = 1e7 INR
      if (Math.abs(crores) >= 100000) {
        return `₹${(crores / 100000).toFixed(2)} L Cr`;
      }
      return `₹${Math.round(crores).toLocaleString("en-IN")} Cr`;
    }
    return "$" + (Number(usd) / 1e9).toFixed(2) + "B";
  }

  function bigUnitLabel() {
    return state.currency === "INR" ? "₹ Cr" : "$B";
  }

  function toBigUnit(usd) {
    if (usd == null) return null;
    if (state.currency === "INR") return Number(((Number(usd) * state.fxRate) / 1e7).toFixed(0));
    return Number((Number(usd) / 1e9).toFixed(2));
  }

  function fmtBigAxis(v) {
    if (state.currency === "INR") {
      if (Math.abs(v) >= 100000) return `₹${(v / 100000).toFixed(1)}L Cr`;
      return `₹${Number(v).toLocaleString("en-IN")} Cr`;
    }
    return `$${v}B`;
  }

  function fmtPct(n, signed = false) {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
    const v = Number(n);
    return (signed && v > 0 ? "+" : "") + v.toFixed(2) + "%";
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let toastTimer = null;
  function toast(msg, isError = false) {
    const t = el("toast");
    t.textContent = msg;
    t.className = "toast" + (isError ? " error" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), 4200);
  }

  async function apiGet(url) {
    const res = await fetch(url, { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  async function apiPost(url, body) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function getChart(id) {
    const dom = el(id);
    if (!dom || typeof echarts === "undefined") return null;
    if (!charts[id]) {
      charts[id] = echarts.init(dom, null, { renderer: "canvas" });
    }
    return charts[id];
  }

  function resizeVisibleCharts() {
    Object.values(charts).forEach((c) => {
      try {
        c.resize();
      } catch (_) {}
    });
  }

  window.addEventListener("resize", resizeVisibleCharts);

  function baseAxis() {
    return {
      axisLine: { lineStyle: { color: "#334155" } },
      axisLabel: { color: "#94a3b8", fontSize: 11 },
      splitLine: { lineStyle: { color: "#1e293b", type: "dashed" } },
    };
  }

  function calcSMA(values, period) {
    return values.map((_, i) => {
      if (i < period - 1) return null;
      let sum = 0;
      for (let j = i - period + 1; j <= i; j++) sum += values[j];
      return Number((sum / period).toFixed(2));
    });
  }

  function updateCurrencyLabels() {
    const sym = ccySym();
    if (el("th-order-amt")) el("th-order-amt").textContent = `Order (${sym})`;
    if (el("th-13f-val")) el("th-13f-val").textContent = `Value (${bigUnitLabel()})`;
    if (el("lbl-budget")) el("lbl-budget").textContent = `Budget (${sym})`;
    if (el("lbl-max-order")) el("lbl-max-order").textContent = `Max Single Order (${sym})`;
    if (el("lbl-min-order")) el("lbl-min-order").textContent = `Min Single Order (${sym})`;
    if (el("h2-revenue")) el("h2-revenue").textContent = `Quarterly Revenue & Net Income (${bigUnitLabel()})`;
    if (el("h2-eps")) el("h2-eps").textContent = `Diluted EPS (${sym}) & Quarter Details`;
    const fxPill = el("fx-pill");
    if (fxPill) {
      fxPill.textContent = `1 USD = ₹${state.fxRate.toFixed(2)}`;
      fxPill.title = state.fxLive ? "Live USD/INR rate from Yahoo Finance (USDINR=X)" : "Fallback USD/INR rate";
    }
  }

  function rerenderAllCurrencyViews() {
    updateCurrencyLabels();
    renderOverview();
    renderTickerTape();
    renderWatchlistTable();
    renderBudgetForm();
    renderBudgetChartsAndVerdicts();
    if (state.lastChartData) renderPriceChart(state.lastChartData);
    if (state.lastCopycatData) renderCopycat(state.lastCopycatData);
    if (state.lastAnalystEntry) renderAnalyst(state.lastAnalystEntry);
  }

  const INDEX_LABELS = { "^GSPC": "S&P 500", "^IXIC": "NASDAQ", "^DJI": "DOW" };
  function displaySym(sym) {
    return INDEX_LABELS[sym] || sym;
  }

  function fmtVol(v) {
    if (!v) return "—";
    if (v >= 1e9) return (v / 1e9).toFixed(2) + "B";
    if (v >= 1e6) return (v / 1e6).toFixed(2) + "M";
    if (v >= 1e3) return (v / 1e3).toFixed(1) + "K";
    return String(v);
  }

  function fmtTimeLocal(iso) {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
    } catch (_) {
      return iso;
    }
  }

  function renderTickerTape() {
    const tape = el("live-tape");
    if (!tape) return;
    const list = state.watchlist.length ? state.watchlist : state.app?.watchlist || [];
    if (!list.length) {
      tape.innerHTML = `<span class="tape-loading">No symbols tracked yet.</span>`;
      return;
    }
    tape.innerHTML = list
      .map((sym) => {
        const q = state.quotes[sym];
        const isIdx = sym.startsWith("^");
        const priceTxt = q ? (isIdx ? Number(q.price).toLocaleString("en-US", { maximumFractionDigits: 2 }) : fmtMoney(q.price, 2)) : "—";
        const pct = q && q.prev_close ? ((q.price - q.prev_close) / q.prev_close) * 100 : null;
        const cls = pct == null ? "" : pct >= 0 ? "pos" : "neg";
        return `
        <button type="button" class="tape-item" data-chart-sym="${esc(sym)}" title="Click to open ${esc(sym)} chart">
          <span class="tape-sym">${esc(displaySym(sym))}</span>
          <span>${esc(priceTxt)}</span>
          <span class="${cls}">${pct == null ? "" : fmtPct(pct, true)}</span>
        </button>`;
      })
      .join("");
    tape.querySelectorAll("[data-chart-sym]").forEach((btn) => {
      btn.addEventListener("click", () => jumpToChart(btn.dataset.chartSym));
    });
  }

  function renderWatchlistTable() {
    const tbl = el("watchlist-table");
    if (!tbl) return;
    const tb = tbl.querySelector("tbody");
    const list = state.watchlist.length ? state.watchlist : state.app?.watchlist || [];
    const targetSet = new Set(state.app?.tickers || []);
    tb.innerHTML = list
      .map((sym) => {
        const q = state.quotes[sym];
        const isIdx = sym.startsWith("^");
        const pct = q && q.prev_close ? ((q.price - q.prev_close) / q.prev_close) * 100 : null;
        const priceTxt = q
          ? isIdx
            ? Number(q.price).toLocaleString("en-US", { maximumFractionDigits: 2 })
            : fmtMoney(q.price, 2)
          : "Loading…";
        const rangeTxt =
          q && q.low != null && q.high != null
            ? isIdx
              ? `${Number(q.low).toLocaleString("en-US", { maximumFractionDigits: 0 })} – ${Number(q.high).toLocaleString("en-US", { maximumFractionDigits: 0 })}`
              : `${fmtMoney(q.low, 0)} – ${fmtMoney(q.high, 0)}`
            : "—";
        return `
        <tr>
          <td class="mono"><strong>${esc(displaySym(sym))}</strong>${isIdx ? ' <span class="badge badge-tag">IDX</span>' : targetSet.has(sym) ? ' <span class="badge badge-pass">TARGET</span>' : ""}</td>
          <td>${esc(q?.name || sym)}</td>
          <td class="mono"><strong>${esc(priceTxt)}</strong></td>
          <td class="mono ${pct == null ? "" : pct >= 0 ? "pos" : "neg"}">${pct == null ? "—" : fmtPct(pct, true)}</td>
          <td class="mono">${esc(rangeTxt)}</td>
          <td class="mono">${fmtVol(q?.volume)}</td>
          <td class="mono" style="font-size:11.5px;color:var(--text-muted)">${fmtTimeLocal(q?.market_time)}</td>
          <td style="white-space:nowrap">
            <button class="btn btn-secondary btn-sm" data-chart-sym="${esc(sym)}">Chart ↗</button>
            ${!targetSet.has(sym) ? `<button class="btn btn-secondary btn-sm" data-rm-sym="${esc(sym)}" title="Remove from watchlist">×</button>` : ""}
          </td>
        </tr>`;
      })
      .join("");
    tb.querySelectorAll("[data-chart-sym]").forEach((btn) => {
      btn.addEventListener("click", () => jumpToChart(btn.dataset.chartSym));
    });
    tb.querySelectorAll("[data-rm-sym]").forEach((btn) => {
      btn.addEventListener("click", () => removeWatchlistSymbol(btn.dataset.rmSym));
    });
  }

  async function removeWatchlistSymbol(sym) {
    try {
      const res = await apiPost("/api/watchlist", { action: "remove", symbol: sym });
      state.watchlist = res.watchlist || [];
      renderTickerTape();
      renderWatchlistTable();
      toast(`Removed ${sym} from watchlist`);
    } catch (err) {
      toast(err.message, true);
    }
  }

  // ---- Navigation ----
  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tab}`));
    const [title, sub] = TITLES[tab] || ["Trader Skill", ""];
    el("page-title").textContent = title;
    el("page-subtitle").textContent = sub;
    setTimeout(resizeVisibleCharts, 40);

    if (tab === "charts" && !state.loaded.charts) {
      state.loaded.charts = true;
      loadPriceChart(state.activeSymbol, state.chartRange);
    }
    if (tab === "copycat" && !state.loaded.copycat) {
      state.loaded.copycat = true;
      loadCopycat();
    }
    if (tab === "budget") {
      renderBudgetForm();
      renderBudgetChartsAndVerdicts();
    }
    if (tab === "analyst" && !state.loaded.analyst) {
      state.loaded.analyst = true;
      loadAnalyst(state.analystSymbol);
    }
    if (tab === "signals" && !state.loaded.signals) {
      state.loaded.signals = true;
      loadPelosi("pelosi");
      loadNews();
    }
  }

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  function jumpToChart(sym) {
    state.activeSymbol = sym;
    state.loaded.charts = true;
    renderTickerPills();
    switchTab("charts");
    loadPriceChart(sym, state.chartRange);
  }

  function renderTickerPills() {
    const tickers = state.app?.tickers?.length ? state.app.tickers : ["AAPL", "AXP", "GOOGL", "KO", "BAC"];
    const chartStrip = el("chart-ticker-pills");
    chartStrip.innerHTML = tickers
      .map(
        (t) =>
          `<button type="button" class="ticker-pill ${t === state.activeSymbol ? "active" : ""}" data-sym="${esc(t)}">${esc(t)}</button>`
      )
      .join("");
    chartStrip.querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => {
        state.activeSymbol = b.dataset.sym;
        renderTickerPills();
        loadPriceChart(state.activeSymbol, state.chartRange);
      });
    });

    const analystStrip = el("analyst-ticker-pills");
    analystStrip.innerHTML = tickers
      .map(
        (t) =>
          `<button type="button" class="ticker-pill ${t === state.analystSymbol ? "active" : ""}" data-sym="${esc(t)}">${esc(t)}</button>`
      )
      .join("");
    analystStrip.querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => {
        state.analystSymbol = b.dataset.sym;
        renderTickerPills();
        loadAnalyst(state.analystSymbol);
      });
    });
  }

  // ---- State & Overview ----
  async function loadState() {
    const data = await apiGet("/api/state");
    state.app = data;
    state.watchlist = data.watchlist || [];
    if (data.fx?.rate) {
      state.fxRate = Number(data.fx.rate);
      state.fxLive = Boolean(data.fx.live);
    }
    const tickers = data.tickers || [];
    if (tickers.length && !tickers.includes(state.activeSymbol)) state.activeSymbol = tickers[0];
    if (tickers.length && !tickers.includes(state.analystSymbol)) state.analystSymbol = tickers[0];

    const [title, sub] = TITLES[state.activeTab] || TITLES.overview;
    el("page-title").textContent = title;
    el("page-subtitle").textContent = sub;

    const clock = data.clock || {};
    const cp = el("clock-pill");
    cp.textContent = clock.open ? "● NYSE OPEN" : "NYSE CLOSED";
    cp.className = "pill " + (clock.open ? "pill-ok" : "pill-muted");
    cp.title = clock.summary || "";

    const t = data.targets || {};
    el("source-pill").textContent = t.as_of ? `13F as of ${t.as_of}` : "No targets";
    el("source-pill").title = t.filed ? `${t.source || ""} (filed ${t.filed})` : "";

    updateCurrencyLabels();
    renderTickerPills();
    renderOverview();
    renderBudgetForm();
    renderBudgetChartsAndVerdicts();
  }

  function renderOverview() {
    const data = state.app;
    if (!data) return;
    const cfg = data.config || {};
    const sr = data.sizing?.result || data.sizing || {};
    const risk = data.risk || {};
    const targets = data.targets || {};
    const weights = targets.weights || [];
    const results = risk.results || [];
    const passed = results.filter((r) => r.verdict === "PASS").length;
    const blocked = results.filter((r) => r.verdict === "BLOCK").length;

    const ordersArr = (data.orders?.orders || data.orders || []).slice();
    const budget = Number(sr.budget ?? cfg.budget ?? 0);
    const invested = Number(
      sr.invested ?? ordersArr.reduce((acc, o) => acc + Number(o.notional || 0), 0)
    );
    const cashBuf = Number(sr.cash_buffer ?? (budget * (cfg.cash_buffer_pct || 0)) / 100);
    const idle = Number(sr.idle ?? sr.left_idle ?? 0);

    el("overview-kpis").innerHTML = [
      ["Total Budget", fmtMoney(budget), `${cfg.paper === false ? "LIVE" : "Paper"} account`],
      ["Allocated", fmtMoney(invested), `${weights.length} positions`],
      ["Cash Buffer", fmtMoney(cashBuf), `${cfg.cash_buffer_pct ?? 0}% rule`],
      ["Left Idle", fmtMoney(idle), idle > 0 ? "Unallocated" : "Fully utilized"],
      [
        "Risk Gate",
        `${passed} PASS / ${blocked} BLOCK`,
        blocked > 0 ? "Review blocked orders" : "All proposals within limits",
        blocked > 0 ? "neg" : "pos",
      ],
      ["13F Filing Date", targets.filed || "—", targets.as_of ? `Holdings as of ${targets.as_of}` : "Quarterly lag ≤ 45d"],
    ]
      .map(
        ([label, val, sub, cls]) => `
        <div class="kpi-card">
          <div class="kpi-label">${esc(label)}</div>
          <div class="kpi-value ${cls || ""}">${esc(val)}</div>
          <div class="kpi-sub">${esc(sub)}</div>
        </div>`
      )
      .join("");

    // Allocation Donut
    const donutData = [];
    ordersArr.forEach((r) => {
      const amt = Number(r.notional ?? 0);
      if (amt > 0) donutData.push({ name: r.symbol, value: Math.round(toDisplay(amt)) });
    });
    if (cashBuf > 0) donutData.push({ name: "CASH", value: Math.round(toDisplay(cashBuf)) });

    const donut = getChart("chart-allocation-donut");
    if (donut) {
      donut.setOption({
        color: [...PALETTE, "#475569"],
        tooltip: {
          trigger: "item",
          backgroundColor: "#0f172a",
          borderColor: "#334155",
          textStyle: { color: "#e5e7eb" },
          formatter: (p) => `<b>${p.name}</b><br/>${fmtMoneyRaw(p.value)} (${p.percent}%)`,
        },
        legend: { bottom: 0, textStyle: { color: "#94a3b8", fontSize: 12 } },
        series: [
          {
            type: "pie",
            radius: ["52%", "76%"],
            center: ["50%", "44%"],
            avoidLabelOverlap: true,
            itemStyle: { borderRadius: 6, borderColor: "#111827", borderWidth: 2 },
            label: { color: "#e5e7eb", fontSize: 12, formatter: "{b}\n{d}%" },
            data: donutData,
          },
        ],
      });
    }

    // Allocation Bar vs Cap
    const capUsd = (budget * Number(cfg.max_position_pct ?? 25)) / 100;
    const capDisp = Math.round(toDisplay(capUsd));
    const barLabels = ordersArr.map((r) => r.symbol);
    const barVals = ordersArr.map((r) => Math.round(toDisplay(Number(r.notional ?? 0))));
    const bar = getChart("chart-allocation-bar");
    if (bar) {
      bar.setOption({
        grid: { left: 78, right: 24, top: 28, bottom: 32 },
        tooltip: {
          trigger: "axis",
          backgroundColor: "#0f172a",
          borderColor: "#334155",
          textStyle: { color: "#e5e7eb" },
          valueFormatter: (v) => fmtMoneyRaw(v),
        },
        xAxis: { type: "category", data: barLabels, ...baseAxis() },
        yAxis: {
          type: "value",
          ...baseAxis(),
          axisLabel: { color: "#94a3b8", formatter: (v) => fmtMoneyRaw(v) },
        },
        series: [
          {
            name: `Proposed Buy (${ccySym()})`,
            type: "bar",
            data: barVals.map((v, i) => ({
              value: v,
              itemStyle: { color: v >= capDisp - 1 ? "#f59e0b" : PALETTE[i % PALETTE.length], borderRadius: [6, 6, 0, 0] },
            })),
            barMaxWidth: 48,
            markLine: {
              symbol: "none",
              lineStyle: { color: "#ef4444", type: "dashed", width: 1.5 },
              label: { color: "#fca5a5", formatter: `Cap ${fmtMoneyRaw(capDisp)}` },
              data: [{ yAxis: capDisp }],
            },
          },
        ],
      });
    }

    // Overview Orders Table
    const tbody = el("overview-orders-table").querySelector("tbody");
    const wMap = Object.fromEntries(weights.map((w) => [w.ticker, w]));
    tbody.innerHTML = ordersArr
      .map((o, idx) => {
        const sym = o.symbol;
        const w = wMap[sym] || {};
        const verdict = results[idx]?.verdict || "—";
        const q = state.quotes[sym];
        const dayPct = q && q.prev_close ? ((q.price - q.prev_close) / q.prev_close) * 100 : null;
        return `
        <tr>
          <td class="mono">${idx + 1}</td>
          <td class="mono"><strong>${esc(sym)}</strong></td>
          <td>${esc(w.name || sym)}</td>
          <td class="mono">${esc((o.side || "buy").toUpperCase())}</td>
          <td class="mono">${w.weight !== undefined ? fmtPct(w.weight) : "—"}</td>
          <td class="mono">${fmtMoney(o.notional ?? 0)}</td>
          <td class="mono">${q ? fmtMoney(q.price, 2) : "—"}</td>
          <td class="mono ${dayPct === null ? "" : dayPct >= 0 ? "pos" : "neg"}">${dayPct === null ? "—" : fmtPct(dayPct, true)}</td>
          <td><span class="badge ${verdict === "PASS" ? "badge-pass" : "badge-block"}">${esc(verdict)}</span></td>
          <td><button class="btn btn-secondary btn-sm" data-chart-sym="${esc(sym)}">Chart ↗</button></td>
        </tr>`;
      })
      .join("");
    tbody.querySelectorAll("[data-chart-sym]").forEach((btn) => {
      btn.addEventListener("click", () => jumpToChart(btn.dataset.chartSym));
    });
  }

  async function loadQuotes(fresh = false) {
    const syms = state.watchlist.length ? state.watchlist : state.app?.tickers || [];
    if (!syms.length) return;
    try {
      const url = `/api/quotes?symbols=${encodeURIComponent(syms.join(","))}${fresh ? "&fresh=1" : ""}`;
      const [qData, fxData] = await Promise.all([
        apiGet(url),
        fresh ? apiGet("/api/fx?fresh=1").catch(() => null) : Promise.resolve(null),
      ]);
      state.quotes = { ...state.quotes, ...(qData.quotes || {}) };
      if (fxData?.rate) {
        state.fxRate = Number(fxData.rate);
        state.fxLive = Boolean(fxData.live);
        updateCurrencyLabels();
      }
      renderTickerTape();
      renderWatchlistTable();
      renderOverview();
      const nowTxt = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      if (el("live-updated")) el("live-updated").textContent = `Last updated: ${nowTxt} IST`;
      const isOpen = Boolean(state.app?.clock?.open);
      if (el("live-note")) {
        el("live-note").textContent = isOpen
          ? "NYSE open · Yahoo Finance live feed (auto-refreshing every 15s)"
          : "NYSE closed · Showing latest closing print (auto-checks every 15s; live ticks resume at next open)";
      }
    } catch (_) {}
  }

  function startLivePolling() {
    if (state.liveTimer) clearInterval(state.liveTimer);
    state.liveTimer = setInterval(() => {
      if (!state.liveEnabled || document.hidden) return;
      loadQuotes(true);
      if (state.activeTab === "charts" && (state.chartRange === "1d" || state.chartRange === "5d")) {
        loadPriceChart(state.activeSymbol, state.chartRange, true);
      }
    }, 15000);
  }

  async function loadCompare(rangeKey) {
    const syms = state.app?.tickers || ["AAPL", "AXP", "GOOGL", "KO", "BAC"];
    try {
      const data = await apiGet(`/api/compare?symbols=${encodeURIComponent(syms.join(","))}&range=${rangeKey}`);
      const c = getChart("chart-compare");
      if (!c) return;
      const dates = data.series[0]?.points?.map((p) => p.date) || [];
      c.setOption(
        {
          color: PALETTE,
          grid: { left: 54, right: 24, top: 36, bottom: 32 },
          tooltip: {
            trigger: "axis",
            backgroundColor: "#0f172a",
            borderColor: "#334155",
            textStyle: { color: "#e5e7eb" },
            valueFormatter: (v) => (v !== undefined ? `${v > 0 ? "+" : ""}${Number(v).toFixed(2)}%` : "—"),
          },
          legend: { top: 0, textStyle: { color: "#cbd5e1", fontSize: 12 } },
          xAxis: { type: "category", data: dates, boundaryGap: false, ...baseAxis() },
          yAxis: {
            type: "value",
            ...baseAxis(),
            axisLabel: { color: "#94a3b8", formatter: (v) => `${v > 0 ? "+" : ""}${v}%` },
          },
          series: data.series.map((s) => ({
            name: `${s.symbol} (${fmtPct(s.pctChange, true)})`,
            type: "line",
            smooth: true,
            showSymbol: false,
            lineStyle: { width: 2 },
            data: s.points.map((p) => p.pct),
          })),
        },
        true
      );
    } catch (err) {
      toast(`Compare chart error: ${err.message}`, true);
    }
  }

  // ---- Candlestick Price Chart ----
  async function loadPriceChart(symbol, rangeKey, fresh = false) {
    if (!fresh) el("price-chart-title").textContent = `Loading ${symbol} (${rangeKey.toUpperCase()})…`;
    try {
      const data = await apiGet(`/api/chart?symbol=${encodeURIComponent(symbol)}&range=${rangeKey}${fresh ? "&fresh=1" : ""}`);
      state.lastChartData = data;
      renderPriceChart(data);
    } catch (err) {
      el("price-chart-title").textContent = `Could not load ${symbol}`;
      toast(err.message, true);
    }
  }

  function renderPriceChart(data) {
    const candles = data.candles || [];
    if (!candles.length) return;
    const m = mult();
    const dates = candles.map((c) => c.date);
    const ohlc = candles.map((c) => [
      Number((c.open * m).toFixed(2)),
      Number((c.close * m).toFixed(2)),
      Number((c.low * m).toFixed(2)),
      Number((c.high * m).toFixed(2)),
    ]);
    const closes = candles.map((c) => Number((c.close * m).toFixed(2)));
    const vols = candles.map((c) => ({
      value: c.volume,
      itemStyle: { color: c.close >= c.open ? "rgba(16,185,129,0.55)" : "rgba(239,68,68,0.55)" },
    }));
    const sma20 = calcSMA(closes, 20);
    const sma50 = calcSMA(closes, 50);

    const last = candles[candles.length - 1];
    const first = candles[0];
    const prev = data.previousClose || first.close;
    const periodPct = ((last.close - first.close) / first.close) * 100;
    const curPrice = data.regularMarketPrice ?? last.close;
    const rangeKey = data.range || state.chartRange;

    el("price-chart-title").textContent = `${data.symbol} — ${data.name} (${state.currency})`;
    el("price-chart-subtitle").textContent =
      state.currency === "INR"
        ? `${data.exchange} · ${rangeKey.toUpperCase()} (${data.interval} bars) · Converted at 1 USD = ₹${state.fxRate.toFixed(2)}`
        : `${data.exchange} · ${rangeKey.toUpperCase()} (${data.interval} bars) · Delayed Yahoo Finance USD data`;

    el("quote-kpis").innerHTML = [
      ["Last Price", fmtMoney(curPrice, 2), state.currency === "INR" ? `$${Number(curPrice).toFixed(2)} USD` : "USD"],
      [`${rangeKey.toUpperCase()} Change`, fmtPct(periodPct, true), `From ${fmtMoney(first.close, 2)}`, periodPct >= 0 ? "pos" : "neg"],
      ["Day Range", `${fmtMoney(data.regularMarketDayLow ?? last.low, 0)} – ${fmtMoney(data.regularMarketDayHigh ?? last.high, 0)}`, "Low – High"],
      ["52W High", fmtMoney(data.fiftyTwoWeekHigh, 2), "Trailing year"],
      ["52W Low", fmtMoney(data.fiftyTwoWeekLow, 2), "Trailing year"],
      ["Prev Close", fmtMoney(prev, 2), "Reference"],
    ]
      .map(
        ([label, val, sub, cls]) => `
        <div class="kpi-card">
          <div class="kpi-label">${esc(label)}</div>
          <div class="kpi-value ${cls || ""}" style="font-size:17px">${esc(val)}</div>
          <div class="kpi-sub">${esc(sub)}</div>
        </div>`
      )
      .join("");

    const cc = getChart("chart-candlestick");
    if (cc) {
      cc.setOption(
        {
          tooltip: {
            trigger: "axis",
            axisPointer: { type: "cross" },
            backgroundColor: "#0f172a",
            borderColor: "#334155",
            textStyle: { color: "#e5e7eb" },
          },
          legend: { top: 0, textStyle: { color: "#cbd5e1" } },
          axisPointer: { link: [{ xAxisIndex: "all" }] },
          grid: [
            { left: 82, right: 20, top: 36, height: "58%" },
            { left: 82, right: 20, top: "74%", height: "16%" },
          ],
          xAxis: [
            { type: "category", data: dates, boundaryGap: true, ...baseAxis(), axisLabel: { show: false } },
            { type: "category", gridIndex: 1, data: dates, boundaryGap: true, ...baseAxis() },
          ],
          yAxis: [
            {
              scale: true,
              ...baseAxis(),
              axisLabel: { color: "#94a3b8", formatter: (v) => fmtMoneyRaw(v, 0) },
            },
            {
              scale: true,
              gridIndex: 1,
              splitNumber: 2,
              ...baseAxis(),
              axisLabel: { color: "#64748b", formatter: (v) => (v / 1e6).toFixed(0) + "M" },
            },
          ],
          dataZoom: [
            { type: "inside", xAxisIndex: [0, 1], start: 0, end: 100 },
            { type: "slider", xAxisIndex: [0, 1], bottom: 0, height: 18, borderColor: "#1e293b", textStyle: { color: "#94a3b8" } },
          ],
          series: [
            {
              name: data.symbol,
              type: "candlestick",
              data: ohlc,
              itemStyle: {
                color: "#10b981",
                color0: "#ef4444",
                borderColor: "#10b981",
                borderColor0: "#ef4444",
              },
            },
            { name: "SMA 20", type: "line", data: sma20, smooth: true, showSymbol: false, lineStyle: { width: 1.5, color: "#38bdf8" } },
            { name: "SMA 50", type: "line", data: sma50, smooth: true, showSymbol: false, lineStyle: { width: 1.5, color: "#f59e0b" } },
            { name: "Volume", type: "bar", xAxisIndex: 1, yAxisIndex: 1, data: vols },
          ],
        },
        true
      );
    }

    const retDates = [];
    const retVals = [];
    for (let i = 1; i < candles.length; i++) {
      const pct = ((candles[i].close - candles[i - 1].close) / candles[i - 1].close) * 100;
      retDates.push(candles[i].date);
      retVals.push({
        value: Number(pct.toFixed(2)),
        itemStyle: { color: pct >= 0 ? "#10b981" : "#ef4444" },
      });
    }
    const rc = getChart("chart-returns");
    if (rc) {
      rc.setOption(
        {
          grid: { left: 50, right: 20, top: 18, bottom: 28 },
          tooltip: {
            trigger: "axis",
            backgroundColor: "#0f172a",
            borderColor: "#334155",
            textStyle: { color: "#e5e7eb" },
            valueFormatter: (v) => fmtPct(v, true),
          },
          xAxis: { type: "category", data: retDates, ...baseAxis() },
          yAxis: { type: "value", ...baseAxis(), axisLabel: { color: "#94a3b8", formatter: (v) => v + "%" } },
          series: [{ name: "Return %", type: "bar", data: retVals }],
        },
        true
      );
    }
  }

  // ---- 13F Copycat ----
  async function loadFilers() {
    try {
      const data = await apiGet("/api/filers");
      const sel = el("copycat-filer-select");
      sel.innerHTML = (data.filers || [])
        .map((f) => `<option value="${esc(f.cik)}">${esc(f.name)} — ${esc(f.person)}</option>`)
        .join("");
    } catch (err) {
      toast(`Filers error: ${err.message}`, true);
    }
  }

  async function loadCopycat() {
    const cik = el("copycat-filer-select").value || "0001067983";
    const top = el("copycat-top-show").value || 15;
    el("copycat-meta-banner").textContent = "Fetching SEC EDGAR 13F-HR filing…";
    try {
      const data = await apiGet(`/api/copycat?cik=${encodeURIComponent(cik)}&top=${encodeURIComponent(top)}`);
      state.lastCopycatData = data;
      renderCopycat(data);
    } catch (err) {
      el("copycat-meta-banner").textContent = `Error: ${err.message}`;
      toast(err.message, true);
    }
  }

  function renderCopycat(data) {
    const h = data.holdings || {};
    const meta = h.meta || {};
    const positions = h.positions || [];
    el("copycat-meta-banner").innerHTML = `
      <strong>${esc(meta.filer || "—")}</strong> · 13F-HR for quarter ending <strong>${esc(meta.period || "—")}</strong>,
      filed <strong>${esc(meta.filed || "—")}</strong> (accession <span class="mono">${esc(meta.accession || "—")}</span>).
      <em>Quarterly lag up to 45 days; long US-listed equities only.</em>
    `;
    el("copycat-total-tag").textContent = `Total: ${fmtBig(h.total)}`;

    const tm = getChart("chart-13f-treemap");
    if (tm) {
      tm.setOption(
        {
          color: PALETTE,
          tooltip: {
            backgroundColor: "#0f172a",
            borderColor: "#334155",
            textStyle: { color: "#e5e7eb" },
            formatter: (p) => `<b>${p.name}</b><br/>${p.data.issuer}<br/>${fmtBig(p.data.usd)} (${p.value}%)`,
          },
          series: [
            {
              type: "treemap",
              roam: false,
              breadcrumb: { show: false },
              label: { show: true, formatter: "{b}\n{c}%", fontSize: 12, fontWeight: "bold" },
              itemStyle: { borderColor: "#0b0f17", borderWidth: 2, gapWidth: 2 },
              data: positions.map((p) => ({
                name: p.ticker || p.issuer.slice(0, 6),
                value: p.pct_of_13f,
                usd: p.value,
                issuer: p.issuer,
              })),
            },
          ],
        },
        true
      );
    }

    // Diff Diverging Bar — reads edgar13f.py diff --json { changes: [...] }
    const diff = data.diff || {};
    const rawChanges = diff.changes || [];
    const merged = rawChanges
      .filter((x) => x.status === "ADDED" || x.status === "TRIMMED" || x.status === "SOLD")
      .map((x) => ({
        name: x.ticker || x.issuer?.slice(0, 6),
        status: x.status,
        val: x.status === "SOLD" ? -100 : Number(x.change_pct),
      }))
      .filter((x) => Number.isFinite(x.val))
      .sort((a, b) => a.val - b.val);

    const dc = getChart("chart-13f-diff");
    if (dc) {
      if (!merged.length) {
        dc.clear();
        dc.setOption({
          title: { text: "No share-count changes vs prior quarter", left: "center", top: "center", textStyle: { color: "#64748b", fontSize: 13 } },
        });
      } else {
        dc.setOption(
          {
            grid: { left: 68, right: 32, top: 20, bottom: 28 },
            tooltip: {
              trigger: "axis",
              backgroundColor: "#0f172a",
              borderColor: "#334155",
              textStyle: { color: "#e5e7eb" },
              valueFormatter: (v) => fmtPct(v, true),
            },
            xAxis: { type: "value", ...baseAxis(), axisLabel: { color: "#94a3b8", formatter: (v) => `${v}%` } },
            yAxis: { type: "category", data: merged.map((m) => m.name), ...baseAxis() },
            series: [
              {
                name: "Share Count Change %",
                type: "bar",
                data: merged.map((m) => ({
                  value: Number(m.val.toFixed(1)),
                  itemStyle: { color: m.val >= 0 ? "#10b981" : "#ef4444", borderRadius: 4 },
                })),
              },
            ],
          },
          true
        );
      }
    }

    const tb = el("copycat-table").querySelector("tbody");
    tb.innerHTML = positions
      .map(
        (p, i) => `
        <tr>
          <td class="mono">${i + 1}</td>
          <td class="mono"><strong>${esc((p.tickers || [p.ticker]).join("+"))}</strong></td>
          <td>${esc(p.issuer)}</td>
          <td class="mono">${Number(p.shares || 0).toLocaleString("en-US")}</td>
          <td class="mono">${fmtBig(p.value)}</td>
          <td class="mono">${fmtPct(p.pct_of_13f)}</td>
          <td><button class="btn btn-secondary btn-sm" data-chart-sym="${esc(p.ticker || "")}">Chart ↗</button></td>
        </tr>`
      )
      .join("");
    tb.querySelectorAll("[data-chart-sym]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.chartSym) jumpToChart(btn.dataset.chartSym);
      });
    });
  }

  async function applyCopycat() {
    const cik = el("copycat-filer-select").value || "0001067983";
    const top = Number(el("copycat-top-copy").value || 5);
    const btn = el("btn-copycat-apply");
    btn.disabled = true;
    btn.textContent = "Applying…";
    try {
      const res = await apiPost("/api/copycat/apply", { cik, top });
      state.app = res.state;
      renderTickerPills();
      renderOverview();
      renderBudgetForm();
      renderBudgetChartsAndVerdicts();
      loadQuotes();
      loadCompare(state.compareRange);
      toast(`Updated targets (top ${top}) & re-ran sizing + risk check!`);
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = "Apply to Targets & Re-size";
    }
  }

  // ---- Budget & Risk ----
  function renderBudgetForm() {
    const cfg = state.app?.config || {};
    const form = el("budget-form");
    if (!form) return;
    const m = mult();
    form.budget.value = Math.round((cfg.budget ?? 5000) * m);
    form.cash_buffer_pct.value = cfg.cash_buffer_pct ?? 10;
    form.max_position_pct.value = cfg.max_position_pct ?? 25;
    form.max_order_usd.value = Math.round((cfg.max_order_usd ?? 2000) * m);
    form.min_order_usd.value = Math.round((cfg.min_order_usd ?? 5) * m);
    form.max_orders_per_day.value = cfg.max_orders_per_day ?? 10;
    form.blocked.value = (cfg.blocked || []).join(", ");
    form.fractional.checked = cfg.fractional !== false;
  }

  function renderBudgetChartsAndVerdicts() {
    const data = state.app;
    if (!data) return;
    const cfg = data.config || {};
    const budget = Number(cfg.budget || 1);
    const weights = data.targets?.weights || [];
    const orders = data.orders?.orders || data.orders || [];
    const risk = data.risk || {};
    const results = risk.results || [];

    const labels = weights.map((w) => w.ticker);
    const targetPct = weights.map((w) => Number(w.weight));
    const orderMap = Object.fromEntries(orders.map((o) => [o.symbol, Number(o.notional || 0)]));
    const actualPct = labels.map((t) => Number(((orderMap[t] || 0) / budget) * 100).toFixed(2));

    const bc = getChart("chart-budget-compare");
    if (bc) {
      bc.setOption(
        {
          grid: { left: 50, right: 20, top: 38, bottom: 32 },
          tooltip: {
            trigger: "axis",
            backgroundColor: "#0f172a",
            borderColor: "#334155",
            textStyle: { color: "#e5e7eb" },
            valueFormatter: (v) => `${v}%`,
          },
          legend: { top: 0, textStyle: { color: "#cbd5e1" } },
          xAxis: { type: "category", data: labels, ...baseAxis() },
          yAxis: { type: "value", ...baseAxis(), axisLabel: { color: "#94a3b8", formatter: (v) => v + "%" } },
          series: [
            { name: "13F Target % (stock sleeve)", type: "bar", data: targetPct, itemStyle: { color: "#38bdf8", borderRadius: [5, 5, 0, 0] } },
            {
              name: "Sized % of Total Budget",
              type: "bar",
              data: actualPct,
              itemStyle: { color: "#10b981", borderRadius: [5, 5, 0, 0] },
              markLine: {
                symbol: "none",
                lineStyle: { color: "#ef4444", type: "dashed" },
                label: { color: "#fca5a5", formatter: `Max ${cfg.max_position_pct}%` },
                data: [{ yAxis: Number(cfg.max_position_pct || 25) }],
              },
            },
          ],
        },
        true
      );
    }

    const passed = results.filter((r) => r.verdict === "PASS").length;
    const blocked = results.filter((r) => r.verdict === "BLOCK").length;
    el("risk-summary-tag").textContent = `${passed} passed · ${blocked} blocked`;
    el("risk-verdicts-list").innerHTML = orders
      .map((o, i) => {
        const v = results[i] || { verdict: "—", reasons: [] };
        const isPass = v.verdict === "PASS";
        return `
        <div class="verdict-card ${isPass ? "pass" : "block"}">
          <div class="verdict-head">
            <strong class="mono">#${i + 1} ${esc((o.side || "buy").toUpperCase())} ${esc(o.symbol)} ${fmtMoney(o.notional)}</strong>
            <span class="badge ${isPass ? "badge-pass" : "badge-block"}">${esc(v.verdict)}</span>
          </div>
          ${state.currency === "INR" ? `<div class="kpi-sub" style="margin-bottom:6px">Alpaca payload (USD): $${Number(o.notional || 0).toLocaleString("en-US")}</div>` : ""}
          ${v.reasons?.length ? `<ul class="verdict-reasons">${v.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : ""}
          <pre class="json-box">${esc(JSON.stringify(o, null, 2))}</pre>
        </div>`;
      })
      .join("");
  }

  // ---- Analyst / Earnings ----
  async function loadAnalyst(symbol) {
    const quarters = el("analyst-quarters").value || 8;
    el("analyst-meta-banner").textContent = `Loading SEC XBRL financials for ${symbol}…`;
    try {
      const entry = await apiGet(`/api/analyst?symbol=${encodeURIComponent(symbol)}&quarters=${encodeURIComponent(quarters)}`);
      state.lastAnalystEntry = entry;
      renderAnalyst(entry);
    } catch (err) {
      el("analyst-meta-banner").textContent = `Error: ${err.message}`;
      toast(err.message, true);
    }
  }

  function renderAnalyst(entry) {
    const r = entry.result || {};
    const rows = (r.rows || []).slice().reverse();
    el("analyst-meta-banner").innerHTML = `<strong>${esc(r.entity || entry.ticker)}</strong> (CIK <span class="mono">${esc(r.cik || "—")}</span>) — ${rows.length} reported quarters from SEC 10-Q / 10-K filings${state.currency === "INR" ? ` · displayed in INR at 1 USD = ₹${state.fxRate.toFixed(2)}` : ""}.`;

    const labels = rows.map((x) => x.fiscal || x.end);
    const revVals = rows.map((x) => toBigUnit(x.revenue));
    const niVals = rows.map((x) => toBigUnit(x.net_income));
    const revYoY = rows.map((x) => (x.revenue_yoy != null ? x.revenue_yoy : null));

    const revChart = getChart("chart-revenue");
    if (revChart) {
      revChart.setOption(
        {
          grid: { left: 76, right: 50, top: 38, bottom: 32 },
          tooltip: { trigger: "axis", backgroundColor: "#0f172a", borderColor: "#334155", textStyle: { color: "#e5e7eb" } },
          legend: { top: 0, textStyle: { color: "#cbd5e1" } },
          xAxis: { type: "category", data: labels, ...baseAxis() },
          yAxis: [
            { type: "value", ...baseAxis(), axisLabel: { color: "#94a3b8", formatter: (v) => fmtBigAxis(v) } },
            { type: "value", ...baseAxis(), splitLine: { show: false }, axisLabel: { color: "#f59e0b", formatter: (v) => `${v}%` } },
          ],
          series: [
            { name: `Revenue (${bigUnitLabel()})`, type: "bar", data: revVals, itemStyle: { color: "#38bdf8", borderRadius: [5, 5, 0, 0] } },
            { name: `Net Income (${bigUnitLabel()})`, type: "bar", data: niVals, itemStyle: { color: "#10b981", borderRadius: [5, 5, 0, 0] } },
            { name: "Rev YoY %", type: "line", yAxisIndex: 1, smooth: true, data: revYoY, lineStyle: { color: "#f59e0b", width: 2 }, itemStyle: { color: "#f59e0b" } },
          ],
        },
        true
      );
    }

    const marginChart = getChart("chart-margins");
    if (marginChart) {
      marginChart.setOption(
        {
          grid: { left: 50, right: 20, top: 38, bottom: 32 },
          tooltip: {
            trigger: "axis",
            backgroundColor: "#0f172a",
            borderColor: "#334155",
            textStyle: { color: "#e5e7eb" },
            valueFormatter: (v) => (v != null ? v + "%" : "—"),
          },
          legend: { top: 0, textStyle: { color: "#cbd5e1" } },
          xAxis: { type: "category", data: labels, ...baseAxis() },
          yAxis: { type: "value", ...baseAxis(), axisLabel: { color: "#94a3b8", formatter: (v) => v + "%" } },
          series: [
            { name: "Gross %", type: "line", smooth: true, data: rows.map((x) => x.gross_margin), lineStyle: { width: 2.2, color: "#38bdf8" }, itemStyle: { color: "#38bdf8" } },
            { name: "Operating %", type: "line", smooth: true, data: rows.map((x) => x.operating_margin), lineStyle: { width: 2.2, color: "#a78bfa" }, itemStyle: { color: "#a78bfa" } },
            { name: "Net %", type: "line", smooth: true, data: rows.map((x) => x.net_margin), lineStyle: { width: 2.2, color: "#10b981" }, itemStyle: { color: "#10b981" } },
          ],
        },
        true
      );
    }

    const epsChart = getChart("chart-eps");
    if (epsChart) {
      epsChart.setOption(
        {
          grid: { left: 66, right: 20, top: 24, bottom: 28 },
          tooltip: {
            trigger: "axis",
            backgroundColor: "#0f172a",
            borderColor: "#334155",
            textStyle: { color: "#e5e7eb" },
            valueFormatter: (v) => fmtMoneyRaw(v, 2),
          },
          xAxis: { type: "category", data: labels, ...baseAxis() },
          yAxis: { type: "value", ...baseAxis(), axisLabel: { color: "#94a3b8", formatter: (v) => fmtMoneyRaw(v, 0) } },
          series: [
            {
              name: `Diluted EPS (${ccySym()})`,
              type: "bar",
              barMaxWidth: 44,
              data: rows.map((x) => {
                const v = x.eps_diluted != null ? Number((x.eps_diluted * mult()).toFixed(2)) : null;
                return {
                  value: v,
                  itemStyle: { color: (v ?? 0) >= 0 ? "#a78bfa" : "#ef4444", borderRadius: [5, 5, 0, 0] },
                };
              }),
            },
          ],
        },
        true
      );
    }

    el("analyst-table").querySelector("tbody").innerHTML = rows
      .slice()
      .reverse()
      .map(
        (x) => `
        <tr>
          <td class="mono"><strong>${esc(x.fiscal)}</strong></td>
          <td class="mono">${esc(x.end)}</td>
          <td class="mono">${fmtBig(x.revenue)}</td>
          <td class="mono ${x.revenue_yoy == null ? "" : x.revenue_yoy >= 0 ? "pos" : "neg"}">${x.revenue_yoy != null ? fmtPct(x.revenue_yoy, true) : "—"}</td>
          <td class="mono">${fmtBig(x.net_income)}</td>
          <td class="mono">${x.eps_diluted != null ? fmtMoney(x.eps_diluted, 2) : "—"}</td>
          <td class="mono">${x.gross_margin != null ? x.gross_margin + "%" : "—"}</td>
          <td class="mono">${x.operating_margin != null ? x.operating_margin + "%" : "—"}</td>
          <td class="mono">${x.net_margin != null ? x.net_margin + "%" : "—"}</td>
          <td class="mono">${esc(x.form || "")} · ${esc(x.filed || "")}</td>
        </tr>`
      )
      .join("");
  }

  // ---- Congress & News ----
  async function loadPelosi(member) {
    try {
      const data = await apiGet(`/api/pelosi?member=${encodeURIComponent(member)}`);
      const filings = data.filings || [];
      const byMonth = {};
      filings.forEach((f) => {
        const m = (f.filed || "").slice(0, 7);
        if (m) byMonth[m] = (byMonth[m] || 0) + 1;
      });
      const months = Object.keys(byMonth).sort();
      const pc = getChart("chart-ptr");
      if (pc) {
        pc.setOption(
          {
            grid: { left: 40, right: 16, top: 20, bottom: 28 },
            tooltip: { trigger: "axis", backgroundColor: "#0f172a", borderColor: "#334155", textStyle: { color: "#e5e7eb" } },
            xAxis: { type: "category", data: months, ...baseAxis() },
            yAxis: { type: "value", minInterval: 1, ...baseAxis() },
            series: [{ name: "PTR Filings", type: "bar", data: months.map((m) => byMonth[m]), itemStyle: { color: "#f59e0b", borderRadius: [5, 5, 0, 0] } }],
          },
          true
        );
      }

      el("pelosi-table").querySelector("tbody").innerHTML = filings
        .slice(0, 20)
        .map(
          (f) => `
          <tr>
            <td class="mono">${esc(f.filed)}</td>
            <td>${esc(f.name)}</td>
            <td class="mono">${esc(f.district)}</td>
            <td class="mono">${esc(f.doc_id)}</td>
            <td><a href="${esc(f.url)}" target="_blank" rel="noopener" style="color:var(--accent)">Open PDF ↗</a></td>
          </tr>`
        )
        .join("") || `<tr><td colspan="5" style="color:var(--text-muted)">No PTR filings found for "${esc(member)}".</td></tr>`;
    } catch (err) {
      toast(`PTR error: ${err.message}`, true);
    }
  }

  async function loadNews() {
    const syms = state.app?.tickers || ["AAPL", "AXP", "GOOGL", "KO", "BAC"];
    try {
      const data = await apiGet(`/api/news?tickers=${encodeURIComponent(syms.join(","))}&hours=72`);
      const items = data.items || [];
      const countsByTicker = {};
      items.forEach((it) => {
        (it.touches || [it.ticker]).forEach((tk) => {
          if (tk) countsByTicker[tk] = (countsByTicker[tk] || 0) + 1;
        });
      });
      const tks = Object.keys(countsByTicker).sort((a, b) => countsByTicker[b] - countsByTicker[a]);
      const nc = getChart("chart-news-tags");
      if (nc) {
        nc.setOption(
          {
            grid: { left: 40, right: 16, top: 20, bottom: 28 },
            tooltip: { trigger: "axis", backgroundColor: "#0f172a", borderColor: "#334155", textStyle: { color: "#e5e7eb" } },
            xAxis: { type: "category", data: tks, ...baseAxis() },
            yAxis: { type: "value", minInterval: 1, ...baseAxis() },
            series: [{ name: "Stories / 8-Ks", type: "bar", data: tks.map((t) => countsByTicker[t]), itemStyle: { color: "#38bdf8", borderRadius: [5, 5, 0, 0] } }],
          },
          true
        );
      }

      el("news-list").innerHTML = items
        .slice(0, 25)
        .map(
          (it) => `
          <div class="news-item">
            <a href="${esc(it.link)}" target="_blank" rel="noopener">${esc(it.title)}</a>
            <div class="news-meta">
              <span class="mono" style="color:var(--accent)">${esc((it.touches || [it.ticker]).join(", "))}</span>
              <span>${esc(it.source)} · ${esc(it.kind)}</span>
              <span>${esc((it.time || "").slice(0, 16).replace("T", " "))}</span>
              ${(it.tags || []).map((t) => `<span class="badge badge-tag">${esc(t)}</span>`).join("")}
            </div>
          </div>`
        )
        .join("") || `<p style="color:var(--text-muted)">No recent news or 8-Ks returned.</p>`;
    } catch (err) {
      toast(`News error: ${err.message}`, true);
    }
  }

  // ---- Wire Events ----
  el("currency-toggle").querySelectorAll("button").forEach((b) => {
    b.addEventListener("click", () => {
      state.currency = b.dataset.ccy;
      el("currency-toggle").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
      rerenderAllCurrencyViews();
      toast(`Switched display currency to ${state.currency} (1 USD = ₹${state.fxRate.toFixed(2)})`);
    });
  });

  el("compare-range-group").querySelectorAll("button").forEach((b) => {
    b.addEventListener("click", () => {
      state.compareRange = b.dataset.range;
      el("compare-range-group").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
      loadCompare(state.compareRange);
    });
  });

  el("chart-range-group").querySelectorAll("button").forEach((b) => {
    b.addEventListener("click", () => {
      state.chartRange = b.dataset.range;
      el("chart-range-group").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
      loadPriceChart(state.activeSymbol, state.chartRange);
    });
  });

  el("chart-symbol-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const sym = el("chart-symbol-input").value.trim().toUpperCase();
    if (!sym) return;
    state.activeSymbol = sym;
    el("chart-symbol-input").value = "";
    renderTickerPills();
    loadPriceChart(sym, state.chartRange);
  });

  el("btn-copycat-load").addEventListener("click", loadCopycat);
  el("btn-copycat-apply").addEventListener("click", applyCopycat);

  el("budget-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const div = state.currency === "INR" ? state.fxRate : 1;
    try {
      const res = await apiPost("/api/budget/run", {
        budget: Number((Number(f.budget.value) / div).toFixed(2)),
        cash_buffer_pct: Number(f.cash_buffer_pct.value),
        max_position_pct: Number(f.max_position_pct.value),
        max_order_usd: Number((Number(f.max_order_usd.value) / div).toFixed(2)),
        min_order_usd: Number((Number(f.min_order_usd.value) / div).toFixed(2)),
        max_orders_per_day: Number(f.max_orders_per_day.value),
        blocked: f.blocked.value,
        fractional: f.fractional.checked,
      });
      state.app = res.state;
      renderOverview();
      renderBudgetChartsAndVerdicts();
      toast(`Budget recalculated (${state.currency}) & risk check updated!`);
    } catch (err) {
      toast(err.message, true);
    }
  });

  el("analyst-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const sym = (el("analyst-symbol-input").value.trim() || state.analystSymbol).toUpperCase();
    state.analystSymbol = sym;
    renderTickerPills();
    loadAnalyst(sym);
  });

  el("pelosi-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const m = el("pelosi-member-input").value.trim();
    if (m) loadPelosi(m);
  });

  el("btn-news-refresh").addEventListener("click", loadNews);

  el("btn-live-toggle").addEventListener("click", () => {
    state.liveEnabled = !state.liveEnabled;
    const btn = el("btn-live-toggle");
    btn.classList.toggle("paused", !state.liveEnabled);
    btn.textContent = state.liveEnabled ? "● LIVE · 15s" : "❚❚ PAUSED";
    if (state.liveEnabled) loadQuotes(true);
    toast(state.liveEnabled ? "Live auto-refresh resumed (15s)" : "Live auto-refresh paused");
  });

  el("watchlist-add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const sym = el("watchlist-add-input").value.trim().toUpperCase();
    if (!sym) return;
    try {
      const res = await apiPost("/api/watchlist", { action: "add", symbol: sym });
      state.watchlist = res.watchlist || [];
      el("watchlist-add-input").value = "";
      await loadQuotes(true);
      toast(`Added ${sym} to live watchlist!`);
    } catch (err) {
      toast(err.message, true);
    }
  });

  el("btn-refresh").addEventListener("click", async () => {
    toast("Refreshing live market data…");
    await loadState();
    await Promise.all([loadQuotes(true), loadCompare(state.compareRange)]);
    if (state.activeTab === "charts") loadPriceChart(state.activeSymbol, state.chartRange, true);
    if (state.activeTab === "copycat") loadCopycat();
    if (state.activeTab === "analyst") loadAnalyst(state.analystSymbol);
    if (state.activeTab === "signals") {
      loadPelosi(el("pelosi-member-input").value.trim() || "pelosi");
      loadNews();
    }
  });

  // ---- Init ----
  (async function init() {
    try {
      await loadFilers();
      await loadState();
      renderTickerTape();
      renderWatchlistTable();
      await loadQuotes(true);
      loadCompare(state.compareRange);
      startLivePolling();
    } catch (err) {
      toast(`Startup error: ${err.message}`, true);
      el("page-subtitle").textContent = "Failed to load state from server.py";
    }
  })();
})();

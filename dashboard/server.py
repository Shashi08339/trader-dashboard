#!/usr/bin/env python3
"""Local web dashboard server for Trader Skill.

Standard-library Python only (no pip install). Serves the interactive charts
dashboard and exposes read-only / local-config API endpoints backed by the
installed trader-skill Python scripts. Never places brokerage orders.
"""

from __future__ import annotations

import concurrent.futures
import json
import mimetypes
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

WORKSPACE_DIR = Path(__file__).resolve().parent.parent
TRADER_DIR = WORKSPACE_DIR / "trader"
STATIC_DIR = Path(__file__).resolve().parent
SKILLS_DIR = Path(
    os.environ.get(
        "TRADER_SKILLS_DIR",
        str(Path.home() / ".gemini" / "config" / "plugins" / "trader-skill" / "skills"),
    )
)

TICKER_RE = re.compile(r"^[A-Z][A-Z0-9.\-]{0,9}$")
QUOTE_RE = re.compile(r"^[\^A-Z][A-Z0-9.\-=]{0,12}$")
CIK_RE = re.compile(r"^\d{1,10}$")
MEMBER_RE = re.compile(r"^[A-Za-z0-9 ,.\-']{1,60}$")
VALID_RANGES = {
    "1d": "5m",
    "5d": "15m",
    "1mo": "1d",
    "3mo": "1d",
    "6mo": "1d",
    "1y": "1d",
    "2y": "1wk",
    "5y": "1wk",
}
DEFAULT_WATCHLIST = ["^GSPC", "^IXIC", "AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA", "AXP", "KO", "BAC", "BRK-B", "JPM"]

_CACHE: dict[str, tuple[float, object]] = {}


def cache_get(key: str, ttl: float = 300.0):
    entry = _CACHE.get(key)
    if entry and (time.time() - entry[0]) < ttl:
        return entry[1]
    return None


def cache_set(key: str, value: object) -> None:
    _CACHE[key] = (time.time(), value)


def read_json(path: Path, default=None):
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def write_json(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def run_skill(skill: str, script: str, args: list[str], timeout: int = 45) -> tuple[int, str, str]:
    script_path = SKILLS_DIR / skill / script
    if not script_path.exists():
        return 127, "", f"Script not found: {script_path}"
    env = os.environ.copy()
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"
    proc = subprocess.run(
        [sys.executable, str(script_path), *args],
        cwd=str(WORKSPACE_DIR),
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )
    return proc.returncode, proc.stdout, proc.stderr


def run_skill_json(skill: str, script: str, args: list[str], timeout: int = 45):
    code, out, err = run_skill(skill, script, args, timeout=timeout)
    if out.strip():
        try:
            return code, json.loads(out), err.strip()
        except json.JSONDecodeError:
            pass
    return code, None, (err.strip() or out.strip() or f"Exit code {code}")


def fetch_yahoo_chart(symbol: str, range_key: str = "6mo", fresh: bool = False) -> dict:
    interval = VALID_RANGES.get(range_key, "1d")
    if range_key not in VALID_RANGES:
        range_key = "6mo"
    ttl = 15.0 if range_key in ("1d", "5d") else 60.0
    ckey = f"chart:{symbol}:{range_key}"
    if not fresh:
        cached = cache_get(ckey, ttl=ttl)
        if cached is not None:
            return cached  # type: ignore[return-value]

    url = (
        f"https://query1.finance.yahoo.com/v8/finance/chart/"
        f"{urllib.parse.quote(symbol)}?range={range_key}&interval={interval}&includePrePost=false"
    )
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            "Accept": "application/json",
            "Cache-Control": "no-cache",
        },
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        raw = json.loads(resp.read().decode("utf-8"))

    result_list = (raw.get("chart") or {}).get("result") or []
    if not result_list:
        raise ValueError(f"No chart data returned for {symbol}")
    item = result_list[0]
    meta = item.get("meta") or {}
    timestamps = item.get("timestamp") or []
    quote = ((item.get("indicators") or {}).get("quote") or [{}])[0]
    opens = quote.get("open") or []
    highs = quote.get("high") or []
    lows = quote.get("low") or []
    closes = quote.get("close") or []
    volumes = quote.get("volume") or []

    intraday = range_key in ("1d", "5d")
    candles = []
    for i, ts in enumerate(timestamps):
        o = opens[i] if i < len(opens) else None
        h = highs[i] if i < len(highs) else None
        l = lows[i] if i < len(lows) else None
        c = closes[i] if i < len(closes) else None
        v = volumes[i] if i < len(volumes) else 0
        if None in (o, h, l, c):
            continue
        fmt = "%Y-%m-%d %H:%M" if intraday else "%Y-%m-%d"
        date_str = time.strftime(fmt, time.gmtime(ts))
        candles.append(
            {
                "date": date_str,
                "open": round(float(o), 4),
                "high": round(float(h), 4),
                "low": round(float(l), 4),
                "close": round(float(c), 4),
                "volume": int(v or 0),
            }
        )

    payload = {
        "symbol": symbol,
        "name": meta.get("longName") or meta.get("shortName") or symbol,
        "currency": meta.get("currency") or "USD",
        "exchange": meta.get("exchangeName") or "",
        "range": range_key,
        "interval": interval,
        "regularMarketPrice": meta.get("regularMarketPrice"),
        "regularMarketTime": meta.get("regularMarketTime"),
        "previousClose": meta.get("chartPreviousClose") or meta.get("previousClose"),
        "regularMarketDayHigh": meta.get("regularMarketDayHigh"),
        "regularMarketDayLow": meta.get("regularMarketDayLow"),
        "regularMarketVolume": meta.get("regularMarketVolume"),
        "fiftyTwoWeekHigh": meta.get("fiftyTwoWeekHigh"),
        "fiftyTwoWeekLow": meta.get("fiftyTwoWeekLow"),
        "candles": candles,
        "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    cache_set(ckey, payload)
    return payload


def fetch_single_quote(symbol: str) -> dict:
    url = (
        f"https://query1.finance.yahoo.com/v8/finance/chart/"
        f"{urllib.parse.quote(symbol)}?range=1d&interval=1d&includePrePost=true"
    )
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            "Accept": "application/json",
            "Cache-Control": "no-cache",
        },
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        raw = json.loads(resp.read().decode("utf-8"))
    item = ((raw.get("chart") or {}).get("result") or [{}])[0]
    meta = item.get("meta") or {}
    price = meta.get("regularMarketPrice")
    prev = meta.get("chartPreviousClose") or meta.get("previousClose")
    if price is None:
        raise ValueError(f"No price for {symbol}")
    ts = meta.get("regularMarketTime")
    return {
        "symbol": symbol,
        "name": meta.get("shortName") or meta.get("longName") or symbol,
        "price": round(float(price), 4),
        "prev_close": round(float(prev), 4) if prev else None,
        "high": meta.get("regularMarketDayHigh"),
        "low": meta.get("regularMarketDayLow"),
        "volume": meta.get("regularMarketVolume"),
        "exchange": meta.get("exchangeName") or "",
        "currency": meta.get("currency") or "USD",
        "market_time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ts)) if ts else None,
        "source": "yahoo",
    }


def fetch_quotes_batch(symbols: list[str], fresh: bool = False) -> dict:
    ckey = f"quotes:{','.join(symbols)}"
    if not fresh:
        cached = cache_get(ckey, ttl=10.0)
        if cached is not None:
            return cached  # type: ignore[return-value]
    quotes = {}
    errors = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(12, max(1, len(symbols)))) as pool:
        futs = {pool.submit(fetch_single_quote, s): s for s in symbols}
        for fut in concurrent.futures.as_completed(futs):
            sym = futs[fut]
            try:
                quotes[sym] = fut.result()
            except Exception as exc:
                errors.append({"symbol": sym, "error": str(exc)})
    payload = {
        "quotes": quotes,
        "errors": errors,
        "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    cache_set(ckey, payload)
    return payload


def get_watchlist() -> list[str]:
    wl = read_json(TRADER_DIR / "watchlist.json", None)
    if isinstance(wl, list) and wl:
        items = [str(x).strip().upper() for x in wl if QUOTE_RE.match(str(x).strip().upper())]
    else:
        items = list(DEFAULT_WATCHLIST)
    # Always include current target tickers without duplicates
    seen = set()
    merged = []
    for s in [*items, *get_target_tickers()]:
        if s and s not in seen:
            seen.add(s)
            merged.append(s)
    return merged


def get_target_tickers() -> list[str]:
    targets = read_json(TRADER_DIR / "targets.json", {}) or {}
    weights = targets.get("weights") or []
    tickers = [str(w.get("ticker", "")).upper() for w in weights if w.get("ticker")]
    return [t for t in tickers if TICKER_RE.match(t)]


def fetch_fx_rate(fresh: bool = False) -> dict:
    ckey = "fx:USDINR"
    if not fresh:
        cached = cache_get(ckey, ttl=15.0)
        if cached is not None:
            return cached  # type: ignore[return-value]
    try:
        url = "https://query1.finance.yahoo.com/v8/finance/chart/USDINR=X?range=5d&interval=1d"
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Accept": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        meta = ((raw.get("chart") or {}).get("result") or [{}])[0].get("meta") or {}
        rate = float(meta.get("regularMarketPrice") or 0)
        if rate > 0:
            payload = {
                "pair": "USD/INR",
                "rate": round(rate, 4),
                "source": "yahoo",
                "time": meta.get("regularMarketTime"),
                "live": True,
            }
            cache_set(ckey, payload)
            return payload
    except Exception as exc:
        return {"pair": "USD/INR", "rate": 92.0, "source": "fallback", "live": False, "error": str(exc)}
    return {"pair": "USD/INR", "rate": 92.0, "source": "fallback", "live": False}


def get_state_payload() -> dict:
    config = read_json(TRADER_DIR / "config.json", {}) or {}
    targets = read_json(TRADER_DIR / "targets.json", None)
    orders_raw = read_json(TRADER_DIR / "orders.json", None)
    risk = read_json(TRADER_DIR / "state" / "risk.json", None)
    prices = read_json(TRADER_DIR / "prices.json", None)
    fx = fetch_fx_rate()

    code, clock_data, _ = run_skill_json("trader-alerts", "alerts.py", ["clock", "--json"], timeout=10)
    if code != 0 or not clock_data:
        _, clock_text, _ = run_skill("trader-alerts", "alerts.py", ["clock"], timeout=10)
        clock_data = {"summary": clock_text.strip()}

    # Compute sizing preview via size.py --json if targets exist
    sizing = None
    if targets:
        sc, sd, _ = run_skill_json("trader-budget", "size.py", ["--json"], timeout=15)
        if sc == 0 and sd:
            sizing = sd

    return {
        "config": config,
        "targets": targets,
        "orders": orders_raw,
        "risk": risk,
        "sizing": sizing,
        "prices": prices,
        "clock": clock_data,
        "fx": fx,
        "tickers": get_target_tickers(),
        "watchlist": get_watchlist(),
    }


class DashboardHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:  # noqa: A002
        # Keep console output compact
        sys.stderr.write(f"[dashboard] {args[0]} {args[1]}\n")

    def send_json(self, payload: object, status: int = 200) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_static(self, rel_path: str) -> None:
        if rel_path in ("", "/"):
            rel_path = "index.html"
        rel_path = rel_path.lstrip("/")
        if ".." in rel_path or rel_path.startswith("."):
            self.send_json({"error": "Forbidden"}, status=403)
            return
        file_path = (STATIC_DIR / rel_path).resolve()
        if not str(file_path).startswith(str(STATIC_DIR.resolve())) or not file_path.is_file():
            self.send_json({"error": "Not found"}, status=404)
            return
        ctype, _ = mimetypes.guess_type(str(file_path))
        data = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def read_body_json(self) -> dict:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        raw = self.rfile.read(min(length, 1024 * 64))
        return json.loads(raw.decode("utf-8"))

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        try:
            if path == "/api/state":
                self.send_json(get_state_payload())
                return

            if path == "/api/fx":
                fresh = (qs.get("fresh") or ["0"])[0] == "1"
                self.send_json(fetch_fx_rate(fresh=fresh))
                return

            if path == "/api/watchlist":
                self.send_json({"watchlist": get_watchlist()})
                return

            if path == "/api/filers":
                filers = read_json(SKILLS_DIR / "trader-copycat" / "filers.json", {"filers": []})
                self.send_json(filers)
                return

            if path == "/api/chart":
                symbol = (qs.get("symbol") or ["AAPL"])[0].strip().upper()
                range_key = (qs.get("range") or ["6mo"])[0].strip().lower()
                fresh = (qs.get("fresh") or ["0"])[0] == "1"
                if not QUOTE_RE.match(symbol):
                    self.send_json({"error": f"Invalid ticker: {symbol}"}, status=400)
                    return
                self.send_json(fetch_yahoo_chart(symbol, range_key, fresh=fresh))
                return

            if path == "/api/compare":
                raw_syms = (qs.get("symbols") or [""])[0]
                range_key = (qs.get("range") or ["6mo"])[0].strip().lower()
                fresh = (qs.get("fresh") or ["0"])[0] == "1"
                syms = [s.strip().upper() for s in raw_syms.split(",") if s.strip()]
                if not syms:
                    syms = get_target_tickers()[:6] or ["AAPL", "AXP", "GOOGL", "KO", "BAC"]
                syms = [s for s in syms if QUOTE_RE.match(s)][:8]
                series = []
                errors = []
                for sym in syms:
                    try:
                        data = fetch_yahoo_chart(sym, range_key, fresh=fresh)
                        candles = data["candles"]
                        if candles:
                            base = candles[0]["close"] or 1.0
                            series.append(
                                {
                                    "symbol": sym,
                                    "name": data["name"],
                                    "lastClose": candles[-1]["close"],
                                    "pctChange": round(((candles[-1]["close"] - base) / base) * 100.0, 2),
                                    "points": [
                                        {
                                            "date": c["date"],
                                            "pct": round(((c["close"] - base) / base) * 100.0, 2),
                                            "close": c["close"],
                                        }
                                        for c in candles
                                    ],
                                }
                            )
                    except Exception as exc:
                        errors.append({"symbol": sym, "error": str(exc)})
                self.send_json({"range": range_key, "series": series, "errors": errors})
                return

            if path == "/api/quotes":
                raw_syms = (qs.get("symbols") or [""])[0]
                fresh = (qs.get("fresh") or ["0"])[0] == "1"
                syms = [s.strip().upper() for s in raw_syms.split(",") if s.strip()]
                if not syms:
                    syms = get_watchlist()
                syms = [s for s in syms if QUOTE_RE.match(s)][:30]
                self.send_json(fetch_quotes_batch(syms, fresh=fresh))
                return

            if path == "/api/copycat":
                cik = (qs.get("cik") or ["1067983"])[0].strip()
                top = (qs.get("top") or ["15"])[0].strip()
                if not CIK_RE.match(cik):
                    self.send_json({"error": f"Invalid CIK: {cik}"}, status=400)
                    return
                top_n = max(1, min(50, int(top) if top.isdigit() else 15))
                ckey = f"copycat:{cik}:{top_n}"
                cached = cache_get(ckey, ttl=300.0)
                if cached is not None:
                    self.send_json(cached)
                    return
                hc, holdings, herr = run_skill_json(
                    "trader-copycat", "edgar13f.py", ["holdings", cik, "--combine", "--top", str(top_n), "--json"], timeout=45
                )
                if holdings is None:
                    self.send_json({"error": herr or "Failed to load 13F holdings"}, status=502)
                    return
                dc, diff, _ = run_skill_json("trader-copycat", "edgar13f.py", ["diff", cik, "--json"], timeout=45)
                payload = {"holdings": holdings, "diff": diff if dc == 0 else None}
                cache_set(ckey, payload)
                self.send_json(payload)
                return

            if path == "/api/analyst":
                symbol = (qs.get("symbol") or ["AAPL"])[0].strip().upper()
                quarters = (qs.get("quarters") or ["8"])[0].strip()
                if not TICKER_RE.match(symbol):
                    self.send_json({"error": f"Invalid ticker: {symbol}"}, status=400)
                    return
                q_n = max(4, min(16, int(quarters) if quarters.isdigit() else 8))
                ckey = f"analyst:{symbol}:{q_n}"
                cached = cache_get(ckey, ttl=600.0)
                if cached is not None:
                    self.send_json(cached)
                    return
                code, data, err = run_skill_json(
                    "trader-analyst", "facts.py", [symbol, "--quarters", str(q_n), "--json"], timeout=45
                )
                if data is None or not isinstance(data, list) or not data:
                    self.send_json({"error": err or f"No SEC facts found for {symbol}"}, status=502)
                    return
                entry = data[0]
                if "error" in entry:
                    self.send_json({"error": entry["error"]}, status=502)
                    return
                cache_set(ckey, entry)
                self.send_json(entry)
                return

            if path == "/api/news":
                raw_syms = (qs.get("tickers") or [""])[0]
                hours = (qs.get("hours") or ["72"])[0].strip()
                syms = [s.strip().upper() for s in raw_syms.split(",") if s.strip()]
                if not syms:
                    syms = get_target_tickers()[:6] or ["AAPL", "AXP", "GOOGL", "KO", "BAC"]
                syms = [s for s in syms if TICKER_RE.match(s)][:8]
                h_n = max(1, min(336, int(hours) if hours.isdigit() else 72))
                ckey = f"news:{','.join(syms)}:{h_n}"
                cached = cache_get(ckey, ttl=120.0)
                if cached is not None:
                    self.send_json(cached)
                    return
                code, data, err = run_skill_json(
                    "trader-news",
                    "news.py",
                    ["--tickers", *syms, "--hours", str(h_n), "--all", "--dry-run", "--json"],
                    timeout=45,
                )
                if data is None:
                    self.send_json({"error": err, "items": []}, status=502)
                    return
                cache_set(ckey, data)
                self.send_json(data)
                return

            if path == "/api/pelosi":
                member = (qs.get("member") or ["pelosi"])[0].strip()
                year = (qs.get("year") or [""])[0].strip()
                if not MEMBER_RE.match(member):
                    self.send_json({"error": "Invalid member name"}, status=400)
                    return
                args = ["index", "--member", member, "--json"]
                if year.isdigit() and len(year) == 4:
                    args.extend(["--year", year])
                ckey = f"pelosi:{member.lower()}:{year}"
                cached = cache_get(ckey, ttl=300.0)
                if cached is not None:
                    self.send_json(cached)
                    return
                code, data, err = run_skill_json("trader-pelosi", "ptr.py", args, timeout=35)
                if data is None:
                    self.send_json({"error": err, "filings": []}, status=502)
                    return
                payload = {"member": member, "filings": data if isinstance(data, list) else []}
                cache_set(ckey, payload)
                self.send_json(payload)
                return

            if path == "/api/tickets":
                code, data, err = run_skill_json("trader-broker", "ticket.py", ["show", "--json"], timeout=15)
                if data is not None:
                    self.send_json(data)
                else:
                    _, text, _ = run_skill("trader-broker", "ticket.py", ["show"], timeout=15)
                    self.send_json({"text": text, "error": err if code != 0 else ""})
                return

            self.send_static(path)
        except urllib.error.HTTPError as exc:
            self.send_json({"error": f"Upstream HTTP {exc.code}: {exc.reason}"}, status=502)
        except Exception as exc:
            self.send_json({"error": str(exc)}, status=500)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        try:
            body = self.read_body_json()

            if path == "/api/watchlist":
                action = str(body.get("action") or "add").lower()
                symbol = str(body.get("symbol") or "").strip().upper()
                if not QUOTE_RE.match(symbol):
                    self.send_json({"error": f"Invalid ticker: {symbol}"}, status=400)
                    return
                wl = read_json(TRADER_DIR / "watchlist.json", None)
                if not isinstance(wl, list) or not wl:
                    wl = list(DEFAULT_WATCHLIST)
                if action == "remove":
                    wl = [s for s in wl if s != symbol]
                elif symbol not in wl:
                    wl.append(symbol)
                write_json(TRADER_DIR / "watchlist.json", wl)
                self.send_json({"ok": True, "watchlist": get_watchlist()})
                return

            if path == "/api/copycat/apply":
                cik = str(body.get("cik") or "1067983").strip()
                top_n = max(1, min(25, int(body.get("top") or 5)))
                if not CIK_RE.match(cik):
                    self.send_json({"error": f"Invalid CIK: {cik}"}, status=400)
                    return
                code, out, err = run_skill(
                    "trader-copycat",
                    "edgar13f.py",
                    ["copy", cik, "--top", str(top_n), "--out", "trader/targets.json"],
                    timeout=45,
                )
                if code != 0:
                    self.send_json({"error": err or out}, status=502)
                    return
                # Automatically re-size and re-run risk check
                run_skill("trader-budget", "size.py", ["--write"], timeout=15)
                run_skill("trader-risk", "check.py", [], timeout=15)
                self.send_json({"ok": True, "log": out.strip(), "state": get_state_payload()})
                return

            if path == "/api/budget/run":
                config = read_json(TRADER_DIR / "config.json", {}) or {}
                numeric_fields = {
                    "budget": (10.0, 10_000_000.0, float),
                    "cash_buffer_pct": (0.0, 95.0, float),
                    "max_position_pct": (1.0, 100.0, float),
                    "max_order_usd": (1.0, 10_000_000.0, float),
                    "min_order_usd": (0.0, 100_000.0, float),
                    "max_orders_per_day": (1, 100, int),
                }
                for key, (lo, hi, caster) in numeric_fields.items():
                    if key in body and body[key] is not None and body[key] != "":
                        val = caster(body[key])
                        if val < lo or val > hi:
                            self.send_json({"error": f"{key} must be between {lo} and {hi}"}, status=400)
                            return
                        config[key] = int(val) if caster is int else round(val, 2)
                if "fractional" in body:
                    config["fractional"] = bool(body["fractional"])
                if "blocked" in body:
                    raw_blocked = body["blocked"]
                    if isinstance(raw_blocked, str):
                        items = [x.strip().upper() for x in raw_blocked.split(",") if x.strip()]
                    elif isinstance(raw_blocked, list):
                        items = [str(x).strip().upper() for x in raw_blocked if str(x).strip()]
                    else:
                        items = []
                    config["blocked"] = [x for x in items if TICKER_RE.match(x)]
                # Always keep paper=true and high-risk flags locked in this dashboard
                config.setdefault("paper", True)
                config.setdefault("allow_options", False)
                config.setdefault("allow_margin", False)
                config.setdefault("allow_short", False)
                write_json(TRADER_DIR / "config.json", config)

                sc, size_data, serr = run_skill_json("trader-budget", "size.py", ["--write", "--json"], timeout=15)
                if sc != 0:
                    self.send_json({"error": serr or "Sizing failed"}, status=400)
                    return
                rc, risk_data, rerr = run_skill_json("trader-risk", "check.py", ["--json"], timeout=15)
                self.send_json(
                    {
                        "ok": True,
                        "sizing": size_data,
                        "risk": risk_data,
                        "risk_exit": rc,
                        "risk_error": rerr if rc not in (0, 1) else "",
                        "state": get_state_payload(),
                    }
                )
                return

            self.send_json({"error": "Not found"}, status=404)
        except Exception as exc:
            self.send_json({"error": str(exc)}, status=500)


def main() -> None:
    port = int(os.environ.get("TRADER_DASHBOARD_PORT", "8787"))
    host = "127.0.0.1"
    server = ThreadingHTTPServer((host, port), DashboardHandler)
    print(f"Trader Skill Dashboard running at http://{host}:{port}")
    print(f"Workspace: {WORKSPACE_DIR}")
    print("Read-only / paper-first mode: no brokerage orders can be placed from this UI.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping server...")
        server.server_close()


if __name__ == "__main__":
    main()

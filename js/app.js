// SecondLook page script. It exports App.page, the one object the page's own buttons and
// the assistant's site actions (site-actions.js) both use, so they share the same rules.
import { DataSource, Flags, TokenApi } from "./token-api.js";
import { SiteFacts } from "./site-facts.js";

/**
 * Small helpers for building DOM nodes without HTML strings.
 */
class Dom {
  /**
   * Create an element.
   *
   * :param tag: The tag name.
   * :param props: Properties to set, such as className or textContent.
   * :param children: Child nodes or strings.
   * :return: The element.
   */
  static el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === "dataset") {
        Object.assign(node.dataset, value);
      } else if (key in node) {
        node[key] = value;
      } else {
        node.setAttribute(key, value);
      }
    }
    for (const child of [].concat(children)) {
      if (child === null || child === undefined || child === false) continue;
      node.append(typeof child === "string" ? document.createTextNode(child) : child);
    }
    return node;
  }

  static clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  static link(href, text) {
    return Dom.el("a", { href, textContent: text, target: "_blank", rel: "noopener" });
  }
}

/**
 * Number formats for the report.
 */
class Format {
  static usd(value) {
    if (value === null || value === undefined) return "—";
    if (value >= 1) return Flags.usd(value);
    if (value === 0) return "$0";
    return `$${value.toPrecision(3)}`;
  }

  static price(value) {
    if (value === null || value === undefined) return "—";
    if (value >= 1) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
    return `$${value.toPrecision(4)}`;
  }

  static percent(value) {
    if (value === null || value === undefined) return "—";
    return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
  }

  static count(value) {
    return value === null || value === undefined ? "—" : Number(value).toLocaleString("en-US");
  }
}

/**
 * The page: one input for an address or a name, the report, a comparison and recent checks.
 */
class SecondLookPage {
  static HISTORY_KEY = "secondlook.history.v1";
  static MAX_HISTORY = 8;

  /**
   * Find an element by id, or null when there is no page (as in Node tests).
   */
  static byId(id) {
    return typeof document === "undefined" ? null : document.getElementById(id);
  }

  constructor() {
    this.report = null;
    this.candidates = null;
    this.comparison = null;
    this.history = SecondLookPage.loadHistory();
  }

  // ---------- operations (shared with the assistant) ----------

  /**
   * What the page shows now, for the assistant.
   *
   * :return: The site facts, the data plan, the open report, candidates and recent checks.
   */
  getState() {
    return {
      today: new Date().toISOString().slice(0, 10),
      facts: SiteFacts.facts(),
      dataPlan: DataSource.current().plan,
      openReport: this.report ? SecondLookPage.compact(this.report) : null,
      candidates: this.candidates,
      comparison: this.comparison,
      recentChecks: this.history,
    };
  }

  /**
   * Check one token and show the report.
   *
   * :param address: The token mint address.
   * :return: The report, or {ok: false, reason}.
   */
  async check(address) {
    this.renderLoading(`Checking ${address}…`);
    const report = await TokenApi.check(address);
    if (!report.ok) {
      this.renderMessage(report.reason);
      return report;
    }
    this.report = report;
    this.comparison = null;
    this.remember(report);
    this.renderReport(report);
    return report;
  }

  /**
   * Find tokens by name or ticker and show the candidates.
   *
   * :param query: The name or ticker.
   * :return: {ok, candidates} or {ok: false, reason}.
   */
  async search(query) {
    this.renderLoading(`Looking for “${query}” on Solana…`);
    const result = await TokenApi.search(query);
    if (!result.ok) {
      this.renderMessage(result.reason);
      return result;
    }
    this.candidates = result.candidates;
    this.renderCandidates(result);
    return result;
  }

  /**
   * Check two or three tokens and show them side by side.
   *
   * :param addresses: Two or three mint addresses.
   * :return: {ok, tokens:[compact reports]} or {ok: false, reason}.
   */
  async compare(addresses) {
    const unique = [...new Set((addresses || []).map((a) => String(a).trim()).filter(Boolean))];
    if (unique.length < 2 || unique.length > 3) {
      return { ok: false, reason: "Give two or three different token addresses to compare." };
    }
    this.renderLoading("Checking the tokens…");
    const reports = await Promise.all(unique.map((a) => TokenApi.check(a)));
    const failed = reports.find((r) => !r.ok);
    if (failed) {
      this.renderMessage(failed.reason);
      return failed;
    }
    reports.forEach((r) => this.remember(r));
    this.comparison = reports.map(SecondLookPage.compact);
    this.report = null;
    this.renderComparison(reports);
    return { ok: true, tokens: this.comparison, credit: "Data by Coingecko API" };
  }

  /**
   * The report in a short form for the assistant and for comparisons.
   */
  static compact(report) {
    return {
      address: report.token.address,
      name: report.token.name,
      symbol: report.token.symbol,
      summary: report.summary,
      flags: report.flags.map((f) => ({ level: f.level, title: f.title, detail: f.detail, source: f.source })),
      market: report.market,
      mainPool: report.pool,
      holders: { count: report.holders.count, top10Percent: report.holders.top10Percent },
      onchain: report.chain.ok
        ? { program: report.chain.program, mintAuthority: report.chain.mintAuthority, freezeAuthority: report.chain.freezeAuthority, extensions: report.chain.extensions.map((e) => e.name), slot: report.chain.slot }
        : { error: report.chain.reason },
      links: report.sources,
      checkedAt: report.checkedAt,
      credit: report.credit,
    };
  }

  // ---------- recent checks ----------

  static loadHistory() {
    try {
      const list = JSON.parse(globalThis.localStorage?.getItem(SecondLookPage.HISTORY_KEY) || "[]");
      return Array.isArray(list) ? list.slice(0, SecondLookPage.MAX_HISTORY) : [];
    } catch {
      return [];
    }
  }

  remember(report) {
    const entry = { address: report.token.address, symbol: report.token.symbol, name: report.token.name, summary: report.summary, checkedAt: report.checkedAt };
    this.history = [entry, ...this.history.filter((h) => h.address !== entry.address)].slice(0, SecondLookPage.MAX_HISTORY);
    try {
      globalThis.localStorage?.setItem(SecondLookPage.HISTORY_KEY, JSON.stringify(this.history));
    } catch {
      // Without storage, recent checks last for this visit only.
    }
    this.renderHistory();
  }

  // ---------- rendering ----------

  renderLoading(text) {
    const box = SecondLookPage.byId("report");
    if (!box) return;
    Dom.clear(box);
    box.append(Dom.el("p", { className: "loading", textContent: text }));
  }

  renderMessage(text) {
    const box = SecondLookPage.byId("report");
    if (!box) return;
    Dom.clear(box);
    box.append(Dom.el("p", { className: "notice", textContent: text }));
  }

  renderReport(report) {
    const box = SecondLookPage.byId("report");
    if (!box) return;
    Dom.clear(box);
    const parts = [
      SecondLookPage.reportHeader(report),
      SecondLookPage.summaryLine(report),
      SecondLookPage.flagList(report),
      SecondLookPage.factTable(report),
      SecondLookPage.holderList(report),
      SecondLookPage.footnote(report),
    ];
    box.append(...parts.filter(Boolean));
    box.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }

  static reportHeader(report) {
    const t = report.token;
    const m = report.market;
    return Dom.el("div", { className: "report-head" }, [
      t.image ? Dom.el("img", { src: t.image, alt: "", width: 48, height: 48, className: "token-img" }) : null,
      Dom.el("div", {}, [
        Dom.el("h2", { textContent: `${t.name || "Unknown token"}${t.symbol ? ` (${t.symbol})` : ""}` }),
        Dom.el("p", { className: "mono", textContent: t.address }),
      ]),
      m ? Dom.el("div", { className: "price" }, [
        Dom.el("strong", { textContent: Format.price(m.priceUsd) }),
        report.pool ? Dom.el("span", { className: report.pool.priceChange24hPercent < 0 ? "down" : "up", textContent: `${Format.percent(report.pool.priceChange24hPercent)} 24h` }) : null,
      ]) : null,
    ]);
  }

  static summaryLine(report) {
    const high = report.flags.some((f) => f.level === Flags.HIGH);
    const caution = report.flags.some((f) => f.level === Flags.CAUTION);
    return Dom.el("p", { className: `summary ${high ? "high" : caution ? "caution" : "info"}`, textContent: report.summary });
  }

  static flagList(report) {
    const list = Dom.el("ul", { className: "flags" });
    for (const flag of report.flags) {
      const href = flag.source === "solana" ? report.sources.explorer : (report.sources.pool || report.sources.geckoterminal);
      list.append(Dom.el("li", { className: `flag ${flag.level}` }, [
        Dom.el("span", { className: "badge", textContent: flag.level === "high" ? "Warning" : flag.level === "caution" ? "Watch" : "OK" }),
        Dom.el("div", {}, [
          Dom.el("strong", { textContent: flag.title }),
          Dom.el("p", { textContent: flag.detail }),
          Dom.el("small", {}, ["Source: ", Dom.link(href, flag.source === "solana" ? "Solana mint account" : "CoinGecko onchain data")]),
        ]),
      ]));
    }
    return list;
  }

  static factTable(report) {
    const m = report.market || {};
    const p = report.pool;
    const c = report.chain;
    const gt = report.sources.geckoterminal;
    const rows = [
      ["Price", Format.price(m.priceUsd), gt],
      ["Market cap (CoinGecko)", Format.usd(m.marketCapUsd), gt],
      ["Fully diluted value (Solana supply)", Format.usd(m.fdvUsd), gt],
      ["Liquidity, all pools", Format.usd(m.liquidityUsd), gt],
      ["Volume, 24h", Format.usd(m.volume24hUsd), gt],
      ["Deepest pool", p ? `${p.name || "—"}${p.dex ? ` on ${p.dex}` : ""}, ${Format.usd(p.liquidityUsd)}` : "—", report.sources.pool || gt],
      ["Listed on CoinGecko", report.token.coingeckoId ? `Yes (${report.token.coingeckoId})` : "No", gt],
      ["Oldest of its top pools", p?.ageDays !== null && p?.ageDays !== undefined ? `${p.ageDays} days` : "—", gt],
      ["Wallets buying / selling, 24h (deepest pool)", p ? `${Format.count(p.buyers24h)} / ${Format.count(p.sellers24h)}` : "—", report.sources.pool || gt],
      ["Holders", Format.count(report.holders.count), gt],
      ["Top 10 holders' share", report.holders.top10Percent !== null ? `${report.holders.top10Percent.toFixed(1)}%` : "—", gt],
      ["Mint authority (Solana)", c.ok ? (c.mintAuthority || "Revoked") : "Not read", report.sources.explorer],
      ["Freeze authority (Solana)", c.ok ? (c.freezeAuthority || "None") : "Not read", report.sources.explorer],
      ["Token program", c.ok ? `${c.program}${c.extensions.length ? `, extensions: ${c.extensions.map((e) => e.name).join(", ")}` : ""}` : "—", report.sources.explorer],
    ];
    const body = Dom.el("tbody", {}, rows.map(([label, value, href]) => Dom.el("tr", {}, [
      Dom.el("th", { scope: "row", textContent: label }),
      Dom.el("td", { className: label.includes("authority") ? "mono" : "", textContent: value }),
      Dom.el("td", {}, [Dom.link(href, "data")]),
    ])));
    return Dom.el("table", { className: "facts" }, [
      Dom.el("caption", { textContent: "The numbers behind the flags" }),
      body,
    ]);
  }

  static holderList(report) {
    const list = report.holders.topList;
    if (!list.length) return null;
    return Dom.el("details", { className: "holders" }, [
      Dom.el("summary", { textContent: "Top 10 holders (CoinGecko paid plan)" }),
      Dom.el("ol", {}, list.map((h) => Dom.el("li", {}, [
        Dom.link(`https://solscan.io/account/${h.address}`, `${Flags.short(h.address)}${h.label ? ` · ${h.label}` : ""}`),
        ` — ${h.percent !== null ? h.percent.toFixed(2) : "—"}%`,
      ]))),
      Dom.el("p", { className: "muted", textContent: report.holders.note }),
    ]);
  }

  static footnote(report) {
    const slot = report.chain.ok && report.chain.slot ? `, at slot ${report.chain.slot.toLocaleString("en-US")}` : "";
    return Dom.el("p", { className: "credit" }, [
      Dom.el("strong", { textContent: "Data by Coingecko API" }),
      ` (${report.dataSource}). Mint account read from Solana mainnet${slot}. Checked ${new Date(report.checkedAt).toLocaleString()}. Information, not financial advice. `,
      Dom.link(report.sources.solscan, "Solscan"),
      " · ",
      Dom.link(report.sources.geckoterminal, "GeckoTerminal"),
    ]);
  }

  renderCandidates(result) {
    const box = SecondLookPage.byId("report");
    if (!box) return;
    Dom.clear(box);
    if (!result.candidates.length) {
      box.append(Dom.el("p", { className: "notice", textContent: `No Solana pools found for “${result.query}”. Try the token's address.` }));
      return;
    }
    box.append(
      Dom.el("h2", { textContent: `Tokens matching “${result.query}”` }),
      Dom.el("p", { className: "notice", textContent: result.note }),
      Dom.el("ul", { className: "candidates" }, result.candidates.map((c) => Dom.el("li", {}, [
        Dom.el("div", {}, [
          Dom.el("strong", { textContent: `${c.name} (${c.symbol})` }),
          Dom.el("p", { className: "mono", textContent: c.address }),
          Dom.el("small", { textContent: `${c.listedOnCoinGecko ? "Listed on CoinGecko" : "Not listed on CoinGecko"} · ${Flags.usd(c.liquidityUsd)} liquidity in all pools` }),
        ]),
        Dom.el("button", { type: "button", className: "btn", textContent: "Check", dataset: { action: "check", address: c.address } }),
      ]))),
      Dom.el("p", { className: "credit" }, [Dom.el("strong", { textContent: "Data by Coingecko API" })]),
    );
  }

  renderComparison(reports) {
    const box = SecondLookPage.byId("report");
    if (!box) return;
    Dom.clear(box);
    const head = Dom.el("tr", {}, [Dom.el("th", { textContent: "" }), ...reports.map((r) => Dom.el("th", { textContent: r.token.symbol || Flags.short(r.token.address) }))]);
    const row = (label, pick) => Dom.el("tr", {}, [Dom.el("th", { scope: "row", textContent: label }), ...reports.map((r) => Dom.el("td", { textContent: pick(r) }))]);
    const count = (r, level) => String(r.flags.filter((f) => f.level === level).length);
    box.append(
      Dom.el("h2", { textContent: "Side by side" }),
      Dom.el("table", { className: "facts compare" }, [
        Dom.el("thead", {}, [head]),
        Dom.el("tbody", {}, [
          row("Warnings", (r) => count(r, "high")),
          row("Points to watch", (r) => count(r, "caution")),
          row("Liquidity", (r) => Format.usd(r.market?.liquidityUsd)),
          row("Listed on CoinGecko", (r) => (r.token.coingeckoId ? "Yes" : "No")),
          row("Oldest top pool", (r) => (r.pool ? `${r.pool.ageDays ?? "—"} days` : "—")),
          row("Top 10 share", (r) => (r.holders.top10Percent !== null ? `${r.holders.top10Percent.toFixed(1)}%` : "—")),
          row("Mint authority", (r) => (r.chain.ok ? (r.chain.mintAuthority ? "Active" : "Revoked") : "Not read")),
          row("Freeze authority", (r) => (r.chain.ok ? (r.chain.freezeAuthority ? "Active" : "None") : "Not read")),
        ]),
      ]),
      Dom.el("p", { className: "credit" }, [Dom.el("strong", { textContent: "Data by Coingecko API" }), " · Mint accounts read from Solana mainnet. Information, not financial advice."]),
    );
  }

  renderHistory() {
    const list = SecondLookPage.byId("history");
    if (!list) return;
    Dom.clear(list);
    if (!this.history.length) {
      list.append(Dom.el("li", { className: "muted", textContent: "Your checks appear here." }));
      return;
    }
    for (const h of this.history) {
      list.append(Dom.el("li", {}, [
        Dom.el("button", { type: "button", className: "link-btn", textContent: h.symbol || Flags.short(h.address), dataset: { action: "check", address: h.address } }),
        Dom.el("small", { textContent: ` ${h.summary.split(".")[0]}.` }),
      ]));
    }
  }

  /**
   * Show which data source is in use; after a save or forget, say so plainly.
   *
   * :param change: "saved", "forgotten" or undefined.
   */
  renderDataSettings(change) {
    const status = SecondLookPage.byId("data-status");
    const form = SecondLookPage.byId("data-form");
    const { plan } = DataSource.saved();
    if (form) form.plan.value = plan === "public" ? "pro" : plan;
    if (!status) return;
    const prefix = change === "saved" ? "✓ Key saved in this browser. " : change === "forgotten" ? "✓ Key removed from this browser. " : "";
    status.textContent = `${prefix}In use: ${DataSource.describe()}.`;
    status.classList.toggle("saved", Boolean(change));
  }

  // ---------- wiring ----------

  wire() {
    const form = SecondLookPage.byId("check-form");
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = form.query.value.trim();
      if (!text) return;
      const run = TokenApi.ADDRESS_PATTERN.test(text) ? this.check(text) : this.search(text);
      run.catch(() => this.renderMessage("The data sources did not answer. Try again in a moment."));
    });
    const dataForm = SecondLookPage.byId("data-form");
    dataForm?.addEventListener("submit", (event) => {
      event.preventDefault();
      const hadKey = dataForm.key.value.trim().length > 0;
      DataSource.save(dataForm.plan.value, dataForm.key.value);
      dataForm.key.value = "";
      this.renderDataSettings(hadKey ? "saved" : "forgotten");
    });
    document.addEventListener("click", (event) => {
      const button = event.target.closest?.("[data-action]");
      if (!button) return;
      const { action, address } = button.dataset;
      const fail = () => this.renderMessage("The data sources did not answer. Try again in a moment.");
      if (action === "check") {
        if (form) form.query.value = address;
        this.check(address).catch(fail);
      }
      if (action === "newest") {
        this.renderLoading("Finding a token launched in the last hour…");
        TokenApi.recentLaunch()
          .then((found) => {
            if (!found.ok) return this.renderMessage(found.reason);
            if (form) form.query.value = found.address;
            return this.check(found.address);
          })
          .catch(fail);
      }
      if (action === "forget-key") {
        DataSource.save("pro", "");
        this.renderDataSettings("forgotten");
      }
    });
    this.renderHistory();
    this.renderDataSettings();
  }
}

/**
 * The module's export: the page object both the page and the assistant use.
 */
export class App {
  static page = new SecondLookPage();
}

if (typeof document !== "undefined" && document.getElementById?.("check-form")) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => App.page.wire());
  } else {
    App.page.wire();
  }
}

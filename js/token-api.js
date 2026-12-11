// SecondLook's data layer: CoinGecko onchain market data plus the token's mint account read
// straight from Solana. It has no page code, so the page, its assistant and other agent
// sites (through the action bridge) all share the same checks.

/**
 * Where SecondLook reads CoinGecko onchain data, and the visitor's optional key.
 *
 * Without a key it uses CoinGecko's public onchain API (GeckoTerminal), which needs none.
 * With a key from the visitor it uses the CoinGecko API v3 onchain endpoints, which add
 * the top holder list on paid plans. The key stays in the visitor's browser.
 */
export class DataSource {
  static STORAGE_KEY = "secondlook.coingecko.v1";
  static PUBLIC = { plan: "public", base: "https://api.geckoterminal.com/api/v2", header: "" };
  static DEMO = { plan: "demo", base: "https://api.coingecko.com/api/v3/onchain", header: "x-cg-demo-api-key" };
  static PRO = { plan: "pro", base: "https://pro-api.coingecko.com/api/v3/onchain", header: "x-cg-pro-api-key" };

  /**
   * Read the saved key and plan.
   *
   * :return: {plan, key}; plan "public" and an empty key when none is saved.
   */
  static saved() {
    try {
      const value = JSON.parse(globalThis.localStorage?.getItem(DataSource.STORAGE_KEY) || "null");
      if (value && typeof value.key === "string" && ["demo", "pro"].includes(value.plan)) {
        return value;
      }
    } catch {
      // Storage can be missing or blocked; then SecondLook uses the public API.
    }
    return { plan: "public", key: "" };
  }

  /**
   * Save the visitor's key, or forget it when the key is empty.
   *
   * :param plan: "demo" or "pro".
   * :param key: The visitor's CoinGecko API key.
   */
  static save(plan, key) {
    const clean = String(key || "").trim();
    try {
      if (!clean) {
        globalThis.localStorage?.removeItem(DataSource.STORAGE_KEY);
      } else {
        globalThis.localStorage?.setItem(DataSource.STORAGE_KEY, JSON.stringify({ plan, key: clean }));
      }
    } catch {
      // Without storage the key lasts only for this visit.
    }
  }

  /**
   * The endpoint set in use now.
   *
   * :return: {plan, base, header, key}.
   */
  static current() {
    const { plan, key } = DataSource.saved();
    const source = plan === "pro" ? DataSource.PRO : plan === "demo" ? DataSource.DEMO : DataSource.PUBLIC;
    return { ...source, key };
  }

  /**
   * A short public description of the source, without the key.
   *
   * :return: A sentence for the page and the assistant.
   */
  static describe() {
    const { plan } = DataSource.current();
    if (plan === "pro") return "CoinGecko API v3 onchain endpoints, with the visitor's paid-plan key";
    if (plan === "demo") return "CoinGecko API v3 onchain endpoints, with the visitor's demo key";
    return "CoinGecko's public onchain API (GeckoTerminal), no key";
  }
}

/**
 * Reads a token's mint account from Solana mainnet over JSON-RPC.
 */
export class SolanaChain {
  static RPC_URLS = ["https://solana-rpc.publicnode.com"];
  static TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
  static TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

  /**
   * Read the parsed mint account.
   *
   * :param address: The token mint address.
   * :return: {ok, slot, program, decimals, supply, mintAuthority, freezeAuthority,
   *   extensions} or {ok: false, reason}.
   */
  static async readMint(address) {
    let lastReason = "Solana RPC did not answer.";
    for (const url of SolanaChain.RPC_URLS) {
      try {
        const reply = await SolanaChain.call(url, "getAccountInfo", [address, { encoding: "jsonParsed", commitment: "confirmed" }]);
        return SolanaChain.parseMint(reply);
      } catch (error) {
        lastReason = String(error.message || error);
      }
    }
    return { ok: false, reason: lastReason };
  }

  static async call(url, method, params) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const body = await response.json();
    if (body.error) throw new Error(`Solana RPC: ${body.error.message || "error"}`);
    return body.result;
  }

  /**
   * Turn a getAccountInfo result into the mint facts SecondLook shows.
   *
   * :param result: The JSON-RPC result.
   * :return: The mint facts, or ok false when the account is not a token mint.
   */
  static parseMint(result) {
    const value = result?.value;
    if (!value) return { ok: false, reason: "No account with this address on Solana mainnet." };
    const parsed = value.data?.parsed;
    if (!parsed || parsed.type !== "mint") {
      return { ok: false, reason: "This address is not a token mint. Paste the token's mint address, not a wallet or pool." };
    }
    const info = parsed.info || {};
    return {
      ok: true,
      slot: result.context?.slot ?? null,
      program: value.owner === SolanaChain.TOKEN_2022_PROGRAM ? "Token-2022" : value.owner === SolanaChain.TOKEN_PROGRAM ? "SPL Token" : value.owner,
      decimals: info.decimals,
      supply: info.supply,
      mintAuthority: info.mintAuthority || null,
      freezeAuthority: info.freezeAuthority || null,
      extensions: SolanaChain.extensions(info.extensions),
    };
  }

  /**
   * Keep the Token-2022 extensions that change what a holder can do.
   *
   * :param list: The parsed extensions array, or undefined for classic SPL tokens.
   * :return: A list of {name, detail}.
   */
  static extensions(list) {
    if (!Array.isArray(list)) return [];
    return list.map((item) => ({ name: item.extension, detail: SolanaChain.extensionDetail(item) }));
  }

  static extensionDetail(item) {
    const state = item.state || {};
    if (item.extension === "transferFeeConfig") {
      const fee = state.newerTransferFee || state.olderTransferFee || {};
      return { feeBasisPoints: fee.transferFeeBasisPoints ?? null };
    }
    if (item.extension === "permanentDelegate") return { delegate: state.delegate ?? null };
    if (item.extension === "defaultAccountState") return { accountState: state.accountState ?? null };
    if (item.extension === "transferHook") return { programId: state.programId ?? null };
    if (item.extension === "pausableConfig") return { paused: state.paused ?? null };
    return {};
  }
}

/**
 * Checks one Solana token before a swap and explains the result as plain flags.
 *
 * Every figure keeps the link to the data behind it. SecondLook never says a token is
 * safe or tells anyone to buy or sell; it lists what the data shows.
 */
export class TokenApi {
  static NETWORK = "solana";
  static ADDRESS_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  static EXAMPLES = [
    { label: "BONK", address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
    { label: "JUP", address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
    { label: "USDC", address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
  ];

  /**
   * The limits behind each flag, shown on the page so anyone can check the rules.
   */
  static THRESHOLDS = {
    liquidityHighUsd: 10000,
    liquidityCautionUsd: 100000,
    poolAgeHighDays: 1,
    poolAgeCautionDays: 7,
    top10HighPercent: 80,
    top10CautionPercent: 50,
    sellerRatioCaution: 2,
  };

  /**
   * Check one token: market data, holder spread and the mint account on Solana.
   *
   * :param address: The token mint address.
   * :return: {ok, token, market, pool, holders, chain, flags, sources, checkedAt} or
   *   {ok: false, reason}.
   */
  static async check(address) {
    const mint = String(address || "").trim();
    if (!TokenApi.ADDRESS_PATTERN.test(mint)) {
      return { ok: false, reason: "A Solana token address has 32 to 44 letters and digits, such as DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263." };
    }
    const [market, info, chain, topHolders] = await Promise.all([
      TokenApi.tokenWithPools(mint),
      TokenApi.tokenInfo(mint),
      SolanaChain.readMint(mint),
      TokenApi.topHolders(mint),
    ]);
    if (!market.ok && !chain.ok) {
      return { ok: false, reason: chain.reason || market.reason };
    }
    return TokenApi.report(mint, market, info, chain, topHolders);
  }

  /**
   * Find Solana tokens by name or ticker, through the pools that trade them.
   *
   * Tokens listed on CoinGecko come first, then by liquidity across all their pools,
   * because copycat tokens often share a famous name or ticker.
   *
   * :param query: A name or ticker.
   * :return: {ok, query, candidates:[{name, symbol, address, liquidityUsd, listedOnCoinGecko,
   *   coingeckoId}], note} or {ok: false, reason}.
   */
  static async search(query) {
    const text = String(query || "").trim();
    if (text.length < 2 || text.length > 60) {
      return { ok: false, reason: "Give a token name or ticker of 2 to 60 characters." };
    }
    const pools = await TokenApi.getJson(`/search/pools?query=${encodeURIComponent(text)}&network=${TokenApi.NETWORK}&include=base_token,quote_token`);
    if (!pools.ok) return pools;
    const addresses = TokenApi.matchingTokens(pools.body, text);
    if (!addresses.length) return { ok: true, query: text, candidates: [], source: DataSource.describe(), note: "No Solana token with this name or ticker was found. Try the token's address." };
    const tokens = await TokenApi.getJson(`/networks/${TokenApi.NETWORK}/tokens/multi/${addresses.join(",")}`);
    if (!tokens.ok) return tokens;
    return {
      ok: true,
      query: text,
      candidates: TokenApi.candidates(tokens.body),
      source: DataSource.describe(),
      note: "Several tokens can share a name or ticker. Tokens listed on CoinGecko come first. Compare the address with the project's official site before you buy.",
    };
  }

  /**
   * The addresses of tokens in the search results whose name or symbol contains the query.
   */
  static matchingTokens(body, text) {
    const needle = text.toLowerCase();
    const found = [];
    for (const item of body.included || []) {
      const attrs = item.attributes || {};
      const name = String(attrs.name || "").toLowerCase();
      const symbol = String(attrs.symbol || "").toLowerCase();
      if (attrs.address && (name.includes(needle) || symbol.includes(needle)) && !found.includes(attrs.address)) {
        found.push(attrs.address);
      }
    }
    return found.slice(0, 20);
  }

  static candidates(body) {
    return (body.data || [])
      .map((item) => item.attributes || {})
      .map((attrs) => ({
        name: attrs.name,
        symbol: attrs.symbol,
        address: attrs.address,
        liquidityUsd: Math.round(TokenApi.number(attrs.total_reserve_in_usd) || 0),
        listedOnCoinGecko: Boolean(attrs.coingecko_coin_id),
        coingeckoId: attrs.coingecko_coin_id || null,
      }))
      .sort((a, b) => Number(b.listedOnCoinGecko) - Number(a.listedOnCoinGecko) || b.liquidityUsd - a.liquidityUsd)
      .slice(0, 8);
  }

  /**
   * Pick a token whose first pool opened minutes ago, to show what a brand-new token looks like.
   *
   * :return: {ok, address, symbol, poolCreatedAt} or {ok: false, reason}.
   */
  static async recentLaunch() {
    const reply = await TokenApi.getJson(`/networks/${TokenApi.NETWORK}/new_pools?include=base_token`);
    if (!reply.ok) return reply;
    const tokens = new Map((reply.body.included || []).map((item) => [item.id, item.attributes || {}]));
    for (const pool of reply.body.data || []) {
      const token = tokens.get(pool.relationships?.base_token?.data?.id);
      if (token?.address && (TokenApi.number(pool.attributes?.reserve_in_usd) || 0) >= 1000) {
        return { ok: true, address: token.address, symbol: token.symbol, poolCreatedAt: pool.attributes?.pool_created_at || null };
      }
    }
    return { ok: false, reason: "No new pool with at least $1,000 of liquidity right now. Try again in a minute." };
  }

  static async tokenWithPools(mint) {
    return TokenApi.getJson(`/networks/${TokenApi.NETWORK}/tokens/${mint}?include=top_pools`);
  }

  static async tokenInfo(mint) {
    return TokenApi.getJson(`/networks/${TokenApi.NETWORK}/tokens/${mint}/info`);
  }

  static async topHolders(mint) {
    if (DataSource.current().plan !== "pro") return { ok: false, reason: "Needs a paid CoinGecko plan." };
    return TokenApi.getJson(`/networks/${TokenApi.NETWORK}/tokens/${mint}/top_holders?holders=10`);
  }

  /**
   * GET a CoinGecko onchain path from the current source.
   *
   * :param path: The path after the onchain base, starting with "/".
   * :return: {ok, body} or {ok: false, reason, status}.
   */
  static async getJson(path) {
    const source = DataSource.current();
    const headers = { accept: "application/json" };
    if (source.header && source.key) headers[source.header] = source.key;
    try {
      const response = await fetch(source.base + path, { headers });
      if (response.status === 404) return { ok: false, status: 404, reason: "CoinGecko has no market data for this token on Solana." };
      if (response.status === 429) return { ok: false, status: 429, reason: "CoinGecko's rate limit was reached. Wait a minute, or add your own CoinGecko API key in Data settings." };
      if (response.status === 401 || response.status === 403) return { ok: false, status: response.status, reason: "CoinGecko refused the API key. Check the key and its plan in Data settings." };
      if (!response.ok) return { ok: false, status: response.status, reason: `CoinGecko answered ${response.status}.` };
      return { ok: true, body: await response.json() };
    } catch {
      return { ok: false, reason: "CoinGecko did not answer. This is usually its free rate limit: wait a minute, or add your own CoinGecko API key in Data settings." };
    }
  }

  /**
   * Combine the three readings into one report with flags and sources.
   */
  static report(mint, market, info, chain, topHolders) {
    const token = TokenApi.tokenFacts(mint, market, info, chain);
    const pools = market.ok ? (market.body.included || []).filter((item) => item.type === "pool") : [];
    const pool = TokenApi.poolFacts(pools);
    const holders = TokenApi.holderFacts(info, topHolders);
    const marketFacts = TokenApi.marketFacts(market, pools.length);
    if (marketFacts && marketFacts.liquidityUsd === null && pool) {
      // Very new tokens have no total yet; the deepest pool is the best lower bound.
      marketFacts.liquidityUsd = pool.liquidityUsd;
    }
    const report = {
      ok: true,
      checkedAt: new Date().toISOString(),
      token,
      market: marketFacts,
      pool,
      holders,
      chain: chain.ok ? chain : { ok: false, reason: chain.reason },
      marketDataError: market.ok ? null : market.reason,
      sources: TokenApi.sources(mint, pool),
      dataSource: DataSource.describe(),
      credit: "Data by Coingecko API",
    };
    report.flags = Flags.evaluate(report, info.ok ? info.body?.data?.attributes : null);
    report.summary = Flags.summary(report.flags);
    return report;
  }

  static tokenFacts(mint, market, info, chain) {
    const attrs = market.ok ? market.body.data?.attributes || {} : {};
    const meta = info.ok ? info.body.data?.attributes || {} : {};
    return {
      address: mint,
      name: attrs.name || meta.name || null,
      symbol: attrs.symbol || meta.symbol || null,
      image: meta.image_url || attrs.image_url || null,
      coingeckoId: meta.coingecko_coin_id || attrs.coingecko_coin_id || null,
      program: chain.ok ? chain.program : null,
      websites: Array.isArray(meta.websites) ? meta.websites.slice(0, 3) : [],
    };
  }

  static marketFacts(market, poolCount) {
    if (!market.ok) return null;
    const attrs = market.body.data?.attributes || {};
    return {
      priceUsd: TokenApi.number(attrs.price_usd),
      marketCapUsd: TokenApi.number(attrs.market_cap_usd),
      fdvUsd: TokenApi.number(attrs.fdv_usd),
      liquidityUsd: TokenApi.number(attrs.total_reserve_in_usd),
      volume24hUsd: TokenApi.number(attrs.volume_usd?.h24),
      topPoolsReturned: poolCount,
    };
  }

  /**
   * Facts about the token's pools: the deepest pool for trading figures, and the oldest
   * pool for how long the token has traded.
   *
   * :param pools: The top pools CoinGecko returned for the token.
   * :return: The pool facts, or null when there is no pool.
   */
  static poolFacts(pools) {
    if (!pools.length) return null;
    const reserve = (p) => TokenApi.number(p.attributes?.reserve_in_usd) || 0;
    const main = pools.reduce((best, p) => (reserve(p) > reserve(best) ? p : best), pools[0]);
    const created = pools.map((p) => p.attributes?.pool_created_at).filter(Boolean).map((d) => new Date(d).getTime());
    const oldest = created.length ? Math.min(...created) : null;
    const attrs = main.attributes || {};
    const tx = attrs.transactions?.h24 || {};
    return {
      name: attrs.name || null,
      address: attrs.address || null,
      dex: main.relationships?.dex?.data?.id || null,
      liquidityUsd: TokenApi.number(attrs.reserve_in_usd),
      oldestPoolCreatedAt: oldest ? new Date(oldest).toISOString() : null,
      ageDays: oldest ? Math.max(0, Math.floor((Date.now() - oldest) / 86400000)) : null,
      poolsCompared: pools.length,
      priceChange24hPercent: TokenApi.number(attrs.price_change_percentage?.h24),
      buys24h: tx.buys ?? null,
      sells24h: tx.sells ?? null,
      buyers24h: tx.buyers ?? null,
      sellers24h: tx.sellers ?? null,
    };
  }

  static holderFacts(info, topHolders) {
    const holders = info.ok ? info.body.data?.attributes?.holders : null;
    const list = topHolders.ok ? (topHolders.body.data?.attributes?.holders || []).slice(0, 10) : [];
    return {
      count: holders?.count ?? null,
      top10Percent: TokenApi.number(holders?.distribution_percentage?.top_10),
      lastUpdated: holders?.last_updated || null,
      topList: list.map((h) => ({ address: h.address, label: h.label || null, percent: TokenApi.number(h.percentage) })),
      note: "Top holders can include liquidity pools, exchanges and burn addresses.",
    };
  }

  static sources(mint, pool) {
    return {
      geckoterminal: `https://www.geckoterminal.com/solana/tokens/${mint}`,
      solscan: `https://solscan.io/token/${mint}`,
      explorer: `https://explorer.solana.com/address/${mint}`,
      pool: pool?.address ? `https://www.geckoterminal.com/solana/pools/${pool.address}` : null,
    };
  }

  static number(value) {
    if (value === null || value === undefined || value === "") return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
}

/**
 * Turns a report into plain flags. A flag states a fact and why it matters; it never
 * says whether to buy.
 */
export class Flags {
  static HIGH = "high";
  static CAUTION = "caution";
  static INFO = "info";

  /**
   * List the flags for a report, most serious first.
   *
   * :param report: The report from TokenApi.report.
   * :param infoAttrs: CoinGecko token info attributes, or null.
   * :return: A list of {id, level, title, detail, source}.
   */
  static evaluate(report, infoAttrs) {
    const flags = [
      ...Flags.authorityFlags(report.chain),
      ...Flags.extensionFlags(report.chain),
      ...Flags.listingFlags(report.token),
      ...Flags.liquidityFlags(report),
      ...Flags.poolFlags(report.pool, report.token),
      ...Flags.holderFlags(report.holders),
      ...Flags.coingeckoFlags(infoAttrs),
    ];
    const order = { high: 0, caution: 1, info: 2 };
    return flags.sort((a, b) => order[a.level] - order[b.level]);
  }

  static authorityFlags(chain) {
    if (!chain.ok) {
      return [Flags.make("chain_unread", Flags.CAUTION, "Mint account not read", `SecondLook could not read the mint account on Solana: ${chain.reason}`, "solana")];
    }
    const flags = [];
    if (chain.mintAuthority) {
      flags.push(Flags.make("mint_authority", Flags.HIGH, "New tokens can still be created", `The mint authority ${Flags.short(chain.mintAuthority)} can increase the supply at any time, which can dilute holders.`, "solana"));
    } else {
      flags.push(Flags.make("mint_fixed", Flags.INFO, "Supply is fixed", "The mint authority is revoked on Solana, so no one can create more tokens.", "solana"));
    }
    if (chain.freezeAuthority) {
      flags.push(Flags.make("freeze_authority", Flags.HIGH, "Holdings can be frozen", `The freeze authority ${Flags.short(chain.freezeAuthority)} can freeze any holder's tokens. Regulated stablecoins such as USDC keep this on purpose; for most other tokens it is a warning sign.`, "solana"));
    }
    return flags;
  }

  static extensionFlags(chain) {
    if (!chain.ok) return [];
    const flags = [];
    for (const ext of chain.extensions) {
      if (ext.name === "permanentDelegate") flags.push(Flags.make("permanent_delegate", Flags.HIGH, "Someone can move your tokens", `A permanent delegate ${Flags.short(ext.detail.delegate || "")} can transfer or burn tokens from any holder's account.`, "solana"));
      if (ext.name === "transferFeeConfig" && ext.detail.feeBasisPoints) flags.push(Flags.make("transfer_fee", Flags.CAUTION, "Every transfer pays a fee", `Each transfer is charged ${(ext.detail.feeBasisPoints / 100).toFixed(2)}% by the token itself, on top of swap fees.`, "solana"));
      if (ext.name === "transferHook" && ext.detail.programId) flags.push(Flags.make("transfer_hook", Flags.CAUTION, "Transfers run extra code", `Every transfer calls program ${Flags.short(ext.detail.programId)}, which can add rules or block transfers.`, "solana"));
      if (ext.name === "defaultAccountState" && ext.detail.accountState === "frozen") flags.push(Flags.make("default_frozen", Flags.HIGH, "New holders start frozen", "New token accounts start frozen until the issuer unfreezes them.", "solana"));
      if (ext.name === "pausableConfig") flags.push(Flags.make("pausable", Flags.HIGH, "Transfers can be paused", `The issuer can pause all transfers${ext.detail.paused ? ", and they are paused now" : ""}.`, "solana"));
    }
    return flags;
  }

  static liquidityFlags(report) {
    const t = TokenApi.THRESHOLDS;
    if (!report.market) {
      return [Flags.make("no_market", Flags.HIGH, "No market data", `${report.marketDataError || "CoinGecko has no market data for this token."} You may not be able to sell it.`, "coingecko")];
    }
    const liquidity = report.market.liquidityUsd;
    if (!report.pool) return [Flags.make("no_pool", Flags.HIGH, "No trading pool found", "CoinGecko lists no DEX pool for this token, so it may not be possible to sell it.", "coingecko")];
    if (liquidity === null) return [];
    if (liquidity < t.liquidityHighUsd) return [Flags.make("liquidity_low", Flags.HIGH, "Very little liquidity", `Pools hold about ${Flags.usd(liquidity)}. Even a small sale can move the price a lot.`, "coingecko")];
    if (liquidity < t.liquidityCautionUsd) return [Flags.make("liquidity_thin", Flags.CAUTION, "Thin liquidity", `Pools hold about ${Flags.usd(liquidity)}. Larger trades can move the price.`, "coingecko")];
    return [Flags.make("liquidity_ok", Flags.INFO, "Liquidity", `Pools hold about ${Flags.usd(liquidity)}.`, "coingecko")];
  }

  static listingFlags(token) {
    if (token.coingeckoId) {
      return [Flags.make("listed", Flags.INFO, "Listed on CoinGecko", `CoinGecko tracks this token as "${token.coingeckoId}". A listing is not a safety check, but copycat tokens usually have none.`, "coingecko")];
    }
    return [Flags.make("not_listed", Flags.CAUTION, "Not listed on CoinGecko", "CoinGecko does not track this token as a coin yet. That is normal for very new tokens, and also for most copycats and scams.", "coingecko")];
  }

  /**
   * Flags from the token's pools. The age check applies only to tokens CoinGecko does not
   * list: for listed tokens the top pools are the most active ones, not the oldest.
   */
  static poolFlags(pool, token) {
    if (!pool) return [];
    const t = TokenApi.THRESHOLDS;
    const flags = [];
    if (token.coingeckoId) {
      // Listed tokens have a trading history; their newest busy pools say nothing about age.
    } else if (pool.ageDays !== null && pool.ageDays < t.poolAgeHighDays) flags.push(Flags.make("pool_new", Flags.HIGH, "Trading started less than a day ago", "Even the oldest of its top pools was created in the last 24 hours. Brand-new tokens are where most rug pulls happen.", "coingecko"));
    else if (pool.ageDays !== null && pool.ageDays < t.poolAgeCautionDays) flags.push(Flags.make("pool_young", Flags.CAUTION, "Trading started less than a week ago", `The oldest of its top pools is ${pool.ageDays} days old.`, "coingecko"));
    if (pool.buyers24h && pool.sellers24h && pool.sellers24h >= t.sellerRatioCaution * pool.buyers24h) {
      flags.push(Flags.make("selling_pressure", Flags.CAUTION, "More sellers than buyers", `In the last 24 hours ${pool.sellers24h} wallets sold and ${pool.buyers24h} bought in its deepest pool.`, "coingecko"));
    }
    return flags;
  }

  static holderFlags(holders) {
    const t = TokenApi.THRESHOLDS;
    const top = holders.top10Percent;
    if (top === null) return [];
    if (top >= t.top10HighPercent) return [Flags.make("holders_concentrated", Flags.HIGH, "A few wallets hold most tokens", `The top 10 holders own ${top.toFixed(1)}% of the supply. ${holders.note}`, "coingecko")];
    if (top >= t.top10CautionPercent) return [Flags.make("holders_heavy", Flags.CAUTION, "Top holders own over half", `The top 10 holders own ${top.toFixed(1)}% of the supply. ${holders.note}`, "coingecko")];
    return [Flags.make("holders_spread", Flags.INFO, "Holder spread", `The top 10 holders own ${top.toFixed(1)}% of the supply${holders.count ? `, across ${holders.count.toLocaleString("en-US")} holders` : ""}.`, "coingecko")];
  }

  static coingeckoFlags(attrs) {
    if (!attrs) return [];
    const flags = [];
    if (attrs.is_honeypot === "yes" || attrs.is_honeypot === true) {
      flags.push(Flags.make("honeypot", Flags.HIGH, "Marked as a possible honeypot", "CoinGecko's token security data marks this token as a possible honeypot: buyers may be unable to sell.", "coingecko"));
    }
    const devShare = TokenApi.number(attrs.developer_holding_percentage);
    if (devShare !== null && devShare >= 10) {
      flags.push(Flags.make("developer_share", Flags.CAUTION, "Creator holds a large share", `The developer address holds ${devShare.toFixed(1)}% of the supply.`, "coingecko"));
    }
    return flags;
  }

  /**
   * One plain sentence that counts the flags.
   */
  static summary(flags) {
    const high = flags.filter((f) => f.level === Flags.HIGH).length;
    const caution = flags.filter((f) => f.level === Flags.CAUTION).length;
    if (!high && !caution) return "No warning signs in the data SecondLook checks. That does not make a token safe: it only means these checks found nothing.";
    const parts = [];
    if (high) parts.push(`${high} serious warning${high > 1 ? "s" : ""}`);
    if (caution) parts.push(`${caution} point${caution > 1 ? "s" : ""} to watch`);
    return `${parts.join(" and ")}. Read each one before you swap.`;
  }

  static make(id, level, title, detail, source) {
    return { id, level, title, detail, source };
  }

  static short(address) {
    const text = String(address || "");
    return text.length > 12 ? `${text.slice(0, 4)}…${text.slice(-4)}` : text;
  }

  static usd(value) {
    if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
    if (value >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
    if (value >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
    return `$${Math.round(value)}`;
  }
}

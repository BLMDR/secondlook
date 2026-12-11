// The reads SecondLook shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant,
// such as a wallet's, calls SecondLook, the bridge loads this module in a hidden frame on
// SecondLook's origin. It imports only the data modules: no page code, and nothing that
// belongs to one visitor, such as recent checks.
import { TokenApi } from "../js/token-api.js";
import { SiteFacts } from "../js/site-facts.js";

/**
 * Shares SecondLook's public reads with every agent site.
 *
 * Every read returns only public market and chain data, so each is open to every site.
 */
class BridgeActions {
  static EVERY_SITE = ["*"];
  static ADDRESS = {
    type: "string",
    minLength: 32,
    maxLength: 44,
    description: "A Solana token mint address.",
  };

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.pageStateAction());
    actions.register(BridgeActions.checkAction());
    actions.register(BridgeActions.searchAction());
  }

  static pageStateAction() {
    return {
      name: "get_page_state",
      description: "Read what SecondLook is, its data sources, the flag rules and what it cannot do, with the site's link. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => ({ today: new Date().toISOString().slice(0, 10), facts: SiteFacts.facts() }),
    };
  }

  static checkAction() {
    return {
      name: "check_token",
      description: "Check one Solana token before a swap. Returns flags (warning, watch, OK) with plain explanations, price, liquidity, whether CoinGecko lists it, the age of its oldest top pool, 24h buyers and sellers in its deepest pool, holder concentration, and the mint and freeze authority read from Solana, each with a source link. Changes nothing. Information, not financial advice.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", additionalProperties: false, required: ["address"], properties: { address: BridgeActions.ADDRESS } },
      execute: async (args) => {
        const report = await TokenApi.check(args.address);
        return report.ok ? BridgeActions.shareable(report) : report;
      },
    };
  }

  static searchAction() {
    return {
      name: "search_tokens",
      description: "Find Solana tokens by name or ticker. Returns candidates with address, liquidity across all pools and whether CoinGecko lists them (listed ones first). Several tokens can share a ticker. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: { query: { type: "string", minLength: 2, maxLength: 60, description: "A token name or ticker." } },
      },
      execute: (args) => TokenApi.search(args.query),
    };
  }

  /**
   * The report without the image URL and with the site link, for another site's agent.
   */
  static shareable(report) {
    const { image, ...token } = report.token;
    return { ...report, token, checkedBy: SiteFacts.SITE_URL };
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;

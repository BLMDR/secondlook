// Registers SecondLook's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps a method on App.page, the page object js/app.js exports, so the
// assistant and the page's own buttons share one set of rules. All actions only read
// public data; none touches a wallet or money.
import { App } from "./js/app.js";

/**
 * Describes the SecondLook page's operations as actions the agents can call.
 *
 * Operations refuse bad input by returning {ok: false, reason} and change nothing then.
 */
class SiteActions {
  static ADDRESS = {
    type: "string",
    minLength: 32,
    maxLength: 44,
    description: "A Solana token mint address, such as DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263.",
  };

  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.pageStateAction());
    actions.register(SiteActions.checkAction());
    actions.register(SiteActions.searchAction());
    actions.register(SiteActions.compareAction());
  }

  static pageStateAction() {
    return {
      name: "get_page_state",
      description: "Read what SecondLook is, its data sources, the flag rules, what it cannot do, the report open on the page, token candidates, a comparison and the visitor's recent checks. Changes nothing. Call it before answering about the site or about 'this token' on the page.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }

  static checkAction() {
    return {
      name: "check_token",
      description: "Check one Solana token by its mint address and show the report on the page: flags (warning, watch, OK) with plain explanations, price, liquidity, whether CoinGecko lists it, the age of its oldest top pool, 24h buyers and sellers in its deepest pool, holder count and top 10 share, and the mint and freeze authority read from Solana. Every figure has a source link. Returns ok false with a reason when the address is wrong or unknown.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, required: ["address"], properties: { address: SiteActions.ADDRESS } },
      execute: (args) => App.page.check(args.address),
    };
  }

  static searchAction() {
    return {
      name: "search_tokens",
      description: "Find Solana tokens by name or ticker and show the candidates on the page, with address, liquidity across all pools and whether CoinGecko lists them (listed ones first). Use it when the visitor gives a name instead of an address. Several tokens can share a ticker, and copycats are common.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: { query: { type: "string", minLength: 2, maxLength: 60, description: "A token name or ticker, such as BONK." } },
      },
      execute: (args) => App.page.search(args.query),
    };
  }

  static compareAction() {
    return {
      name: "compare_tokens",
      description: "Check two or three Solana tokens and show them side by side on the page: warnings, points to watch, liquidity, pool age, top 10 share, mint and freeze authority. Returns a short report for each.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["addresses"],
        properties: { addresses: { type: "array", minItems: 2, maxItems: 3, items: SiteActions.ADDRESS, description: "Two or three token mint addresses." } },
      },
      execute: (args) => App.page.compare(args.addresses),
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;

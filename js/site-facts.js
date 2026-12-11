// What SecondLook is and is not. The page's assistant and other agent sites read the same
// facts, so every answer about the site comes from one place.
import { DataSource, TokenApi } from "./token-api.js";

export class SiteFacts {
  static SITE_URL = "https://blmdr.github.io/secondlook/";

  /**
   * The site's public facts.
   *
   * :return: A plain object the assistant can quote.
   */
  static facts() {
    return {
      about: "SecondLook checks a Solana token before you swap: liquidity, pool age, buyers and sellers, holder concentration, and the mint and freeze authority read straight from Solana. It explains each warning in plain words and links every number to its data.",
      dataSources: [
        `Market and holder data: ${DataSource.describe()}. Data by Coingecko API.`,
        "Mint account: read from Solana mainnet over JSON-RPC (getAccountInfo).",
      ],
      notFinancialAdvice: "SecondLook gives information, not financial advice. It never says a token is safe and never tells anyone to buy, sell or hold.",
      privacy: "No account, no wallet connection and no server. Recent checks and an optional CoinGecko API key stay in this browser.",
      cannotDo: [
        "connect a wallet, sign or send transactions, or swap",
        "say whether a token will go up or down",
        "guarantee a token is safe: the checks can miss scams",
        "check tokens on chains other than Solana",
      ],
      flagRules: TokenApi.THRESHOLDS,
      examples: TokenApi.EXAMPLES,
      siteLink: SiteFacts.SITE_URL,
      builtBy: "Built for the CoinGecko x Superteam Long Tail hackathon and the Open Agentic Web Challenge by Serhii Horbachov, with AI assistance.",
    };
  }
}

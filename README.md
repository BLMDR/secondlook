# SecondLook — check a Solana token before you swap

**Live:** https://blmdr.github.io/secondlook/

SecondLook takes a second look at any Solana token before you buy it. Paste an address or
a name and it tells you, in plain words, what could hurt you:

- **Supply that can still grow** and **holdings that can be frozen**: the mint and freeze
  authority, read straight from the token's mint account on Solana mainnet.
- **Token-2022 traps**: a permanent delegate that can move your tokens, transfer fees,
  transfer hooks, pausable transfers, accounts frozen by default.
- **Thin liquidity**, **trading that started yesterday**, **more sellers than buyers** in the last 24 hours.
- **Copycats**: when you search by name, tokens listed on CoinGecko come first, and each result says whether CoinGecko lists it.
- **A few wallets holding most of the supply**, and CoinGecko's honeypot and creator-share data.

Every number links to the data behind it. The rules behind each flag are public on the
page. SecondLook never says a token is safe and never tells anyone to buy or sell.

**Data by Coingecko API.**

## Ask in any language, or let other agents ask

SecondLook is an **open agentic website**. Its assistant answers in the visitor's language
("¿Es arriesgado comprar BONK?", "Перевір цей токен"), checks tokens, finds them by ticker
and compares two or three side by side. The same checks are shared through an action
bridge, so a wallet's or a trading site's assistant can call `check_token` before its
user swaps.

| Open agentic web element | Where |
| --- | --- |
| Public agent network | [`second_look.network.json`](second_look.network.json), from [`second_look.hocon`](second_look.hocon) |
| Runtime in the browser | [`runtime/`](runtime/) (agentify-website runtime, unchanged) |
| Visitor-chosen LLM and key | **⚙ AI model settings** under the chat (hosted Otari by default) |
| Page actions | [`site-actions.js`](site-actions.js): `get_page_state`, `check_token`, `search_tokens`, `compare_tokens` (all read-only) |
| Shared with other agent sites | [`bridge/bridge-actions.js`](bridge/bridge-actions.js): `get_page_state`, `check_token`, `search_tokens`, open to every site |
| Discovery | [`.well-known/nsdeploy.json`](.well-known/nsdeploy.json), [`agent-mcp.json`](agent-mcp.json) |

## How it uses CoinGecko API

| Data | Endpoint (onchain) |
| --- | --- |
| Price, market cap, FDV, liquidity, 24h volume, top pools with age, buyers and sellers | `/networks/solana/tokens/{address}?include=top_pools` |
| Holder count, top 10 share, honeypot flag, creator share, image | `/networks/solana/tokens/{address}/info` |
| Top 10 holder list (paid plans) | `/networks/solana/tokens/{address}/top_holders` |
| Find a token by name or ticker; listed tokens first | `/search/pools?network=solana&include=base_token,quote_token`, then `/networks/solana/tokens/multi/{addresses}` |
| Show a token launched in the last hour | `/networks/solana/new_pools?include=base_token` |

Without a key, SecondLook calls CoinGecko's public onchain API (GeckoTerminal). A visitor
can add their own CoinGecko API key in **Data settings**; it is saved only in their
browser and sent only to CoinGecko. No key is in this repository.

## How it uses Solana

For every check, SecondLook reads the token's mint account from Solana mainnet over
JSON-RPC (`getAccountInfo`, `jsonParsed`). It takes the mint authority, freeze authority,
token program and Token-2022 extensions from the chain itself, not from a third party,
and shows the slot it read. All logic lives in [`js/token-api.js`](js/token-api.js).

## Run it locally

```shell
node <agentic-web>/skills/agentify-website/scripts/serve_site.mjs . --port 8080
```

Open http://localhost:8080. The checks work without any key; the chat needs an LLM key in
**⚙ AI model settings**.

## Limits

- Static hosting, no server. GitHub Pages cannot set the Content-Security-Policy header
  the runtime recommends for `runtime/sandbox-worker.js`.
- Top holders can include pools, exchanges and burn addresses.
- The checks can miss scams. Information, not financial advice.

## Credits

Built by Serhii Horbachov with AI assistance (Claude), for the CoinGecko × Superteam Long
Tail hackathon and the Open Agentic Web Challenge. Market data: CoinGecko API and
GeckoTerminal. Chain data: Solana mainnet via a public RPC. The browser runtime in
`runtime/` comes from the agentic-web repository and keeps its own license
(`runtime/LICENSE.txt`). SecondLook is not affiliated with CoinGecko, the Solana
Foundation or any token.

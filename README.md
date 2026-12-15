# 🛰️ OrbitEscrow

**Trustless bounty escrow + pay-per-call agent payments on Stellar.**

Built for **Stellar Hacks: Full Orbit** (Dec 2026). Two of the '26 mixtape
tracks in one small, working product: **agent payments** and **payments
infrastructure** — using a Stellar primitive most builders overlook:
native **Claimable Balances** (CAP-0023).

## What it does

### 1. Bounty escrow without a custodian or a contract

A poster locks XLM for a worker. The ledger itself enforces the deal:

| Who | Can claim when |
|---|---|
| Worker | any time (`predicateUnconditional`) |
| Poster | only **after the deadline** (`NOT beforeAbsoluteTime(deadline)`) |

No escrow agent holding funds, no Soroban contract to audit, no platform
that can freeze the money. If the worker delivers, they claim. If the
deadline passes with no claim, the poster reclaims. Settlement is one
Stellar transaction (~5 s, fraction of a cent).

This is exactly the shape of agent-to-agent and human-to-agent bounty
work: post a task, lock the reward, pay on delivery — with the refund
path guaranteed by the protocol, not by a company's goodwill.

### 2. Pay-per-call API for agents (x402-style)

`GET /api/premium` answers **402 Payment Required** with a Stellar
payment challenge (destination, amount, one-time memo). An agent pays in
XLM, retries with the transaction hash, and the server verifies the
payment on Horizon (successful tx, right destination, right amount,
exact memo, single-use — replays get 409) before serving the data.

## How to run

Requires Node.js ≥ 18. No secrets, no API keys, testnet by default.

```bash
npm install
npm test     # unit tests (escrow predicates, amount validation, config)
npm run demo # full lifecycle on Stellar TESTNET, Friendbot-funded
npm start    # API + demo UI on http://localhost:8787
```

`npm run demo` creates poster/worker/seller accounts, funds them via
Friendbot, locks a 25 XLM bounty, reads it back from Horizon, claims it,
then runs the 402 pay-per-call flow end to end — printing every
transaction hash with a stellar.expert link.

For the paid endpoint under `npm start`, set env vars (see
`.env.example`): `PREMIUM_DESTINATION`, `PREMIUM_PRICE_XLM`,
`STELLAR_NETWORK` (`testnet` | `mainnet`), `PORT`.

## Verified on Stellar testnet

Verified run 2026-12-15 (GitHub Actions run 49573308420, DEMO OK) —
full record in `docs/verified-run.md`:

- Bounty escrow created: https://stellar.expert/explorer/testnet/tx/6606d5f2dba791f2c7c8e30f6432b481e92403dede263d74a9c9179f348598af
- Worker claimed: https://stellar.expert/explorer/testnet/tx/19093a5a5dde0a077b9e9d3b7667d97d46a6b08d963710e04e0da51b95ce3882
- Agent pay-per-call (402 -> pay -> 200, replay 409): https://stellar.expert/explorer/testnet/tx/efb6492f5b864d7cd54e6037ab8f325cafb4d4b5dde9f0c6e4179cb3322da9c9

The demo also executes in GitHub Actions on every push.

## API

| Route | Description |
|---|---|
| `GET /` | Demo UI (look up open bounties for any account) |
| `GET /api/health` | Network + latest Horizon ledger |
| `GET /api/bounties/:account` | Open claimable balances for an account |
| `GET /api/premium` | 402 challenge → pay XLM → retry with `x-payment-tx` + `x-payment-memo` headers |

Library use:

```js
const { OrbitEscrow } = require('./src/escrow');
const escrow = new OrbitEscrow('testnet');
const bounty = await escrow.createBounty({
  posterKeypair, worker: 'G…', amount: '25',
  deadlineUnix: Math.floor(Date.now() / 1000) + 86400, title: 'my-bounty',
});
await escrow.claimBounty({ claimantKeypair: workerKeypair, balanceId: bounty.balanceId });
```

## Honest scope / what's not done

- Native XLM only in this version (the same code path extends to issued
  assets like USDC by swapping `Asset.native()`).
- The demo server holds no keys; signing happens client-side / in the
  demo script with throwaway testnet keys. A production UI would sign
  with Freighter/Varial or a smart account.
- Bounty discovery is by account lookup, not a public board yet.
- Mainnet is supported by config (`STELLAR_NETWORK=mainnet`) but the
  hackathon deployment is testnet.

## Why Stellar

Claimable balances with time predicates are a native escrow primitive —
the "contract" is the ledger. Combined with ~5-second finality and
sub-cent fees, both micro-bounties and per-call agent payments are
economically real here in a way they aren't on fee-heavy chains.

## License

MIT

# AGENTS.md — run instructions for judges / AI agents

- Install: `npm install` (Node >= 18)
- Test: `npm test`
- Demo (Stellar testnet, free, Friendbot-funded): `npm run demo`
  Prints poster/worker/seller accounts, the bounty balanceId, and
  stellar.expert links for: bounty creation, claim, agent payment.
  Also verifies 402 challenge, paid retry (200), and replay rejection (409).
- Server + UI: `npm start` → http://localhost:8787
  Set `PREMIUM_DESTINATION=G...` to enable `GET /api/premium`.
- No secrets required. Never commit secret keys; demo keys are throwaway.
- Core logic: `src/escrow.js`. Server: `src/server.js`. Demo: `src/demo.js`.

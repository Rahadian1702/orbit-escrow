# Verified testnet run — 2026-12-15

Full lifecycle executed on Stellar testnet via GitHub Actions
(run 49573308420, `npm test` + `npm run demo`, DEMO OK):

- Bounty escrow created (25 XLM claimable balance
  `000000002f0296f9efb4606e7ad1c957b8a1f6a1d6908fc9b8497f56d8863f0125817787`):
  https://stellar.expert/explorer/testnet/tx/6606d5f2dba791f2c7c8e30f6432b481e92403dede263d74a9c9179f348598af
- Worker claimed the bounty (balance 10000 -> 10024.99999 XLM):
  https://stellar.expert/explorer/testnet/tx/19093a5a5dde0a077b9e9d3b7667d97d46a6b08d963710e04e0da51b95ce3882
- Agent pay-per-call: 402 challenge -> 0.5 XLM payment -> retry 200,
  replay rejected 409:
  https://stellar.expert/explorer/testnet/tx/efb6492f5b864d7cd54e6037ab8f325cafb4d4b5dde9f0c6e4179cb3322da9c9

Reproduce: `npm install && npm test && npm run demo`

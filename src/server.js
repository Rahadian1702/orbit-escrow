'use strict';
/**
 * OrbitEscrow HTTP API + demo UI (no framework, Node built-ins only).
 *
 *   GET  /                      demo UI
 *   GET  /api/health            network + Horizon reachability
 *   GET  /api/bounties/:account open claimable balances for an account
 *   GET  /api/premium           x402-style paid endpoint:
 *                               402 + payment challenge until a valid
 *                               on-chain payment proof is presented via
 *                               the `x-payment-tx` header.
 *
 * Env: PORT (default 8787), STELLAR_NETWORK (testnet|mainnet),
 *      PREMIUM_DESTINATION (account that receives agent payments),
 *      PREMIUM_PRICE_XLM (default 0.5)
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { OrbitEscrow } = require('./escrow');

const PORT = Number(process.env.PORT || 8787);
const escrow = new OrbitEscrow(process.env.STELLAR_NETWORK || 'testnet');
const PREMIUM_DESTINATION = process.env.PREMIUM_DESTINATION || '';
const PREMIUM_PRICE_XLM = process.env.PREMIUM_PRICE_XLM || '0.5';

// One memo per challenge, single-use: replaying a tx hash is rejected.
const challenges = new Map(); // memo -> { createdAt, usedByTx }

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body, null, 2));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname === '/') {
      const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    if (url.pathname === '/api/health') {
      const root = await fetch(escrow.config.horizonUrl).then((r) => r.json());
      return sendJson(res, 200, {
        ok: true, network: escrow.network,
        horizon: escrow.config.horizonUrl,
        latestLedger: root.history_latest_ledger,
      });
    }
    const bountyMatch = url.pathname.match(/^\/api\/bounties\/([A-Z2-7]{56})$/);
    if (bountyMatch) {
      return sendJson(res, 200, { account: bountyMatch[1], bounties: await escrow.listBountiesFor(bountyMatch[1]) });
    }
    if (url.pathname === '/api/premium') {
      if (!PREMIUM_DESTINATION) {
        return sendJson(res, 503, { error: 'PREMIUM_DESTINATION env not set' });
      }
      const proofTx = req.headers['x-payment-tx'];
      const memo = req.headers['x-payment-memo'];
      if (!proofTx || !memo) {
        const challengeMemo = `orbit402:${crypto.randomBytes(6).toString('hex')}`;
        challenges.set(challengeMemo, { createdAt: Date.now(), usedByTx: null });
        return sendJson(res, 402, {
          error: 'payment required',
          accepts: [{
            scheme: 'stellar-xlm', network: escrow.network,
            destination: PREMIUM_DESTINATION, amount: PREMIUM_PRICE_XLM, asset: 'XLM',
            memo: challengeMemo,
            how: 'Pay amount XLM to destination with this exact memo, then retry with headers x-payment-tx: <hash> and x-payment-memo: <memo>.',
          }],
        });
      }
      const challenge = challenges.get(memo);
      if (!challenge) return sendJson(res, 400, { error: 'unknown or expired payment memo' });
      if (challenge.usedByTx) return sendJson(res, 409, { error: 'payment already redeemed', tx: challenge.usedByTx });
      const verdict = await escrow.verifyPayment({
        hash: proofTx, destination: PREMIUM_DESTINATION, amount: PREMIUM_PRICE_XLM, memo,
      });
      if (!verdict.ok) return sendJson(res, 402, { error: 'payment not verified', reason: verdict.reason });
      challenge.usedByTx = proofTx;
      return sendJson(res, 200, {
        data: 'Premium agent insight: escrow + pay-per-call, settled on Stellar in ~5s for a fraction of a cent.',
        paidBy: verdict.from, amountXlm: verdict.amount, tx: proofTx,
      });
    }
    return sendJson(res, 404, { error: 'not found' });
  } catch (err) {
    return sendJson(res, 500, { error: String(err.message || err) });
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`OrbitEscrow on http://localhost:${PORT} (${escrow.network})`));
}
module.exports = server;

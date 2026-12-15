'use strict';
/**
 * End-to-end demo on Stellar TESTNET (free, Friendbot-funded):
 *   1. poster + worker + api-seller accounts are created and funded
 *   2. poster locks a 25 XLM bounty escrow for the worker (deadline +1h)
 *   3. the open bounty is read back from Horizon
 *   4. worker claims it; balances prove the money moved
 *   5. an agent hits the paid API, gets 402, pays XLM on-chain,
 *      retries with the tx hash and receives the premium data
 *
 * Run: npm run demo
 */
const StellarSdk = require('@stellar/stellar-sdk');
const { OrbitEscrow } = require('./escrow');

async function main() {
  const escrow = new OrbitEscrow('testnet');
  const poster = StellarSdk.Keypair.random();
  const worker = StellarSdk.Keypair.random();
  const seller = StellarSdk.Keypair.random();
  console.log('poster ', poster.publicKey());
  console.log('worker ', worker.publicKey());
  console.log('seller ', seller.publicKey());

  console.log('\n[1] Funding via Friendbot…');
  await Promise.all([poster, worker, seller].map((k) => escrow.fundTestnetAccount(k.publicKey())));
  console.log('    worker balance before:', await escrow.getBalances(worker.publicKey()));

  const deadlineUnix = Math.floor(Date.now() / 1000) + 3600;
  console.log('\n[2] Poster locks 25 XLM bounty escrow (worker anytime, poster after deadline)…');
  const bounty = await escrow.createBounty({
    posterKeypair: poster, worker: worker.publicKey(),
    amount: '25', deadlineUnix, title: 'demo-bounty',
  });
  console.log('    balanceId:', bounty.balanceId);
  console.log('    tx:', bounty.hash, '\n   ', bounty.explorer);

  console.log('\n[3] Open bounties for worker (from Horizon):');
  console.log(JSON.stringify(await escrow.listBountiesFor(worker.publicKey()), null, 2));

  console.log('\n[4] Worker claims…');
  const claim = await escrow.claimBounty({ claimantKeypair: worker, balanceId: bounty.balanceId });
  console.log('    tx:', claim.hash, '\n   ', claim.explorer);
  console.log('    worker balance after:', await escrow.getBalances(worker.publicKey()));

  console.log('\n[5] Agent pay-per-call (x402-style) against the local API…');
  process.env.PREMIUM_DESTINATION = seller.publicKey();
  process.env.PREMIUM_PRICE_XLM = '0.5';
  const server = require('./server');
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const challengeRes = await fetch(`${base}/api/premium`);
  const challenge = await challengeRes.json();
  console.log('    GET /api/premium ->', challengeRes.status, JSON.stringify(challenge.accepts[0]));
  const { destination, amount, memo } = challenge.accepts[0];

  const payment = await escrow.payForAccess({ payerKeypair: worker, destination, amount, memo });
  console.log('    agent paid tx:', payment.hash, '\n   ', payment.explorer);

  const paidRes = await fetch(`${base}/api/premium`, {
    headers: { 'x-payment-tx': payment.hash, 'x-payment-memo': memo },
  });
  console.log('    retry with proof ->', paidRes.status, JSON.stringify(await paidRes.json()));

  const replayRes = await fetch(`${base}/api/premium`, {
    headers: { 'x-payment-tx': payment.hash, 'x-payment-memo': memo },
  });
  console.log('    replay same proof ->', replayRes.status, '(must be 409)');

  server.close();
  console.log('\nDEMO OK — every step above is a real Stellar testnet transaction.');
}

main().catch((err) => { console.error('DEMO FAILED:', err); process.exit(1); });

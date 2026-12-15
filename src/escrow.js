'use strict';
/**
 * OrbitEscrow core — trustless bounty escrow on Stellar using native
 * Claimable Balances (CAP-0023). No smart contract, no custodian:
 *
 *   - The worker (claimant) can claim the locked XLM at any time.
 *   - The poster can only reclaim after the deadline
 *     (predicate: NOT beforeAbsoluteTime(deadline)).
 *
 * The ledger itself enforces the escrow rules; this module only builds,
 * signs and submits the transactions and reads state back from Horizon.
 */
const StellarSdk = require('@stellar/stellar-sdk');

const TESTNET = {
  horizonUrl: 'https://horizon-testnet.stellar.org',
  networkPassphrase: StellarSdk.Networks.TESTNET,
  friendbotUrl: 'https://friendbot.stellar.org',
  explorerTx: (hash) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
  explorerAccount: (id) => `https://stellar.expert/explorer/testnet/account/${id}`,
};

const MAINNET = {
  horizonUrl: 'https://horizon.stellar.org',
  networkPassphrase: StellarSdk.Networks.PUBLIC,
  friendbotUrl: null,
  explorerTx: (hash) => `https://stellar.expert/explorer/public/tx/${hash}`,
  explorerAccount: (id) => `https://stellar.expert/explorer/public/account/${id}`,
};

function configFor(network = 'testnet') {
  if (network === 'testnet') return TESTNET;
  if (network === 'mainnet' || network === 'public') return MAINNET;
  throw new Error(`unknown network: ${network} (expected "testnet" or "mainnet")`);
}

/** Validate a decimal XLM amount string (max 7 decimal places, > 0). */
function assertValidAmount(amount) {
  if (typeof amount !== 'string' || !/^\d+(\.\d{1,7})?$/.test(amount)) {
    throw new Error(`invalid amount "${amount}": expected a decimal string with up to 7 places`);
  }
  if (Number(amount) <= 0) throw new Error('amount must be greater than 0');
  return amount;
}

function assertValidAccountId(id, label = 'account') {
  if (!StellarSdk.StrKey.isValidEd25519PublicKey(id || '')) {
    throw new Error(`invalid ${label} account id: ${id}`);
  }
  return id;
}

/**
 * Build the two claimants that encode the escrow:
 * worker unconditional, poster only after `deadlineUnix`.
 */
function escrowClaimants({ worker, poster, deadlineUnix }) {
  assertValidAccountId(worker, 'worker');
  assertValidAccountId(poster, 'poster');
  if (!Number.isInteger(deadlineUnix) || deadlineUnix <= 0) {
    throw new Error('deadlineUnix must be a positive integer (seconds)');
  }
  return [
    new StellarSdk.Claimant(worker, StellarSdk.Claimant.predicateUnconditional()),
    new StellarSdk.Claimant(
      poster,
      StellarSdk.Claimant.predicateNot(
        StellarSdk.Claimant.predicateBeforeAbsoluteTime(String(deadlineUnix)),
      ),
    ),
  ];
}

class OrbitEscrow {
  constructor(network = 'testnet') {
    this.network = network;
    this.config = configFor(network);
    this.server = new StellarSdk.Horizon.Server(this.config.horizonUrl);
  }

  /** Fund a fresh testnet account via Friendbot (testnet only). */
  async fundTestnetAccount(publicKey) {
    if (!this.config.friendbotUrl) throw new Error('friendbot is testnet-only');
    assertValidAccountId(publicKey);
    const res = await fetch(`${this.config.friendbotUrl}?addr=${encodeURIComponent(publicKey)}`);
    if (!res.ok) throw new Error(`friendbot failed: HTTP ${res.status} ${await res.text()}`);
    return res.json();
  }

  async getBalances(publicKey) {
    const account = await this.server.loadAccount(publicKey);
    return account.balances.map((b) => ({
      asset: b.asset_type === 'native' ? 'XLM' : `${b.asset_code}:${b.asset_issuer}`,
      balance: b.balance,
    }));
  }

  async #submit(keypair, buildOps, memo) {
    const account = await this.server.loadAccount(keypair.publicKey());
    const builder = new StellarSdk.TransactionBuilder(account, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: this.config.networkPassphrase,
    });
    for (const op of buildOps) builder.addOperation(op);
    if (memo) builder.addMemo(StellarSdk.Memo.text(memo.slice(0, 28)));
    const tx = builder.setTimeout(180).build();
    tx.sign(keypair);
    // Horizon testnet occasionally stalls past the HTTP timeout while the
    // tx is still valid; resubmitting the same signed envelope is safe
    // (same hash/sequence — the ledger applies it at most once).
    let result;
    for (let attempt = 1; ; attempt++) {
      try {
        result = await this.server.submitTransaction(tx);
        break;
      } catch (err) {
        const status = err && err.response && err.response.status;
        const retryable = !status || status >= 500; // network/timeout/5xx, not tx rejection
        if (!retryable || attempt >= 4) throw err;
        await new Promise((r) => setTimeout(r, 3000 * attempt));
      }
    }
    return { hash: result.hash, ledger: result.ledger, explorer: this.config.explorerTx(result.hash), raw: result };
  }

  /**
   * Lock `amount` XLM for `worker`. Poster reclaims only after the deadline.
   * Returns { balanceId, hash, explorer, deadlineUnix }.
   */
  async createBounty({ posterKeypair, worker, amount, deadlineUnix, title }) {
    assertValidAmount(amount);
    const claimants = escrowClaimants({ worker, poster: posterKeypair.publicKey(), deadlineUnix });
    const { hash, explorer, raw } = await this.#submit(
      posterKeypair,
      [StellarSdk.Operation.createClaimableBalance({
        asset: StellarSdk.Asset.native(),
        amount,
        claimants,
      })],
      title ? `orbit:${title}` : 'orbit:bounty',
    );
    const txResult = StellarSdk.xdr.TransactionResult.fromXdr(raw.result_xdr, 'base64');
    const balanceId = StellarSdk.getClaimableBalanceIdFromResult(txResult, 0);
    return { balanceId, hash, explorer, deadlineUnix, amount, worker, poster: posterKeypair.publicKey() };
  }

  /** Claim a bounty (worker anytime; poster only after the deadline). */
  async claimBounty({ claimantKeypair, balanceId }) {
    if (!/^[0-9a-fA-F]{72}$/.test(balanceId || '')) throw new Error(`invalid balanceId: ${balanceId}`);
    const { hash, explorer } = await this.#submit(
      claimantKeypair,
      [StellarSdk.Operation.claimClaimableBalance({ balanceId })],
      'orbit:claim',
    );
    return { balanceId, hash, explorer, claimant: claimantKeypair.publicKey() };
  }

  /** List open claimable balances where `publicKey` is a claimant. */
  async listBountiesFor(publicKey) {
    assertValidAccountId(publicKey);
    const page = await this.server.claimableBalances().claimant(publicKey).limit(50).call();
    return page.records.map((r) => ({
      balanceId: r.id,
      amount: r.amount,
      asset: r.asset === 'native' ? 'XLM' : r.asset,
      sponsor: r.sponsor,
      claimants: r.claimants.map((c) => ({ destination: c.destination, predicate: c.predicate })),
      lastModifiedLedger: r.last_modified_ledger,
    }));
  }

  /**
   * Agent payment (x402-style): pay `amount` XLM to `destination` with a
   * memo that binds the payment to one API challenge.
   */
  async payForAccess({ payerKeypair, destination, amount, memo }) {
    assertValidAmount(amount);
    assertValidAccountId(destination, 'destination');
    const { hash, explorer } = await this.#submit(
      payerKeypair,
      [StellarSdk.Operation.payment({ destination, asset: StellarSdk.Asset.native(), amount })],
      memo,
    );
    return { hash, explorer, amount, destination, memo };
  }

  /**
   * Verify an agent payment on-chain: the tx must be successful, pay at
   * least `amount` XLM to `destination`, and carry exactly `memo`.
   */
  async verifyPayment({ hash, destination, amount, memo }) {
    assertValidAmount(amount);
    const tx = await this.server.transactions().transaction(hash).call();
    if (!tx.successful) return { ok: false, reason: 'transaction not successful' };
    if ((tx.memo || '') !== memo) return { ok: false, reason: `memo mismatch: "${tx.memo}" != "${memo}"` };
    const ops = await this.server.operations().forTransaction(hash).call();
    const match = ops.records.find(
      (op) => op.type === 'payment' && op.to === destination && op.asset_type === 'native'
        && Number(op.amount) >= Number(amount),
    );
    if (!match) return { ok: false, reason: 'no matching XLM payment operation' };
    return { ok: true, from: match.from, amount: match.amount, ledger: tx.ledger_attr };
  }
}

module.exports = { OrbitEscrow, escrowClaimants, assertValidAmount, assertValidAccountId, configFor };

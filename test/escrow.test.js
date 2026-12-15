'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const StellarSdk = require('@stellar/stellar-sdk');
const { escrowClaimants, assertValidAmount, configFor } = require('../src/escrow');

const worker = StellarSdk.Keypair.random().publicKey();
const poster = StellarSdk.Keypair.random().publicKey();

test('escrow claimants: worker unconditional, poster gated by deadline', () => {
  const [w, p] = escrowClaimants({ worker, poster, deadlineUnix: 1893456000 });
  assert.strictEqual(w.destination, worker);
  assert.strictEqual(p.destination, poster);
  assert.strictEqual(w.predicate.type, 'claimPredicateUnconditional');
  assert.strictEqual(p.predicate.type, 'claimPredicateNot');
  assert.strictEqual(p.predicate.notPredicate.type, 'claimPredicateBeforeAbsoluteTime');
  assert.strictEqual(p.predicate.notPredicate.absBefore.toString(), '1893456000');
});

test('escrow claimants reject bad input', () => {
  assert.throws(() => escrowClaimants({ worker: 'nope', poster, deadlineUnix: 1 }));
  assert.throws(() => escrowClaimants({ worker, poster, deadlineUnix: 0 }));
  assert.throws(() => escrowClaimants({ worker, poster, deadlineUnix: 1.5 }));
});

test('amount validation: decimal string, <=7 places, > 0', () => {
  for (const ok of ['1', '0.5', '25.0000001', '100000']) assert.strictEqual(assertValidAmount(ok), ok);
  for (const bad of ['0', '-1', '1.00000001', 'abc', '', 5, null]) {
    assert.throws(() => assertValidAmount(bad), undefined, `should reject ${bad}`);
  }
});

test('network config', () => {
  assert.match(configFor('testnet').horizonUrl, /testnet/);
  assert.match(configFor('mainnet').horizonUrl, /horizon\.stellar\.org/);
  assert.throws(() => configFor('devnet'));
});

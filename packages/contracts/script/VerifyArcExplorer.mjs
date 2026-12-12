// Publishes public contract source, compiler settings, and constructor arguments for Arc Mainnet (5042).
// Supports Blockscout Pro API (default, official explorer.arc.io) and optional --etherscan mode (arc.etherscan.io).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { parseEnv } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const viemPkg = fs.existsSync(path.join(root, 'apps/api/package.json'))
  ? path.join(root, 'apps/api/package.json')
  : path.join(root, 'apps/memefun-backend/package.json');
const require = createRequire(viemPkg);
const { encodeAbiParameters, parseAbiParameters } = require('viem');

const CHAIN_ID = '5042';
const useEtherscan = process.argv.includes('--etherscan');
const journalPath = process.env.ARC_DEPLOY_JOURNAL || path.join(root, 'packages/contracts/deployments/arc/latest.json');
const inputPath = process.env.ARC_VERIFY_INPUT || path.join(root, 'packages/contracts/out/arc-verification-input.json');

const credentials = [];
const seen = new Set();
const keyNames = useEtherscan ? ['ETHERSCAN_API_KEY'] : ['BLOCKSCOUT_API_KEY', 'BLOCKSCOUT_API_KEYS'];
for (const name of keyNames) {
  const fromEnv = (process.env[name] || '').split(',').map(v => v.trim()).filter(Boolean);
  for (const key of fromEnv) {
    if (!seen.has(key)) { credentials.push({ source: `env:${name}`, key }); seen.add(key); }
  }
}
for (const file of ['packages/contracts/.env', 'apps/api/.env.local']) {
  const abs = path.join(root, file);
  if (!fs.existsSync(abs)) continue;
  const parsed = parseEnv(fs.readFileSync(abs, 'utf8'));
  for (const name of keyNames) {
    const vals = (parsed[name] || '').split(',').map(v => v.trim()).filter(Boolean);
    for (const key of vals) {
      if (!seen.has(key)) { credentials.push({ source: `${file}:${name}`, key }); seen.add(key); }
    }
  }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const log = value => console.log(JSON.stringify(value));
const safe = value => {
  let text = String(value);
  for (const { key } of credentials) text = text.replaceAll(key, '[redacted]');
  return text.slice(0, 800);
};

async function explorerApi(params, key, method = 'GET') {
  const url = useEtherscan
    ? new URL('https://api.etherscan.io/v2/api')
    : new URL('https://api.blockscout.com/v2/api');
  url.searchParams.set(useEtherscan ? 'chainid' : 'chain_id', CHAIN_ID);
  url.searchParams.set('apikey', key);
  const request = { signal: AbortSignal.timeout(45_000) };
  if (method === 'POST') {
    request.method = 'POST';
    request.body = new URLSearchParams(params);
  } else {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  }
  const response = await fetch(url, request);
  if (!response.ok) throw new Error(`${useEtherscan ? 'Etherscan' : 'Blockscout'} HTTP ${response.status}`);
  return response.json();
}

async function probe() {
  for (const cred of credentials) {
    try {
      const result = await explorerApi({
        module: 'contract',
        action: 'getsourcecode',
        address: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
      }, cred.key);
      const ok = result.status === '1' && Array.isArray(result.result);
      log({ service: useEtherscan ? 'etherscan' : 'blockscout', credential: cred.source, accepted: ok, message: ok ? 'Accepted' : safe(result.result ?? result.message) });
      if (ok) return cred;
    } catch (err) {
      log({ service: useEtherscan ? 'etherscan' : 'blockscout', credential: cred.source, accepted: false, message: safe(err?.message ?? err) });
    }
    await sleep(500);
  }
  return null;
}

async function main() {
  const cred = await probe();
  if (process.argv.includes('--probe')) return;
  if (!cred) {
    log({ verified: false, reason: `No working API key found for ${useEtherscan ? 'Etherscan V2' : 'Blockscout Pro'} (chain 5042)` });
    process.exitCode = 2;
    return;
  }
  if (!process.argv.includes('--submit')) throw new Error('Submission requires --submit');
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  if (!journal.address || !journal.runtimeArtifactMatch) throw new Error('Deployment runtime must be verified first');
  const input = JSON.parse(fs.readFileSync(inputPath, 'utf8').replace(/^\uFEFF/, ''));
  if (input.settings.evmVersion !== 'cancun' || input.settings.optimizer.runs !== 200 || input.settings.viaIR) {
    throw new Error('Unexpected verification compiler settings');
  }
  const source = fs.readFileSync(path.join(root, 'packages/contracts', journal.source), 'utf8');
  if (input.sources[journal.source]?.content !== source) throw new Error('Verification source differs from deployed source');
  const constructorArguments = encodeAbiParameters(
    parseAbiParameters('address,address,address,address,uint16'),
    [journal.permit2, journal.weth, journal.owner, journal.feeCollector, journal.feeBps],
  ).slice(2);

  const submission = await explorerApi({
    module: 'contract',
    action: 'verifysourcecode',
    contractaddress: journal.address,
    sourceCode: JSON.stringify(input),
    codeformat: 'solidity-standard-json-input',
    contractname: `${journal.source}:${journal.contract}`,
    compilerversion: `v${journal.compiler}`,
    optimizationUsed: '1',
    runs: '200',
    constructorArguments,
    evmversion: 'cancun',
    licenseType: '3',
  }, cred.key, 'POST');
  log({ submissionStatus: submission.status, message: safe(submission.result ?? submission.message) });
  if (submission.status !== '1') throw new Error(`Explorer rejected verification: ${safe(submission.result)}`);

  let complete = false;
  for (let attempt = 0; attempt < 30; attempt++) {
    await sleep(4000);
    const status = await explorerApi({ module: 'contract', action: 'checkverifystatus', guid: submission.result }, cred.key);
    log({ verificationStatus: safe(status.result) });
    if (status.status === '1') { complete = true; break; }
    if (!/pending|queue|already verified/i.test(String(status.result))) {
      throw new Error(`Verification failed: ${safe(status.result)}`);
    }
    if (/already verified/i.test(String(status.result))) { complete = true; break; }
  }
  if (!complete) throw new Error('Verification did not complete within polling window');

  const explorerKey = useEtherscan ? 'etherscan' : 'blockscout';
  const explorerUrl = useEtherscan
    ? `https://arc.etherscan.io/address/${journal.address}#code`
    : `https://explorer.arc.io/address/${journal.address}?tab=contract`;
  journal.explorers = {
    ...journal.explorers,
    [explorerKey]: { verified: true, url: explorerUrl, checkedAt: new Date().toISOString() },
  };
  fs.writeFileSync(journalPath, JSON.stringify(journal, null, 2) + '\n');
  log(journal.explorers[explorerKey]);
}

main().catch(error => {
  console.error(safe(error?.message ?? 'Arc explorer verification error'));
  process.exitCode = 1;
});

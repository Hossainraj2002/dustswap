// User-authorized Arc Mainnet (chainId 5042) deployment. Secrets stay in memory and are never written.
// Run preflight first; deploy and configure require explicit --broadcast.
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
const {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  encodeDeployData,
  encodeFunctionData,
  getContractAddress,
  keccak256,
  formatUnits,
} = require('viem');
const { privateKeyToAccount } = require('viem/accounts');

const CHAIN_ID = 5042;
const RPC_URL = process.env.ARC_MAINNET_RPC_URL || 'https://rpc.mainnet.arc.io';
const arcMainnet = defineChain({
  id: CHAIN_ID,
  name: 'Arc',
  nativeCurrency: { name: 'USDC', symbol: 'USDC', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
  blockExplorers: { default: { name: 'Arc Explorer', url: 'https://explorer.arc.io' } },
  contracts: { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' } },
});

const readFlag = (flag) => {
  const index = process.argv.indexOf(flag);
  return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : undefined;
};
const OWNER = readFlag('--owner') || process.env.ARC_DEPLOY_OWNER || '0xF113b1dBd848F44684f8543CcDf63C90f9535F57';
const COLLECTOR = readFlag('--fee-collector') || process.env.ARC_DEPLOY_COLLECTOR || '0xE09495e955794708D4bC28045C46891cAf643733';
const FEE_BPS = Number(readFlag('--fee-bps') || process.env.ARC_DEPLOY_FEE_BPS || '200');
const ROUTER_FLAG = readFlag('--router') || process.env.ARC_DEPLOY_ROUTER;
const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3';
// Arc has no WUSDC/WETH9 wrapper; pass Uniswap's official UnsupportedProtocol stub so
// NATIVE_TOKEN_SENTINEL fails closed while ERC-20 USDC (0x3600...) settles native gas directly.
const WETH_STUB = '0x8bcEaA40B9AcdfAedF85AdF4FF01F5Ad6517937f';

// Target/spender pairs matching apps/api/src/config/dustsweepV3Sources.ts (ARC_DUSTSWEEP_V3_TARGETS).
const ALLOWLIST_PAIRS = [
  { name: 'UniswapV3', target: '0x53BF6B0684Ec7eF91e1387Da3D1a1769bC5A6F77', spender: '0x53BF6B0684Ec7eF91e1387Da3D1a1769bC5A6F77' },
  { name: 'UniswapV4', target: '0x8702463e73f74d0b6765aBceb314Ef07aCb92650', spender: PERMIT2 },
  { name: 'UniswapV2', target: '0x1f7d7550B1b028f7571E69A784071F0205FD2EfA', spender: '0x1f7d7550B1b028f7571E69A784071F0205FD2EfA' },
  { name: 'Kyber', target: '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5', spender: '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5' },
  { name: 'LiFi', target: '0xA4072583658Fae592A3506A42431cb6316a8d40b', spender: '0xA4072583658Fae592A3506A42431cb6316a8d40b' },
  { name: 'OpenOcean', target: '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64', spender: '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64' },
  { name: 'ZeroX', target: '0x0000000000001fF3684f28c67538d4D072C22734', spender: '0x0000000000001fF3684f28c67538d4D072C22734' },
];

const SOURCE = 'remix/DustSwapSweepRouter_Arc_Remix.sol';
const CONTRACT = 'DustSwapSweepRouterArc';
const artifactPath = path.join(root, 'packages/contracts/out/DustSwapSweepRouter_Arc_Remix.sol', `${CONTRACT}.json`);
const journalPath = readFlag('--journal') || process.env.ARC_DEPLOY_JOURNAL || path.join(root, 'packages/contracts/deployments/arc/latest.json');
const assert = (condition, message) => { if (!condition) throw new Error(message); };

assert(fs.existsSync(artifactPath), `Compiled artifact missing at ${artifactPath}. Run "forge build --evm-version cancun" in packages/contracts first.`);
const artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'));
const metadata = typeof artifact.metadata === 'string' ? JSON.parse(artifact.metadata) : artifact.metadata;
const settings = metadata.settings;
assert(metadata.compiler.version === '0.8.24+commit.e11b9ed9', `Unexpected compiler: ${metadata.compiler.version}`);
assert(settings.evmVersion === 'cancun' && !settings.viaIR, 'Unexpected EVM/viaIR settings');
assert(settings.optimizer.enabled && settings.optimizer.runs === 200, 'Unexpected optimizer settings');
assert(settings.compilationTarget[SOURCE] === CONTRACT, 'Unexpected compilation target');
const sourceBytes = fs.readFileSync(path.join(root, 'packages/contracts', SOURCE));
const sourceHash = keccak256(`0x${sourceBytes.toString('hex')}`);
assert(metadata.sources[SOURCE].keccak256 === sourceHash, 'Source differs from compiled artifact');

const constructorArgs = [PERMIT2, WETH_STUB, OWNER, COLLECTOR, FEE_BPS];
const data = encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode.object, args: constructorArgs });
const publicClient = createPublicClient({ chain: arcMainnet, transport: http(RPC_URL, { timeout: 30_000, retryCount: 2 }) });
const stringify = value => JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item, 2);

let journal = fs.existsSync(journalPath) ? JSON.parse(fs.readFileSync(journalPath, 'utf8')) : {
  chainId: CHAIN_ID,
  source: SOURCE,
  contract: CONTRACT,
  compiler: metadata.compiler.version,
  evmVersion: 'cancun',
  optimizerRuns: 200,
  viaIR: false,
  owner: OWNER,
  feeCollector: COLLECTOR,
  feeBps: FEE_BPS,
  permit2: PERMIT2,
  weth: WETH_STUB,
  sourceHash,
  creationBytecodeHash: keccak256(artifact.bytecode.object),
  transactions: [],
};

assert(journal.sourceHash === sourceHash && journal.creationBytecodeHash === keccak256(artifact.bytecode.object), 'Artifact changed since journal creation');
assert(journal.owner.toLowerCase() === OWNER.toLowerCase() && journal.feeCollector.toLowerCase() === COLLECTOR.toLowerCase() && journal.feeBps === FEE_BPS, 'Journal settings mismatch');
if (ROUTER_FLAG) {
  assert(/^0x[0-9a-fA-F]{40}$/.test(ROUTER_FLAG), 'Invalid --router address');
  if (journal.address) assert(journal.address.toLowerCase() === ROUTER_FLAG.toLowerCase(), 'Journal router address differs from --router');
  journal.address = ROUTER_FLAG;
}

const save = () => {
  fs.mkdirSync(path.dirname(journalPath), { recursive: true });
  journal.updatedAt = new Date().toISOString();
  fs.writeFileSync(`${journalPath}.tmp`, stringify(journal) + '\n');
  fs.renameSync(`${journalPath}.tmp`, journalPath);
};
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const read = (address, functionName, args = []) => publicClient.readContract({ address, abi: artifact.abi, functionName, args });

async function checkChain() {
  assert(await publicClient.getChainId() === CHAIN_ID, 'Refusing non-Arc Mainnet chain');
}

async function checkRouter() {
  assert(journal.address, 'Deploy router first');
  const code = await publicClient.getCode({ address: journal.address });
  assert(code && code.length === artifact.deployedBytecode.object.length, 'Runtime code size mismatch');
  const immutableNames = {};
  const visit = value => {
    if (!value || typeof value !== 'object') return;
    if (value.nodeType === 'VariableDeclaration' && value.mutability === 'immutable') immutableNames[value.id] = value.name;
    for (const child of Object.values(value)) visit(child);
  };
  visit(artifact.ast);
  const expected = artifact.deployedBytecode.object.slice(2).split('');
  const liveHex = code.slice(2).toLowerCase();
  const allowedImmutables = new Set([PERMIT2, WETH_STUB].map(a => a.slice(2).toLowerCase().padStart(64, '0')));
  const matchedImmutables = new Set();
  for (const [id, refs] of Object.entries(artifact.deployedBytecode.immutableReferences)) {
    let padded;
    if (immutableNames[id]) {
      const address = { permit2: PERMIT2, weth: WETH_STUB }[immutableNames[id]];
      assert(address, 'Unrecognized artifact immutable');
      padded = address.slice(2).toLowerCase().padStart(64, '0');
    } else {
      const first = refs[0];
      padded = liveHex.slice(first.start * 2, (first.start + first.length) * 2);
      assert(allowedImmutables.has(padded) && !matchedImmutables.has(padded), 'Unrecognized or duplicate deployed immutable');
    }
    matchedImmutables.add(padded);
    for (const { start, length } of refs) expected.splice(start * 2, length * 2, ...padded.slice(-length * 2));
  }
  assert(matchedImmutables.size === allowedImmutables.size, 'Missing expected immutable in deployed bytecode');
  assert(code.toLowerCase() === `0x${expected.join('')}`.toLowerCase(), 'Deployed runtime differs from exact artifact');
  for (const [name, exp] of [['owner', OWNER], ['feeCollector', COLLECTOR], ['permit2', PERMIT2], ['weth', WETH_STUB]]) {
    assert(same(await read(journal.address, name), exp), `${name} mismatch`);
  }
  assert(await read(journal.address, 'feeBps') === FEE_BPS, 'Fee mismatch');
  assert(await read(journal.address, 'paused') === false, 'Router paused');
  journal.runtimeCodeHash = keccak256(code);
  journal.runtimeArtifactMatch = true;
  return code;
}

function signer() {
  let raw = (process.env.ARC_DEPLOY_PRIVATE_KEY ?? '').trim().replace(/^0x/, '');
  if (!raw) {
    const fallbackFile = path.join(root, 'apps/memefun-backend/.env.local');
    if (fs.existsSync(fallbackFile)) {
      const env = parseEnv(fs.readFileSync(fallbackFile, 'utf8'));
      raw = (env.KEEPER_PRIVATE_KEY ?? '').trim().replace(/^0x/, '');
    }
  }
  assert(/^[0-9a-fA-F]{64}$/.test(raw), 'Deployment private key missing or invalid (set ARC_DEPLOY_PRIVATE_KEY)');
  const account = privateKeyToAccount(`0x${raw}`);
  assert(same(account.address, OWNER), 'Signer address does not match OWNER');
  return createWalletClient({ account, chain: arcMainnet, transport: http(RPC_URL, { timeout: 30_000, retryCount: 0 }) });
}

async function confirm(entry) {
  const receipt = await publicClient.waitForTransactionReceipt({ hash: entry.hash, confirmations: 1, timeout: 120_000 });
  entry.status = receipt.status;
  entry.blockNumber = receipt.blockNumber.toString();
  entry.gasUsed = receipt.gasUsed.toString();
  entry.effectiveGasPrice = receipt.effectiveGasPrice.toString();
  if (receipt.contractAddress) journal.address = receipt.contractAddress;
  save();
  assert(receipt.status === 'success', `${entry.label} reverted; stopping`);
  console.log(stringify({ label: entry.label, hash: entry.hash, blockNumber: entry.blockNumber, status: entry.status, address: receipt.contractAddress ?? undefined }));
}

let nextMonotonicNonce = null;

async function send(wallet, request, label) {
  const rpcPendingNonce = await publicClient.getTransactionCount({ address: OWNER, blockTag: 'pending' });
  const recordedNextNonce = journal.transactions.reduce(
    (max, tx) => (typeof tx.nonce === 'number' ? Math.max(max, tx.nonce + 1) : max),
    0,
  );
  const nonce = Math.max(rpcPendingNonce, recordedNextNonce, nextMonotonicNonce ?? 0);
  const prepared = await wallet.prepareTransactionRequest({ ...request, nonce, account: wallet.account, chain: arcMainnet });
  const serialized = await wallet.signTransaction(prepared);
  const feePerGas = prepared.maxFeePerGas ?? prepared.gasPrice;
  assert(typeof feePerGas === 'bigint' && feePerGas > 0n, 'Unable to determine transaction fee per gas');
  const budget = prepared.gas * feePerGas + 10_000_000_000_000_000n; // +0.01 USDC safety reserve
  assert(await publicClient.getBalance({ address: OWNER }) > budget, 'Insufficient native USDC gas balance');
  const hash = keccak256(serialized);
  const entry = { label, hash, nonce: prepared.nonce, status: 'pending', gasLimit: prepared.gas.toString() };
  journal.transactions.push(entry);
  save();
  const returnedHash = await publicClient.sendRawTransaction({ serializedTransaction: serialized });
  assert(returnedHash === hash, 'Broadcast transaction hash mismatch');
  nextMonotonicNonce = Number(prepared.nonce) + 1;
  await confirm(entry);
}

async function preflight() {
  await checkChain();
  const balance = await publicClient.getBalance({ address: OWNER });
  const nonce = await publicClient.getTransactionCount({ address: OWNER, blockTag: 'pending' });
  const gas = await publicClient.estimateGas({ account: OWNER, data, value: 0n });
  const fees = await publicClient.estimateFeesPerGas();
  const gasWithMargin = (gas * 120n) / 100n;
  const allowlistTxCount = BigInt(ALLOWLIST_PAIRS.length * 2);
  const executionBudget = (gasWithMargin + allowlistTxCount * 80_000n) * fees.maxFeePerGas;

  const uniqueDeps = new Map([
    ['Permit2', PERMIT2],
    ['WethStub', WETH_STUB],
    ['USDC', '0x3600000000000000000000000000000000000000'],
  ]);
  for (const pair of ALLOWLIST_PAIRS) {
    uniqueDeps.set(`${pair.name}:target`, pair.target);
    uniqueDeps.set(`${pair.name}:spender`, pair.spender);
  }
  for (const [name, address] of uniqueDeps) {
    assert((await publicClient.getCode({ address }))?.length > 2, `${name} (${address}) has no contract code`);
  }

  console.log(stringify({
    chainId: CHAIN_ID,
    owner: OWNER,
    feeCollector: COLLECTOR,
    feeBps: FEE_BPS,
    balanceUsdc: formatUnits(balance, 18),
    pendingNonce: nonce,
    expectedAddress: getContractAddress({ from: OWNER, nonce: BigInt(nonce) }),
    deploymentGasEstimate: gas,
    deploymentGasLimit: gasWithMargin,
    maxFeePerGas: fees.maxFeePerGas,
    estimatedBudgetUsdc: formatUnits(executionBudget, 18),
    fundedForDeploy: balance > executionBudget,
    sourceHash,
    creationBytecodeHash: journal.creationBytecodeHash,
  }));
  return { gasWithMargin, balance, executionBudget };
}

async function main() {
  const mode = process.argv[2] ?? 'preflight';
  assert(['preflight', 'deploy', 'configure', 'check'].includes(mode), 'Unknown mode');
  if (mode === 'preflight') { await preflight(); return; }
  await checkChain();
  if (mode === 'check') {
    await checkRouter();
    const allowlists = {};
    for (const pair of ALLOWLIST_PAIRS) {
      const targetOk = await read(journal.address, 'allowedTargets', [pair.target]);
      const spenderOk = await read(journal.address, 'allowedSpenders', [pair.spender]);
      allowlists[pair.name] = { target: pair.target, targetAllowed: targetOk, spender: pair.spender, spenderAllowed: spenderOk };
      assert(targetOk && spenderOk, `${pair.name} allowlist incomplete`);
    }
    journal.configurationVerified = true;
    save();
    console.log(stringify({ address: journal.address, owner: OWNER, feeCollector: COLLECTOR, feeBps: FEE_BPS, runtimeArtifactMatch: true, allowlists }));
    return;
  }
  assert(process.argv.includes('--broadcast'), 'Write modes require explicit --broadcast');
  for (const entry of journal.transactions.filter(tx => tx.status === 'pending')) await confirm(entry);
  if (mode === 'deploy') {
    if (journal.address) { await checkRouter(); console.log(`Already deployed: ${journal.address}`); return; }
    assert(!journal.transactions.some(tx => tx.label === 'deploy'), 'Deployment transaction already recorded; resolve it first');
    const { gasWithMargin, balance, executionBudget } = await preflight();
    assert(balance > executionBudget, 'Funded USDC balance below conservative deployment + configuration gas budget');
    await send(signer(), { data, gas: gasWithMargin, value: 0n }, 'deploy');
    await checkRouter();
    save();
    return;
  }
  await checkRouter();
  const wallet = signer();
  for (const pair of ALLOWLIST_PAIRS) {
    if (!(await read(journal.address, 'allowedTargets', [pair.target]))) {
      const args = [pair.target, true];
      await publicClient.simulateContract({ account: OWNER, address: journal.address, abi: artifact.abi, functionName: 'setAllowedTarget', args });
      await send(wallet, { to: journal.address, data: encodeFunctionData({ abi: artifact.abi, functionName: 'setAllowedTarget', args }), value: 0n }, `${pair.name} target`);
    }
    if (!(await read(journal.address, 'allowedSpenders', [pair.spender]))) {
      const args = [pair.spender, true];
      await publicClient.simulateContract({ account: OWNER, address: journal.address, abi: artifact.abi, functionName: 'setAllowedSpender', args });
      await send(wallet, { to: journal.address, data: encodeFunctionData({ abi: artifact.abi, functionName: 'setAllowedSpender', args }), value: 0n }, `${pair.name} spender`);
    }
  }
  journal.configurationCompletedAt = new Date().toISOString();
  save();
}

main().catch(error => {
  const message = String(error?.shortMessage ?? error?.message ?? 'Unknown deployment error').replace(/0x[0-9a-fA-F]{64,}/g, '[redacted]');
  console.error(message.slice(0, 1000));
  process.exitCode = 1;
});

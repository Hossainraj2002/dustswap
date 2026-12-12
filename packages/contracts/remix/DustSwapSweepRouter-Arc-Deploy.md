# DustSwapSweepRouter V3 — Arc Mainnet Deployment Runbook

Status: **DEPLOYED & VERIFIED (`2026-12-12`)**
- **Deployed Router:** [`0x54c177426033d50686ba7d36b690d1a2d7e34625`](https://explorer.arc.io/address/0x54c177426033d50686ba7d36b690d1a2d7e34625?tab=contract) (block `35989179`, tx `0xfb68b5f7c5f0b1683f13ecc04942325880ad2212228b7379351f507ca6b1211e`)
- **Owner:** `0xF113b1dBd848F44684f8543CcDf63C90f9535F57` · **Fee Collector:** `0xE09495e955794708D4bC28045C46891cAf643733` (`200 bps` / 2%)
- **Allowlists:** All 7 targets & 7 spenders allowlisted on-chain (`blocks 35989267–35989324`), runtime bytecode verified (`packages/contracts/deployments/arc/latest.json`).

See `docs/dustsweep-arc-5042-plan.md` for the full A-to-Z architecture, backend/frontend rollout matrix, and rollback steps.

---

## Chain and deployment source

- **Network:** Arc Mainnet (Circle Layer 1, Reth execution + Malachite BFT consensus, sub-second deterministic finality)
- **Chain ID:** `5042` (`0x13b2`)
- **Native Gas Asset:** `USDC` (`18` decimals EVM/RPC gas balance; `6` decimals ERC-20 interface predeploy at `0x3600000000000000000000000000000000000000`, sharing the exact same underlying balance)
- **Public Read RPCs:** `https://rpc.mainnet.arc.io`, `https://rpc.drpc.mainnet.arc.io`, `https://rpc.quicknode.mainnet.arc.io`, `https://rpc.blockdaemon.mainnet.arc.io`, `https://arc.drpc.org`, `https://arc-rpc.publicnode.com`
- **Block Explorer:** `https://explorer.arc.io` (official Circle Blockscout; `https://arc.etherscan.io` also indexes chain `5042`)

Deploy `packages/contracts/remix/DustSwapSweepRouter_Arc_Remix.sol`, contract **`DustSwapSweepRouterArc`**. This artifact is generated via `forge flatten` directly from the post-audit canonical `src/DustSwapSweepRouter.sol` with identical execution logic, reserve/refund isolation, ABI (`sweep` selector `0xe8f410c3`), and Permit2 witness hashes.

### Compiler & Verification Settings

- **Solidity:** `0.8.24+commit.e11b9ed9`
- **Optimizer:** enabled, `200` runs
- **EVM version:** `cancun`
- **viaIR:** `false`
- **License:** `MIT`

---

## Constructor Arguments

| Argument | Value | Notes |
| :--- | :--- | :--- |
| `permit2_` | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | Canonical Permit2 (verified live, 9,152 bytes) |
| `weth_` | `0x8bcEaA40B9AcdfAedF85AdF4FF01F5Ad6517937f` | Official Uniswap `UnsupportedProtocol` stub on Arc (53 bytes, reverts `0xea3559ef`). Arc has no `WUSDC`/`IWETH9` wrapper; passing this stub keeps audited bytecode identical while failing closed if `NATIVE_TOKEN_SENTINEL` is ever sent. |
| `owner_` | Intended operator or multisig on chain `5042` | Admin (`setAllowedTarget`, `setAllowedSpender`, `pause`, `rescue*`) |
| `feeCollector_` | `0xE09495e955794708D4bC28045C46891cAf643733` (or designated chain `5042` treasury) | Receives protocol fees in the sweep output token (default `USDC`) |
| `feeBps_` | `200` | Default 2% protocol fee (immutable max `300` bps) |

> **Native-USDC settlement note:** Sweeps targeting `USDC` (`0x3600000000000000000000000000000000000000`) execute `IERC20(USDC).safeTransfer(recipient, netAmountOut)`, which directly credits the recipient's native gas USDC balance. `0x3600...0000` is excluded from sweepable inputs at the API so users never drain their gas balance mid-tx.

---

## Decoy Warning (CRITICAL)

Canonical Ethereum Uniswap V3 addresses (`0x1F98431c...`, `0x68b34658...`, `0x61fFE014...`) are **2,747-byte decoy stubs** on Arc Mainnet, canonical V4 UniversalRouter (`0x66a9893c...`) points to an empty `PoolManager`, and canonical LI.FI Diamond (`0x1231DEB6...`) has **0 bytes**. **NEVER** allowlist canonical mainnet addresses for Uniswap or LI.FI on chain `5042`.

---

## Owner Allowlist (7 Targets, 7 Spenders — 14 Owner Transactions)

Set each target with `setAllowedTarget(target, true)` and each unique spender with `setAllowedSpender(spender, true)`.

| Lane | Spender Model | Target | Spender | Launch App State | Source |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Uniswap V3 SwapRouter02 | `self` | `0x53BF6B0684Ec7eF91e1387Da3D1a1769bC5A6F77` | `0x53BF6B0684Ec7eF91e1387Da3D1a1769bC5A6F77` | Enabled | Official `Uniswap/contracts/deployments/5042.md` |
| Uniswap V4 UniversalRouter (v2.1.2) | `permit2` | `0x8702463e73f74d0b6765aBceb314Ef07aCb92650` | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | Enabled | Official `Uniswap/contracts/deployments/5042.md` |
| Uniswap V2 Router02 | `self` | `0x1f7d7550B1b028f7571E69A784071F0205FD2EfA` | `0x1f7d7550B1b028f7571E69A784071F0205FD2EfA` | Enabled | Official `Uniswap/contracts/deployments/5042.md` |
| KyberSwap MetaAggregationRouterV2 | `self` | `0x6131B5fae19EA4f9D964eAc0408E4408b66337b5` | `0x6131B5fae19EA4f9D964eAc0408E4408b66337b5` | Enabled | Live `/arc/api/v1/routes` |
| LI.FI Diamond (Arc) | `self` | `0xA4072583658Fae592A3506A42431cb6316a8d40b` | `0xA4072583658Fae592A3506A42431cb6316a8d40b` | Enabled | Live `/v1/quote?fromChain=5042` |
| OpenOcean Exchange Proxy | `self` | `0x6352a56caadC4F1E25CD6c75970Fa768A3304e64` | `0x6352a56caadC4F1E25CD6c75970Fa768A3304e64` | Enabled | Live `/v4/arc/swap` (Aero CL/Volatile, Pancake Infinity, Synthra, Uni V2/V3/V4) |
| 0x AllowanceHolder | `self` | `0x0000000000001fF3684f28c67538d4D072C22734` | `0x0000000000001fF3684f28c67538d4D072C22734` | Parked (`false`) | Live `eth_getCode` (1,009 B); enable only after keyed quote/build check |

---

## Verification Commands (Read-Only)

```powershell
# 1. Live dependency & cross-link check (no cast.exe required)
powershell -ExecutionPolicy Bypass -File packages/contracts/script/VerifyArcDependencies.ps1

# 2. Live Arc Mainnet fork tests (no broadcast)
cd C:\dustswap\packages\contracts
$env:DUST_SWEEP_ARC_FORK_TESTS = "1"
forge test --match-contract "^DustSwapSweepRouterArcForkTest$" --evm-version cancun -vv

# 3. Live Kyber + LI.FI + OpenOcean build & fork simulation
powershell -ExecutionPolicy Bypass -File packages/contracts/script/VerifyArcAggregators.ps1

# 4. Deployment & configuration (requires explicit --broadcast and funded deployer)
node script/DeployArc.mjs preflight
node script/DeployArc.mjs deploy --broadcast
node script/DeployArc.mjs configure --broadcast
node script/DeployArc.mjs check

# 5. Explorer source verification (Blockscout Pro API / Etherscan V2)
forge verify-contract 0xYourDeployedRouter remix/DustSwapSweepRouter_Arc_Remix.sol:DustSwapSweepRouterArc --evm-version cancun --show-standard-json-input > out/arc-verification-input.json
node script/VerifyArcExplorer.mjs --probe
node script/VerifyArcExplorer.mjs --submit

# 6. Post-deployment actual-router fork smoke check
powershell -ExecutionPolicy Bypass -File packages/contracts/script/VerifyArcDependencies.ps1 -RouterAddress 0xYourDeployedRouter
powershell -ExecutionPolicy Bypass -File packages/contracts/script/VerifyArcAggregators.ps1 -RouterAddress 0xYourDeployedRouter
```

# Public Arc Mainnet (chainId 5042) aggregator quote/build verification + local fork simulation.
# Never signs or broadcasts any transaction. Uses native PowerShell JSON-RPC (no cast.exe dependency).
param(
    [string]$RpcUrl = $(if ($env:ARC_MAINNET_RPC_URL) { $env:ARC_MAINNET_RPC_URL } else { 'https://rpc.mainnet.arc.io' }),
    # Deterministic CREATE address of the router deployed by DustSwapSweepRouterArcForkTest.setUp().
    [string]$TakerAddress = '0x5615dEB798BB3E4dFa0139dFa1b3D433Cc23b72f',
    [ValidateRange(1, 2000)][int]$SlippageBps = 500,
    [ValidateRange(0, 9223372036854775807)][long]$ForkBlock = 0,
    [string]$RouterAddress
)

$ErrorActionPreference = 'Stop'

function Invoke-ArcRpc {
    param([string]$Method, [object[]]$Params = @())
    $body = @{ jsonrpc = '2.0'; id = 1; method = $Method; params = $Params } | ConvertTo-Json -Depth 10 -Compress
    $resp = Invoke-RestMethod -Uri $RpcUrl -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 20
    if ($resp.error) { throw "Arc RPC $Method error: $($resp.error.message)" }
    return $resp.result
}

function Decode-Uint {
    param([string]$Hex)
    return [System.Numerics.BigInteger]::Parse('0' + $Hex.Substring(2), [System.Globalization.NumberStyles]::HexNumber)
}

function Parse-Quantity {
    param($Value)
    if ($null -eq $Value) { return [bigint]0 }
    $s = $Value.ToString().Trim()
    if ([string]::IsNullOrWhiteSpace($s)) { return [bigint]0 }
    if ($s -match '^0[xX]([0-9a-fA-F]+)$') {
        return [System.Numerics.BigInteger]::Parse('0' + $Matches[1], [System.Globalization.NumberStyles]::HexNumber)
    }
    return [bigint]::Parse($s)
}

$arcContractRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$arcEurc = '0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1'
$arcUsdc = '0x3600000000000000000000000000000000000000'
$arcAmount = '5000000' # 5.0 EURC (6 decimals)
$arcKyberAddress = '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5'
$arcLifiAddress = '0xA4072583658Fae592A3506A42431cb6316a8d40b'
$arcOpenOceanAddress = '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64'

$arcDeployed = ![string]::IsNullOrWhiteSpace($RouterAddress)
if ($arcDeployed) { $TakerAddress = $RouterAddress }
if ($TakerAddress -notmatch '^0x[0-9a-fA-F]{40}$' -or $TakerAddress -match '^0x0{40}$') {
    throw 'TakerAddress must be a nonzero 20-byte hex address.'
}

$chainId = [string](Decode-Uint (Invoke-ArcRpc -Method 'eth_chainId'))
if ($chainId -ne '5042') { throw "RPC must be Arc Mainnet (5042); got $chainId" }
$arcBlock = if ($ForkBlock -gt 0) { "$ForkBlock" } else { [string](Decode-Uint (Invoke-ArcRpc -Method 'eth_blockNumber')) }

# 1. KyberSwap
$kyberHeaders = @{ Accept = 'application/json'; 'x-client-id' = 'dustswap' }
$kyberQuote = Invoke-RestMethod -Uri "https://aggregator-api.kyberswap.com/arc/api/v1/routes?tokenIn=$arcEurc&tokenOut=$arcUsdc&amountIn=$arcAmount" -Headers $kyberHeaders -TimeoutSec 30
if ([int]$kyberQuote.code -ne 0 -or !$kyberQuote.data.routeSummary -or $kyberQuote.data.routerAddress -ine $arcKyberAddress) {
    throw 'Kyber quote did not return the verified Arc router.'
}
$kyberBuildBody = @{
    routeSummary = $kyberQuote.data.routeSummary
    sender = $TakerAddress
    recipient = $TakerAddress
    slippageTolerance = $SlippageBps
    source = 'dustswap'
} | ConvertTo-Json -Depth 100 -Compress
$kyberBuild = Invoke-RestMethod -Uri 'https://aggregator-api.kyberswap.com/arc/api/v1/route/build' -Method Post -Headers $kyberHeaders -ContentType 'application/json' -Body $kyberBuildBody -TimeoutSec 30
$kyberTarget = $(if ($kyberBuild.data.routerAddress) { $kyberBuild.data.routerAddress } else { $kyberQuote.data.routerAddress })
if ([int]$kyberBuild.code -ne 0 -or $kyberTarget -ine $arcKyberAddress -or $kyberBuild.data.data -notmatch '^0x[0-9a-fA-F]{8,}$') {
    throw 'Kyber build failed verified Arc target/calldata checks.'
}
if ((Parse-Quantity $kyberBuild.data.transactionValue) -ne 0) { throw 'Native-value Kyber payload unsupported.' }
$kyberAmountOut = [bigint]$(if ($kyberBuild.data.amountOut) { $kyberBuild.data.amountOut } else { $kyberQuote.data.routeSummary.amountOut })
if ($kyberAmountOut -le 0) { throw 'Kyber build returned zero output.' }

# 2. LI.FI
$lifiSlippage = ($SlippageBps / 10000).ToString([Globalization.CultureInfo]::InvariantCulture)
$lifiQuote = Invoke-RestMethod -Uri "https://li.quest/v1/quote?fromChain=5042&toChain=5042&fromToken=$arcEurc&toToken=$arcUsdc&fromAmount=$arcAmount&fromAddress=$TakerAddress&toAddress=$TakerAddress&slippage=$lifiSlippage" -Headers @{ Accept = 'application/json' } -TimeoutSec 30
if ($lifiQuote.action.fromChainId -ne 5042 -or $lifiQuote.action.toChainId -ne 5042 -or $lifiQuote.transactionRequest.chainId -ne 5042) {
    throw 'LI.FI payload must stay on Arc Mainnet (5042).'
}
if ($lifiQuote.estimate.approvalAddress -ine $arcLifiAddress -or $lifiQuote.transactionRequest.to -ine $arcLifiAddress -or $lifiQuote.transactionRequest.data -notmatch '^0x[0-9a-fA-F]{8,}$') {
    throw 'LI.FI build failed verified Arc Diamond target/spender/calldata checks.'
}
if ((Parse-Quantity $lifiQuote.transactionRequest.value) -ne 0) { throw 'Native-value LI.FI payload unsupported.' }
$lifiAmountOut = [bigint]$lifiQuote.estimate.toAmount
if ($lifiAmountOut -le 0) { throw 'LI.FI build returned zero output.' }

# 3. OpenOcean
$ooSlippage = ($SlippageBps / 100).ToString([Globalization.CultureInfo]::InvariantCulture)
$ooSwap = Invoke-RestMethod -Uri "https://open-api.openocean.finance/v4/arc/swap?inTokenAddress=$arcEurc&outTokenAddress=$arcUsdc&amountDecimals=$arcAmount&gasPrice=25&slippage=$ooSlippage&account=$TakerAddress" -Headers @{ Accept = 'application/json' } -TimeoutSec 30
if ([int]$ooSwap.code -ne 200 -or !$ooSwap.data -or $ooSwap.data.to -ine $arcOpenOceanAddress -or $ooSwap.data.data -notmatch '^0x[0-9a-fA-F]{8,}$') {
    throw 'OpenOcean build failed verified Arc Exchange Proxy target/calldata checks.'
}
if ((Parse-Quantity $ooSwap.data.value) -ne 0) { throw 'Native-value OpenOcean payload unsupported.' }
$ooAmountOut = [bigint]$ooSwap.data.outAmount
if ($ooAmountOut -le 0) { throw 'OpenOcean build returned zero output.' }

$fixture = @{
    taker = $TakerAddress
    forkBlock = [long]$arcBlock
    amountIn = $arcAmount
    kyber = @{
        target = $arcKyberAddress
        spender = $arcKyberAddress
        data = $kyberBuild.data.data
        minimum = ($kyberAmountOut * (10000 - $SlippageBps) / 10000).ToString()
    }
    lifi = @{
        target = $arcLifiAddress
        spender = $arcLifiAddress
        data = $lifiQuote.transactionRequest.data
        minimum = ($lifiAmountOut * (10000 - $SlippageBps) / 10000).ToString()
    }
    openocean = @{
        target = $arcOpenOceanAddress
        spender = $arcOpenOceanAddress
        data = $ooSwap.data.data
        minimum = ($ooAmountOut * (10000 - $SlippageBps) / 10000).ToString()
    }
}

$outputPath = Join-Path $arcContractRoot 'out'
New-Item -ItemType Directory -Path $outputPath -Force | Out-Null
$fixtureFile = $(if ($arcDeployed) { 'arc-deployed-aggregator-fixture.json' } else { 'arc-aggregator-fork-fixture.json' })
$fixture | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $outputPath $fixtureFile)
Write-Output "Built verified Arc Kyber/LI.FI/OpenOcean payloads for taker $TakerAddress at Arc block $arcBlock."
Write-Output "API USDC estimates (5 EURC -> USDC): Kyber $kyberAmountOut; LI.FI $lifiAmountOut; OpenOcean $ooAmountOut."

$previousEnv = @{}
$testEnv = @{
    DUST_SWEEP_ARC_FORK_TESTS = '1'
    DUST_SWEEP_ARC_AGGREGATOR_FORK_TESTS = '1'
    ARC_MAINNET_RPC_URL = $RpcUrl
    ARC_FORK_BLOCK = $arcBlock
}
if ($arcDeployed) {
    $testEnv.DUST_SWEEP_ARC_DEPLOYED_FORK_TESTS = '1'
    $testEnv.DUST_SWEEP_ARC_DEPLOYED_AGGREGATOR_FORK_TESTS = '1'
    $testEnv.DUST_SWEEP_ARC_ROUTER_ADDRESS = $RouterAddress
}
foreach ($name in $testEnv.Keys) {
    $previousEnv[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
    [Environment]::SetEnvironmentVariable($name, $testEnv[$name], 'Process')
}
Push-Location $arcContractRoot
try {
    $testContract = $(if ($arcDeployed) { 'DustSwapSweepRouterArcDeployedForkTest' } else { 'DustSwapSweepRouterArcForkTest' })
    $testPattern = $(if ($arcDeployed) { 'testDeployedAggregator(Kyber|Lifi|OpenOcean)' } else { 'testForkAggregator(Kyber|Lifi|OpenOcean)BuiltPayload' })
    $requiredTests = $(if ($arcDeployed) {
        @('testDeployedAggregatorKyber', 'testDeployedAggregatorLifi', 'testDeployedAggregatorOpenOcean')
    } else {
        @('testForkAggregatorKyberBuiltPayload', 'testForkAggregatorLifiBuiltPayload', 'testForkAggregatorOpenOceanBuiltPayload')
    })
    $forkOutput = & forge test --match-contract $testContract --match-test $testPattern --evm-version cancun -vv
    $forkExit = $LASTEXITCODE
    $forkOutput | Write-Output
    if ($forkExit -ne 0) {
        throw 'All three Arc aggregator payload fork tests must pass.'
    }
    foreach ($req in $requiredTests) {
        if (!($forkOutput -match ("\[PASS\] " + [regex]::Escape($req) + '\(\)'))) {
            throw "Required aggregator fork test did not pass: $req"
        }
    }
} finally {
    Pop-Location
    foreach ($name in $testEnv.Keys) {
        [Environment]::SetEnvironmentVariable($name, $previousEnv[$name], 'Process')
    }
}

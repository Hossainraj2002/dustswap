# Read-only Arc Mainnet (chainId 5042) dependency preflight. Never signs or broadcasts.
# Uses native PowerShell JSON-RPC (no cast.exe dependency).
# Run from any directory:
#   powershell -ExecutionPolicy Bypass -File packages/contracts/script/VerifyArcDependencies.ps1
#   powershell -ExecutionPolicy Bypass -File packages/contracts/script/VerifyArcDependencies.ps1 -RouterAddress 0xYourRouter
param(
    [string]$RpcUrl = $(if ($env:ARC_MAINNET_RPC_URL) { $env:ARC_MAINNET_RPC_URL } else { 'https://rpc.mainnet.arc.io' }),
    [string]$RouterAddress = $env:DUST_SWEEP_ROUTER_V3_ADDRESS_5042
)

$ErrorActionPreference = 'Stop'

function Invoke-ArcRpc {
    param([string]$Method, [object[]]$Params = @())
    $body = @{ jsonrpc = '2.0'; id = 1; method = $Method; params = $Params } | ConvertTo-Json -Depth 10 -Compress
    $resp = Invoke-RestMethod -Uri $RpcUrl -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 20
    if ($resp.error) { throw "Arc RPC $Method error: $($resp.error.message)" }
    return $resp.result
}

function Invoke-ArcCall {
    param([string]$To, [string]$Data)
    return Invoke-ArcRpc -Method 'eth_call' -Params @(@{ to = $To; data = $Data }, 'latest')
}

function Decode-Address {
    param([string]$Hex)
    if ($Hex -notmatch '^0x[0-9a-fA-F]{64,}$') { throw "Unexpected address hex: $Hex" }
    return '0x' + $Hex.Substring($Hex.Length - 40)
}

function Decode-Uint {
    param([string]$Hex)
    if ($Hex -notmatch '^0x[0-9a-fA-F]+$') { throw "Unexpected uint hex: $Hex" }
    return [System.Numerics.BigInteger]::Parse('0' + $Hex.Substring(2), [System.Globalization.NumberStyles]::HexNumber)
}

function Assert-ArcValue {
    param([string]$Actual, [string]$Expected, [string]$Label)
    if ($Actual.ToLowerInvariant() -ne $Expected.ToLowerInvariant()) {
        throw "$Label mismatch: expected $Expected, received $Actual"
    }
    Write-Output "$Label OK: $Actual"
}

$arcUsdc = '0x3600000000000000000000000000000000000000'
$arcWeth = '0x128cC466B61f542da60c70e3aA11c10e19B84EDB'
$arcEurc = '0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1'
$arcCirBtc = '0x171A4217b86A807A64eB94757Db6849fb4bDbAA0'
$arcPermit2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3'
$arcWethStub = '0x8bcEaA40B9AcdfAedF85AdF4FF01F5Ad6517937f'
$arcV3Factory = '0xf0db7b58379503491d857dB50AC9ece64c653918'
$arcV3Router = '0x53BF6B0684Ec7eF91e1387Da3D1a1769bC5A6F77'
$arcV3Quoter = '0x7DfD4F31be6814D2906BDE155c3e1B146EAc1468'
$arcV4PoolManager = '0x8366a39CC670B4001A1121B8F6A443A643e40951'
$arcV4Router = '0x8702463e73f74d0b6765aBceb314Ef07aCb92650'
$arcV4Quoter = '0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94'
$arcV2Factory = '0x89e5DB8B5aA49aA85AC63f691524311AEB649eba'
$arcV2Router = '0x1f7d7550B1b028f7571E69A784071F0205FD2EfA'
$arcKyber = '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5'
$arcLifi = '0xA4072583658Fae592A3506A42431cb6316a8d40b'
$arcOpenOcean = '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64'
$arcZeroX = '0x0000000000001fF3684f28c67538d4D072C22734'

$arcDependencies = [ordered]@{
    USDC = $arcUsdc
    WETH = $arcWeth
    EURC = $arcEurc
    cirBTC = $arcCirBtc
    Permit2 = $arcPermit2
    Multicall3 = '0xcA11bde05977b3631167028862bE2a173976CA11'
    UnsupportedProtocolWeth9 = $arcWethStub
    UniswapV3Factory = $arcV3Factory
    UniswapV3Router = $arcV3Router
    UniswapV3Quoter = $arcV3Quoter
    UniswapV4PoolManager = $arcV4PoolManager
    UniswapV4UniversalRouter = $arcV4Router
    UniswapV4Quoter = $arcV4Quoter
    UniswapV2Factory = $arcV2Factory
    UniswapV2Router = $arcV2Router
    Kyber = $arcKyber
    LiFiArcDiamond = $arcLifi
    OpenOcean = $arcOpenOcean
    ZeroXAllowanceHolder = $arcZeroX
}

if ($RouterAddress) {
    if ($RouterAddress -notmatch '^0x[0-9a-fA-F]{40}$' -or $RouterAddress -match '^0x0{40}$') {
        throw 'RouterAddress must be a nonzero 20-byte hex address.'
    }
    $arcDependencies.Add('DustSwapSweepRouterArc', $RouterAddress)
}

Assert-ArcValue ([string](Decode-Uint (Invoke-ArcRpc -Method 'eth_chainId'))) '5042' 'Chain ID'
Write-Output "Read-only checks at Arc Mainnet block $(Decode-Uint (Invoke-ArcRpc -Method 'eth_blockNumber'))"

foreach ($entry in $arcDependencies.GetEnumerator()) {
    $code = Invoke-ArcRpc -Method 'eth_getCode' -Params @($entry.Value, 'latest')
    if ($code -notmatch '^0x[0-9a-fA-F]+$' -or $code.Length -le 2) {
        throw "No deployed contract code for $($entry.Key) at $($entry.Value)"
    }
    Write-Output "$($entry.Key) code OK: $([int](($code.Length - 2) / 2)) bytes"
}

# Verify token decimals: decimals() = 0x313ce567
Assert-ArcValue ([string](Decode-Uint (Invoke-ArcCall $arcUsdc '0x313ce567'))) '6' 'Native USDC ERC-20 decimals'
Assert-ArcValue ([string](Decode-Uint (Invoke-ArcCall $arcWeth '0x313ce567'))) '18' 'Bridged WETH decimals'
Assert-ArcValue ([string](Decode-Uint (Invoke-ArcCall $arcEurc '0x313ce567'))) '6' 'EURC decimals'
Assert-ArcValue ([string](Decode-Uint (Invoke-ArcCall $arcCirBtc '0x313ce567'))) '8' 'cirBTC decimals'

# Verify router cross-links: factory()=0xc45a0155, WETH9()=0x4aa4a4fc, WETH()=0xad5c4648, poolManager()=0xdc4c90d3
Assert-ArcValue (Decode-Address (Invoke-ArcCall $arcV3Router '0xc45a0155')) $arcV3Factory 'V3 router factory()'
Assert-ArcValue (Decode-Address (Invoke-ArcCall $arcV3Router '0x4aa4a4fc')) $arcWethStub 'V3 router WETH9() stub'
Assert-ArcValue (Decode-Address (Invoke-ArcCall $arcV3Quoter '0xc45a0155')) $arcV3Factory 'V3 quoter factory()'
Assert-ArcValue (Decode-Address (Invoke-ArcCall $arcV4Router '0xdc4c90d3')) $arcV4PoolManager 'V4 UniversalRouter poolManager()'
Assert-ArcValue (Decode-Address (Invoke-ArcCall $arcV4Quoter '0xdc4c90d3')) $arcV4PoolManager 'V4 Quoter poolManager()'
Assert-ArcValue (Decode-Address (Invoke-ArcCall $arcV2Router '0xc45a0155')) $arcV2Factory 'V2 router factory()'
Assert-ArcValue (Decode-Address (Invoke-ArcCall $arcV2Router '0xad5c4648')) $arcWethStub 'V2 router WETH() stub'

if ($RouterAddress) {
    # permit2()=0x12261ee7, weth()=0x3fc8cef3, feeBps()=0x24a9d853, paused()=0x5c975abb, owner()=0x8da5cb5b, feeCollector()=0xc415b95c
    Assert-ArcValue (Decode-Address (Invoke-ArcCall $RouterAddress '0x12261ee7')) $arcPermit2 'Sweep router permit2()'
    Assert-ArcValue (Decode-Address (Invoke-ArcCall $RouterAddress '0x3fc8cef3')) $arcWethStub 'Sweep router weth() stub'
    Assert-ArcValue ([string](Decode-Uint (Invoke-ArcCall $RouterAddress '0x24a9d853'))) '200' 'Sweep router feeBps()'
    Assert-ArcValue ([string](Decode-Uint (Invoke-ArcCall $RouterAddress '0x5c975abb'))) '0' 'Sweep router paused() == false'
    Write-Output "Sweep router owner(): $(Decode-Address (Invoke-ArcCall $RouterAddress '0x8da5cb5b'))"
    Write-Output "Sweep router feeCollector(): $(Decode-Address (Invoke-ArcCall $RouterAddress '0xc415b95c'))"

    # allowedTargets(address)=0xb8fe8d5f, allowedSpenders(address)=0xd8528af0
    $pairs = @(
        @{ Name = 'UniswapV3'; Target = $arcV3Router; Spender = $arcV3Router },
        @{ Name = 'UniswapV4'; Target = $arcV4Router; Spender = $arcPermit2 },
        @{ Name = 'UniswapV2'; Target = $arcV2Router; Spender = $arcV2Router },
        @{ Name = 'Kyber'; Target = $arcKyber; Spender = $arcKyber },
        @{ Name = 'LiFi'; Target = $arcLifi; Spender = $arcLifi },
        @{ Name = 'OpenOcean'; Target = $arcOpenOcean; Spender = $arcOpenOcean },
        @{ Name = 'ZeroX'; Target = $arcZeroX; Spender = $arcZeroX }
    )
    foreach ($p in $pairs) {
        $tArg = $p.Target.Substring(2).ToLowerInvariant().PadLeft(64, '0')
        $sArg = $p.Spender.Substring(2).ToLowerInvariant().PadLeft(64, '0')
        Assert-ArcValue ([string](Decode-Uint (Invoke-ArcCall $RouterAddress ('0xb8fe8d5f' + $tArg)))) '1' "$($p.Name) allowedTargets"
        Assert-ArcValue ([string](Decode-Uint (Invoke-ArcCall $RouterAddress ('0xd8528af0' + $sArg)))) '1' "$($p.Name) allowedSpenders"
    }
}

Write-Output 'Read-only Arc Mainnet dependency preflight passed.'

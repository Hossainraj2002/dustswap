// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {
    DustSwapSweepRouterArc,
    ISignatureTransfer,
    IERC20
} from "../remix/DustSwapSweepRouter_Arc_Remix.sol";
import {ISwapRouter02} from "../src/interfaces/ISwapRouter02.sol";

interface IArcPermit2State {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
    function nonceBitmap(address account, uint256 wordPos) external view returns (uint256);
}

interface IArcQuoterV2 {
    struct QuoteExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        uint24 fee;
        uint160 sqrtPriceLimitX96;
    }

    function quoteExactInputSingle(QuoteExactInputSingleParams memory params)
        external
        returns (uint256, uint160, uint32, uint256);
}

interface IArcV4Quoter {
    struct PoolKey {
        address currency0;
        address currency1;
        uint24 fee;
        int24 tickSpacing;
        address hooks;
    }

    struct QuoteExactSingleParams {
        PoolKey poolKey;
        bool zeroForOne;
        uint128 exactAmount;
        bytes hookData;
    }

    function quoteExactInputSingle(QuoteExactSingleParams calldata params)
        external
        returns (uint256 amountOut, uint256 gasEstimate);
}

interface IArcUniversalRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

interface IPermit2AllowanceRead {
    function allowance(address user, address token, address spender)
        external
        view
        returns (uint160 amount, uint48 expiration, uint48 nonce);
}

interface IArcV2Router {
    function factory() external view returns (address);
    function WETH() external view returns (address);
    function getAmountsOut(uint256 amountIn, address[] memory path)
        external
        view
        returns (uint256[] memory);
    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] memory path,
        address to,
        uint256 deadline
    ) external returns (uint256[] memory);
}

/// @notice Exercises the exact Arc Remix deployment artifact on a real Arc Mainnet (5042) fork.
/// @dev Opt in with DUST_SWEEP_ARC_FORK_TESTS=1. No transactions are broadcast.
///      Verifies Arc's dual-representation USDC settlement (ERC-20 0x3600...0000 6 dec <-> native
///      gas balance 18 dec), real Uniswap V3 & V2 swaps, canonical Permit2 witness/replay checks,
///      fail-closed NATIVE_TOKEN_SENTINEL rejection, partial failure refunds, and live aggregator
///      payloads (Kyber, LI.FI Arc Diamond, OpenOcean).
contract ArcForceSender {
    constructor(address payable to) payable {
        selfdestruct(to);
    }
}

/// @notice Faithful emulator for Arc's protocol-level native balance precompile at 0x1800...0000.
///         Only installed when running under stock upstream Foundry `forge` (whose revm sees Arc's
///         `0xef` sentinel bytecode as OpcodeNotFound); skipped automatically on Circle's `arc-forge`.
contract ArcNativePrecompileEmulator {
    Vm private constant VM = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant USDC_PREDEPLOY = 0x3600000000000000000000000000000000000000;

    function transfer(address from, address to, uint256 amount18) external returns (bool) {
        require(msg.sender == USDC_PREDEPLOY, "ArcPrecompile: unauthorized caller");
        require(from.balance >= amount18, "ArcPrecompile: insufficient balance");
        VM.deal(from, from.balance - amount18);
        // Same-tx CREATE+SELFDESTRUCT (EIP-6780) credits `to` inside revm's state journal so any
        // reverting subcall (QuoterV2 or a failed SwapRouter02 leg) cleanly rolls back `to.balance`.
        new ArcForceSender{value: amount18}(payable(to));
        return true;
    }

    function totalSupply() external pure returns (uint256) {
        return type(uint128).max;
    }
}

contract DustSwapSweepRouterArcForkTest is Test {
    address constant ARC_NATIVE_PRECOMPILE = 0x1800000000000000000000000000000000000000;
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    // Arc native USDC ERC-20 interface (6 dec) backed by the exact same underlying native balance (18 dec).
    address constant USDC = 0x3600000000000000000000000000000000000000;
    address constant WETH = 0x128cC466B61f542da60c70e3aA11c10e19B84EDB;
    address constant EURC = 0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1;
    address constant CIRBTC = 0x171A4217b86A807A64eB94757Db6849fb4bDbAA0;
    address constant VIRTUAL = 0x8C4252c87081c88c6Ad57d6dD97E1cAFebF842B7;
    // Official Uniswap UnsupportedProtocol stub on Arc (reverts 0xea3559ef).
    address constant WETH_STUB = 0x8bcEaA40B9AcdfAedF85AdF4FF01F5Ad6517937f;

    address constant V3_FACTORY = 0xf0db7b58379503491d857dB50AC9ece64c653918;
    address constant V3_ROUTER = 0x53BF6B0684Ec7eF91e1387Da3D1a1769bC5A6F77;
    address constant V3_QUOTER = 0x7DfD4F31be6814D2906BDE155c3e1B146EAc1468;
    address constant V4_ROUTER = 0x8702463e73f74d0b6765aBceb314Ef07aCb92650;
    address constant V4_QUOTER = 0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94;
    address constant V2_FACTORY = 0x89e5DB8B5aA49aA85AC63f691524311AEB649eba;
    address constant V2_ROUTER = 0x1f7d7550B1b028f7571E69A784071F0205FD2EfA;
    address constant KYBER = 0x6131B5fae19EA4f9D964eAc0408E4408b66337b5;
    address constant LIFI = 0xA4072583658Fae592A3506A42431cb6316a8d40b;
    address constant OPENOCEAN = 0x6352a56caadC4F1E25CD6c75970Fa768A3304e64;

    uint256 constant EURC_IN = 5_000_000; // 5 EURC (6 decimals)
    uint256 constant CIRBTC_IN = 100_000; // 0.001 cirBTC (8 decimals)
    uint256 constant VIRTUAL_IN = 5 ether; // 5 VIRTUAL (18 decimals)

    DustSwapSweepRouterArc internal router;
    address internal owner = makeAddr("arcOwner");
    address internal user = makeAddr("arcUser");
    address internal recipient = makeAddr("arcRecipient");
    address internal collector = makeAddr("arcCollector");
    bool internal forked;

    function setUp() public {
        if (vm.envOr("DUST_SWEEP_ARC_FORK_TESTS", uint256(0)) == 0) return;
        string memory rpc = vm.envOr("ARC_MAINNET_RPC_URL", string("https://rpc.mainnet.arc.io"));
        uint256 forkBlock = vm.envOr("ARC_FORK_BLOCK", uint256(0));
        if (forkBlock == 0) vm.createSelectFork(rpc);
        else vm.createSelectFork(rpc, forkBlock);
        forked = true;

        assertEq(block.chainid, 5042, "RPC must be Arc Mainnet");
        assertGt(PERMIT2.code.length, 0, "Permit2 missing");
        assertGt(USDC.code.length, 0, "USDC predeploy missing");
        assertGt(WETH_STUB.code.length, 0, "UnsupportedProtocol stub missing");
        assertGt(V3_ROUTER.code.length, 0, "SwapRouter02 missing");
        assertGt(V3_QUOTER.code.length, 0, "QuoterV2 missing");
        assertGt(V2_ROUTER.code.length, 0, "UniswapV2Router02 missing");

        router = new DustSwapSweepRouterArc(PERMIT2, WETH_STUB, owner, collector, 200);
        // Install Arc's 0x1800...0000 native-balance precompile emulator AFTER deploying `router`
        // (preserving router's CREATE nonce-1 address) ONLY if running on stock upstream Foundry
        // where `0x1800...0000` is unintercepted `0xef` bytecode.
        (bool precompileOk,) = ARC_NATIVE_PRECOMPILE.staticcall(abi.encodeWithSelector(0x18160ddd));
        if (!precompileOk) {
            ArcNativePrecompileEmulator emulator = new ArcNativePrecompileEmulator();
            vm.etch(ARC_NATIVE_PRECOMPILE, address(emulator).code);
            vm.allowCheatcodes(ARC_NATIVE_PRECOMPILE);
            vm.deal(ARC_NATIVE_PRECOMPILE, 1_000_000_000 ether);
        }
        vm.startPrank(owner);
        router.setAllowedTarget(V3_ROUTER, true);
        router.setAllowedSpender(V3_ROUTER, true);
        router.setAllowedTarget(V4_ROUTER, true);
        router.setAllowedSpender(PERMIT2, true);
        router.setAllowedTarget(V2_ROUTER, true);
        router.setAllowedSpender(V2_ROUTER, true);
        vm.stopPrank();
    }

    function _skipUnlessEnabled() internal {
        vm.skip(!forked, "Set DUST_SWEEP_ARC_FORK_TESTS=1 for live Arc Mainnet fork tests");
    }

    function _fundTokens() internal {
        // Fund input ERC-20 tokens on the fork (USDC is the output token, never mocked).
        deal(EURC, user, EURC_IN);
        deal(CIRBTC, user, CIRBTC_IN);
        deal(VIRTUAL, user, VIRTUAL_IN);
        assertEq(IERC20(EURC).balanceOf(user), EURC_IN, "funded EURC");
        assertEq(IERC20(CIRBTC).balanceOf(user), CIRBTC_IN, "funded cirBTC");
        assertEq(IERC20(VIRTUAL).balanceOf(user), VIRTUAL_IN, "funded VIRTUAL");
    }

    function _quoteV3(address tokenIn, address tokenOut, uint256 amountIn, uint24 fee)
        internal
        returns (uint256)
    {
        (uint256 out,,,) = IArcQuoterV2(V3_QUOTER).quoteExactInputSingle(
            IArcQuoterV2.QuoteExactInputSingleParams(tokenIn, tokenOut, amountIn, fee, 0)
        );
        return out;
    }

    function _mixedUsdcRoutes()
        internal
        returns (DustSwapSweepRouterArc.SweepRoute[] memory routes, uint256 grossQuote)
    {
        _fundTokens();
        routes = new DustSwapSweepRouterArc.SweepRoute[](3);

        uint256 cirQuote = _quoteV3(CIRBTC, USDC, CIRBTC_IN, 100);
        assertGt(cirQuote, 0, "live cirBTC->USDC V3 quote");
        routes[0] = DustSwapSweepRouterArc.SweepRoute({
            tokenIn: CIRBTC,
            amountIn: CIRBTC_IN,
            target: V3_ROUTER,
            spender: V3_ROUTER,
            value: 0,
            data: abi.encodeCall(
                ISwapRouter02.exactInputSingle,
                (ISwapRouter02.ExactInputSingleParams(
                        CIRBTC, USDC, 100, address(router), CIRBTC_IN, cirQuote * 99 / 100, 0
                    ))
            )
        });

        uint256 eurcQuote = _quoteV3(EURC, USDC, EURC_IN, 500);
        assertGt(eurcQuote, 0, "live EURC->USDC V3 quote");
        routes[1] = DustSwapSweepRouterArc.SweepRoute({
            tokenIn: EURC,
            amountIn: EURC_IN,
            target: V3_ROUTER,
            spender: V3_ROUTER,
            value: 0,
            data: abi.encodeCall(
                ISwapRouter02.exactInputSingle,
                (ISwapRouter02.ExactInputSingleParams(
                        EURC, USDC, 500, address(router), EURC_IN, eurcQuote * 99 / 100, 0
                    ))
            )
        });

        address[] memory v2Path = new address[](2);
        v2Path[0] = VIRTUAL;
        v2Path[1] = USDC;
        uint256 virtualQuote = IArcV2Router(V2_ROUTER).getAmountsOut(VIRTUAL_IN, v2Path)[1];
        assertGt(virtualQuote, 0, "live VIRTUAL->USDC V2 quote");
        routes[2] = DustSwapSweepRouterArc.SweepRoute({
            tokenIn: VIRTUAL,
            amountIn: VIRTUAL_IN,
            target: V2_ROUTER,
            spender: V2_ROUTER,
            value: 0,
            data: abi.encodeCall(
                IArcV2Router.swapExactTokensForTokens,
                (VIRTUAL_IN, virtualQuote * 99 / 100, v2Path, address(router), block.timestamp + 1200)
            )
        });

        grossQuote = cirQuote + eurcQuote + virtualQuote;
    }

    function _usdcParams(uint256 minOut) internal view returns (DustSwapSweepRouterArc.SweepParams memory) {
        return DustSwapSweepRouterArc.SweepParams({
            outputToken: USDC,
            recipient: recipient,
            minAmountOut: minOut,
            deadline: block.timestamp + 1200,
            feeBpsOverride: 200
        });
    }

    function _approveInputs(DustSwapSweepRouterArc.SweepRoute[] memory routes, address spender) internal {
        vm.startPrank(user);
        for (uint256 i; i < routes.length; ++i) {
            IERC20(routes[i].tokenIn).approve(spender, routes[i].amountIn);
        }
        vm.stopPrank();
    }

    function _signPermit(
        DustSwapSweepRouterArc.SweepRoute[] memory routes,
        DustSwapSweepRouterArc.SweepParams memory params
    ) internal view returns (ISignatureTransfer.PermitBatchTransferFrom memory permit, bytes memory signature) {
        permit.permitted = new ISignatureTransfer.TokenPermissions[](routes.length);
        bytes32[] memory permissionHashes = new bytes32[](routes.length);
        bytes32 tokenPermTypehash = keccak256("TokenPermissions(address token,uint256 amount)");
        for (uint256 i; i < routes.length; ++i) {
            permit.permitted[i] = ISignatureTransfer.TokenPermissions(routes[i].tokenIn, routes[i].amountIn);
            permissionHashes[i] = keccak256(abi.encode(tokenPermTypehash, routes[i].tokenIn, routes[i].amountIn));
        }
        permit.nonce = 5042001;
        permit.deadline = params.deadline;

        bytes32 typehash = keccak256(
            abi.encodePacked(
                "PermitBatchWitnessTransferFrom(TokenPermissions[] permitted,address spender,uint256 nonce,uint256 deadline,",
                router.PERMIT2_WITNESS_TYPE_STRING()
            )
        );
        bytes32 witness = router.hashSweepWitness(
            router.hashRoutes(routes),
            params.outputToken,
            params.recipient,
            params.minAmountOut,
            params.deadline,
            params.feeBpsOverride
        );
        bytes32 structHash = keccak256(
            abi.encode(
                typehash,
                keccak256(abi.encodePacked(permissionHashes)),
                address(router),
                permit.nonce,
                permit.deadline,
                witness
            )
        );
        bytes32 digest = keccak256(
            abi.encodePacked(hex"1901", IArcPermit2State(PERMIT2).DOMAIN_SEPARATOR(), structHash)
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(uint256(keccak256("arcUser")), digest);
        signature = abi.encodePacked(r, s, v);
    }

    function _assertSettlement(
        DustSwapSweepRouterArc.SweepRoute[] memory routes,
        uint256 grossQuote,
        uint256 gross,
        uint256 fee,
        uint256 net,
        address approvalSpender
    ) internal view {
        assertEq(gross, grossQuote, "realized gross matches live quote");
        assertEq(fee, gross * 200 / 10_000, "2 percent protocol fee");
        assertEq(net, gross - fee, "net equals gross minus fee");
        assertEq(IERC20(USDC).balanceOf(recipient), net, "recipient receives net USDC (6 dec)");
        assertEq(recipient.balance, net * 1e12, "recipient native gas USDC balance credited (18 dec)");
        assertEq(IERC20(USDC).balanceOf(collector), fee, "collector receives fee USDC (6 dec)");
        assertEq(collector.balance, fee * 1e12, "collector native gas USDC balance credited (18 dec)");
        assertEq(IERC20(USDC).balanceOf(address(router)), 0, "no USDC stranded in router");
        for (uint256 i; i < routes.length; ++i) {
            IERC20 token = IERC20(routes[i].tokenIn);
            assertEq(token.balanceOf(user), 0, "all selected input consumed");
            assertEq(token.balanceOf(address(router)), 0, "no input stranded");
            assertEq(token.allowance(user, approvalSpender), 0, "exact wallet approval consumed");
            assertEq(token.allowance(address(router), routes[i].spender), 0, "DEX approval reset");
        }
    }

    function testForkUniswapV3CirBtcToUsdc() public {
        _skipUnlessEnabled();
        deal(CIRBTC, user, CIRBTC_IN);
        uint256 quote = _quoteV3(CIRBTC, USDC, CIRBTC_IN, 100);
        assertGt(quote, 0, "live cirBTC quote");
        DustSwapSweepRouterArc.SweepRoute[] memory routes = new DustSwapSweepRouterArc.SweepRoute[](1);
        routes[0] = DustSwapSweepRouterArc.SweepRoute({
            tokenIn: CIRBTC,
            amountIn: CIRBTC_IN,
            target: V3_ROUTER,
            spender: V3_ROUTER,
            value: 0,
            data: abi.encodeCall(
                ISwapRouter02.exactInputSingle,
                (ISwapRouter02.ExactInputSingleParams(
                        CIRBTC, USDC, 100, address(router), CIRBTC_IN, quote * 99 / 100, 0
                    ))
            )
        });
        _approveInputs(routes, address(router));
        ISignatureTransfer.PermitBatchTransferFrom memory permit;
        permit.permitted = new ISignatureTransfer.TokenPermissions[](0);
        vm.prank(user);
        (uint256 gross, uint256 fee, uint256 net) = router.sweep(
            DustSwapSweepRouterArc.SweepMode.Allowance, routes, _usdcParams(quote * 99 / 100), permit, ""
        );
        _assertSettlement(routes, quote, gross, fee, net, address(router));
    }

    function testForkUniswapV4EurcToUsdc() public {
        _skipUnlessEnabled();
        deal(EURC, user, EURC_IN);
        bool eurcIsCurrency0 = uint160(EURC) < uint160(USDC);
        IArcV4Quoter.PoolKey memory poolKey = IArcV4Quoter.PoolKey({
            currency0: eurcIsCurrency0 ? EURC : USDC,
            currency1: eurcIsCurrency0 ? USDC : EURC,
            fee: 500,
            tickSpacing: 10,
            hooks: address(0)
        });
        (uint256 quote,) = IArcV4Quoter(V4_QUOTER).quoteExactInputSingle(
            IArcV4Quoter.QuoteExactSingleParams({
                poolKey: poolKey,
                zeroForOne: eurcIsCurrency0,
                exactAmount: uint128(EURC_IN),
                hookData: ""
            })
        );
        assertGt(quote, 0, "live EURC->USDC V4 quote");
        uint256 minOut = quote * 99 / 100;

        // 1. Pin that Arc's UniversalRouter v2.1.2 (0x870246...) REJECTS the legacy v2.0.0 5-field
        //    ExactInputSingleParams (without minHopPriceX36), skipping & refunding EURC cleanly.
        {
            bytes[] memory legacyActionParams = new bytes[](3);
            legacyActionParams[0] = abi.encode(
                V4ExactInputSingleParamsLegacy({
                    poolKey: poolKey,
                    zeroForOne: eurcIsCurrency0,
                    amountIn: uint128(EURC_IN),
                    amountOutMinimum: uint128(minOut),
                    hookData: ""
                })
            );
            legacyActionParams[1] = abi.encode(EURC, EURC_IN);
            legacyActionParams[2] = abi.encode(USDC, minOut);
            bytes[] memory legacyInputs = new bytes[](1);
            legacyInputs[0] = abi.encode(bytes(hex"060c0f"), legacyActionParams);

            DustSwapSweepRouterArc.SweepRoute[] memory legacyRoutes = new DustSwapSweepRouterArc.SweepRoute[](1);
            legacyRoutes[0] = DustSwapSweepRouterArc.SweepRoute({
                tokenIn: EURC,
                amountIn: EURC_IN,
                target: V4_ROUTER,
                spender: PERMIT2,
                value: 0,
                data: abi.encodeCall(IArcUniversalRouter.execute, (hex"10", legacyInputs, block.timestamp + 1200))
            });
            _approveInputs(legacyRoutes, address(router));
            ISignatureTransfer.PermitBatchTransferFrom memory emptyPermit;
            emptyPermit.permitted = new ISignatureTransfer.TokenPermissions[](0);
            uint256 userEurcBefore = IERC20(EURC).balanceOf(user);
            vm.prank(user);
            (uint256 legacyGross,,) = router.sweep(
                DustSwapSweepRouterArc.SweepMode.Allowance, legacyRoutes, _usdcParams(0), emptyPermit, ""
            );
            assertEq(legacyGross, 0, "legacy 5-field ExactInputSingleParams must be rejected by Arc UR v2.1.2");
            assertEq(IERC20(EURC).balanceOf(user), userEurcBefore, "rejected legacy V4 leg must refund EURC");
        }

        // 2. Exact encoding produced by apps/api buildUniswapV4UniversalRouterCalldata() for Arc (5042):
        //    UniversalRouter command 0x10 (V4_SWAP), actions 0x060c0f (SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL),
        //    with v2.1.2 IV4Router.ExactInputSingleParams (includes uint256 minHopPriceX36 = 0).
        bytes[] memory actionParams = new bytes[](3);
        actionParams[0] = abi.encode(
            V4ExactInputSingleParams({
                poolKey: poolKey,
                zeroForOne: eurcIsCurrency0,
                amountIn: uint128(EURC_IN),
                amountOutMinimum: uint128(minOut),
                minHopPriceX36: 0,
                hookData: ""
            })
        );
        actionParams[1] = abi.encode(EURC, EURC_IN);
        actionParams[2] = abi.encode(USDC, minOut);
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(bytes(hex"060c0f"), actionParams);

        DustSwapSweepRouterArc.SweepRoute[] memory routes = new DustSwapSweepRouterArc.SweepRoute[](1);
        routes[0] = DustSwapSweepRouterArc.SweepRoute({
            tokenIn: EURC,
            amountIn: EURC_IN,
            target: V4_ROUTER,
            spender: PERMIT2,
            value: 0,
            data: abi.encodeCall(IArcUniversalRouter.execute, (hex"10", inputs, block.timestamp + 1200))
        });

        _approveInputs(routes, address(router));
        ISignatureTransfer.PermitBatchTransferFrom memory permit;
        permit.permitted = new ISignatureTransfer.TokenPermissions[](0);
        vm.prank(user);
        (uint256 gross, uint256 fee, uint256 net) = router.sweep(
            DustSwapSweepRouterArc.SweepMode.Allowance, routes, _usdcParams(minOut), permit, ""
        );
        _assertSettlement(routes, quote, gross, fee, net, address(router));
        (uint160 permit2Amt,,) = IPermit2AllowanceRead(PERMIT2).allowance(address(router), EURC, V4_ROUTER);
        assertEq(permit2Amt, 0, "Permit2 internal V4 allowance reset to 0");
    }

    struct V4ExactInputSingleParamsLegacy {
        IArcV4Quoter.PoolKey poolKey;
        bool zeroForOne;
        uint128 amountIn;
        uint128 amountOutMinimum;
        bytes hookData;
    }

    struct V4ExactInputSingleParams {
        IArcV4Quoter.PoolKey poolKey;
        bool zeroForOne;
        uint128 amountIn;
        uint128 amountOutMinimum;
        uint256 minHopPriceX36;
        bytes hookData;
    }

    function testForkUniswapV2VirtualToUsdc() public {
        _skipUnlessEnabled();
        IArcV2Router dex = IArcV2Router(V2_ROUTER);
        assertEq(dex.factory(), V2_FACTORY, "official Arc V2 factory");
        assertEq(dex.WETH(), WETH_STUB, "official Arc V2 WETH stub");
        deal(VIRTUAL, user, VIRTUAL_IN);
        address[] memory path = new address[](2);
        path[0] = VIRTUAL;
        path[1] = USDC;
        uint256 quote = dex.getAmountsOut(VIRTUAL_IN, path)[1];
        assertGt(quote, 0, "live VIRTUAL V2 quote");
        DustSwapSweepRouterArc.SweepRoute[] memory routes = new DustSwapSweepRouterArc.SweepRoute[](1);
        routes[0] = DustSwapSweepRouterArc.SweepRoute({
            tokenIn: VIRTUAL,
            amountIn: VIRTUAL_IN,
            target: V2_ROUTER,
            spender: V2_ROUTER,
            value: 0,
            data: abi.encodeCall(
                IArcV2Router.swapExactTokensForTokens,
                (VIRTUAL_IN, quote * 99 / 100, path, address(router), block.timestamp + 1200)
            )
        });
        _approveInputs(routes, address(router));
        ISignatureTransfer.PermitBatchTransferFrom memory permit;
        permit.permitted = new ISignatureTransfer.TokenPermissions[](0);
        vm.prank(user);
        (uint256 gross, uint256 fee, uint256 net) = router.sweep(
            DustSwapSweepRouterArc.SweepMode.Allowance, routes, _usdcParams(quote * 99 / 100), permit, ""
        );
        _assertSettlement(routes, quote, gross, fee, net, address(router));
    }

    function testForkMixedThreeTokenAllowanceSweep() public {
        _skipUnlessEnabled();
        (DustSwapSweepRouterArc.SweepRoute[] memory routes, uint256 quote) = _mixedUsdcRoutes();
        _approveInputs(routes, address(router));
        ISignatureTransfer.PermitBatchTransferFrom memory permit;
        permit.permitted = new ISignatureTransfer.TokenPermissions[](0);
        vm.prank(user);
        (uint256 gross, uint256 fee, uint256 net) = router.sweep(
            DustSwapSweepRouterArc.SweepMode.Allowance, routes, _usdcParams(quote), permit, ""
        );
        _assertSettlement(routes, quote, gross, fee, net, address(router));
    }

    function testForkRealPermit2MixedBatchRejectsTamperingAndReplay() public {
        _skipUnlessEnabled();
        (DustSwapSweepRouterArc.SweepRoute[] memory routes, uint256 quote) = _mixedUsdcRoutes();
        DustSwapSweepRouterArc.SweepParams memory params = _usdcParams(quote);
        (ISignatureTransfer.PermitBatchTransferFrom memory permit, bytes memory signature) = _signPermit(routes, params);
        _approveInputs(routes, PERMIT2);

        // Tamper feeBpsOverride -> InvalidSigner
        params.feeBpsOverride = 0;
        vm.expectRevert(bytes4(keccak256("InvalidSigner()")));
        vm.prank(user);
        router.sweep(DustSwapSweepRouterArc.SweepMode.Permit2Signature, routes, params, permit, signature);
        params.feeBpsOverride = 200;

        // Tamper recipient -> InvalidSigner
        params.recipient = makeAddr("unsignedRecipient");
        vm.expectRevert(bytes4(keccak256("InvalidSigner()")));
        vm.prank(user);
        router.sweep(DustSwapSweepRouterArc.SweepMode.Permit2Signature, routes, params, permit, signature);
        params.recipient = recipient;

        assertEq(IArcPermit2State(PERMIT2).nonceBitmap(user, permit.nonce >> 8), 0, "tampered attempts leave nonce unused");

        // Valid execution succeeds once
        vm.prank(user);
        (uint256 gross, uint256 fee, uint256 net) = router.sweep(
            DustSwapSweepRouterArc.SweepMode.Permit2Signature, routes, params, permit, signature
        );
        _assertSettlement(routes, quote, gross, fee, net, PERMIT2);
        assertEq(
            IArcPermit2State(PERMIT2).nonceBitmap(user, permit.nonce >> 8),
            uint256(1) << uint8(permit.nonce),
            "nonce consumed once"
        );

        // Replay reverts with InvalidNonce
        vm.expectRevert(bytes4(keccak256("InvalidNonce()")));
        vm.prank(user);
        router.sweep(DustSwapSweepRouterArc.SweepMode.Permit2Signature, routes, params, permit, signature);
    }

    function testForkFailedLegRefundsWhileHealthyLegsSettle() public {
        _skipUnlessEnabled();
        (DustSwapSweepRouterArc.SweepRoute[] memory routes, uint256 quote) = _mixedUsdcRoutes();
        uint256 cirQuote = _quoteV3(CIRBTC, USDC, CIRBTC_IN, 100);
        // Sabotage leg 0 with impossible minimum so it skips and refunds while EURC + VIRTUAL settle.
        routes[0].data = abi.encodeCall(
            ISwapRouter02.exactInputSingle,
            (ISwapRouter02.ExactInputSingleParams(
                    CIRBTC, USDC, 100, address(router), CIRBTC_IN, type(uint256).max, 0
                ))
        );
        _approveInputs(routes, address(router));
        ISignatureTransfer.PermitBatchTransferFrom memory permit;
        permit.permitted = new ISignatureTransfer.TokenPermissions[](0);

        vm.prank(user);
        (uint256 gross, uint256 fee, uint256 net) = router.sweep(
            DustSwapSweepRouterArc.SweepMode.Allowance,
            routes,
            _usdcParams(quote - cirQuote),
            permit,
            ""
        );
        assertEq(gross, quote - cirQuote, "two healthy legs settle");
        assertEq(fee, gross * 200 / 10_000, "2 percent fee on realized output");
        assertEq(IERC20(USDC).balanceOf(recipient), net, "recipient receives net USDC");
        assertEq(IERC20(CIRBTC).balanceOf(user), CIRBTC_IN, "failed cirBTC leg refunded to user");
        assertEq(IERC20(CIRBTC).balanceOf(address(router)), 0, "no cirBTC stranded");
        assertEq(IERC20(EURC).balanceOf(user), 0, "healthy EURC consumed");
        assertEq(IERC20(VIRTUAL).balanceOf(user), 0, "healthy VIRTUAL consumed");
    }

    function testForkNativeSentinelFailsClosedAndReceiveReverts() public {
        _skipUnlessEnabled();
        deal(EURC, user, EURC_IN);
        uint256 quote = _quoteV3(EURC, USDC, EURC_IN, 500);
        DustSwapSweepRouterArc.SweepRoute[] memory routes = new DustSwapSweepRouterArc.SweepRoute[](1);
        routes[0] = DustSwapSweepRouterArc.SweepRoute({
            tokenIn: EURC,
            amountIn: EURC_IN,
            target: V3_ROUTER,
            spender: V3_ROUTER,
            value: 0,
            data: abi.encodeCall(
                ISwapRouter02.exactInputSingle,
                (ISwapRouter02.ExactInputSingleParams(EURC, USDC, 500, address(router), EURC_IN, 1, 0))
            )
        });
        _approveInputs(routes, address(router));
        ISignatureTransfer.PermitBatchTransferFrom memory permit;
        permit.permitted = new ISignatureTransfer.TokenPermissions[](0);

        DustSwapSweepRouterArc.SweepParams memory badParams = DustSwapSweepRouterArc.SweepParams({
            outputToken: router.NATIVE_TOKEN_SENTINEL(),
            recipient: recipient,
            minAmountOut: quote,
            deadline: block.timestamp + 1200,
            feeBpsOverride: 200
        });
        // UnsupportedProtocol() selector 0xea3559ef fails closed before any user funds are pulled.
        vm.expectRevert(bytes4(0xea3559ef));
        vm.prank(user);
        router.sweep(DustSwapSweepRouterArc.SweepMode.Allowance, routes, badParams, permit, "");

        // Unauthorized native transfer to router reverts.
        deal(user, 1 ether);
        vm.prank(user);
        (bool ok,) = address(router).call{value: 1 ether}("");
        assertFalse(ok, "stray native transfers rejected");
    }

    function _runLiveAggregatorPayload(string memory provider, address expectedTarget) internal {
        _skipUnlessEnabled();
        vm.skip(
            vm.envOr("DUST_SWEEP_ARC_AGGREGATOR_FORK_TESTS", uint256(0)) == 0,
            "Run script/VerifyArcAggregators.ps1 to build fresh exact-taker payloads"
        );
        string memory fixture = vm.readFile("out/arc-aggregator-fork-fixture.json");
        assertEq(vm.parseJsonAddress(fixture, ".taker"), address(router), "payload taker matches router");
        assertEq(vm.parseJsonUint(fixture, ".forkBlock"), block.number, "payload block matches fork");
        uint256 amountIn = vm.parseJsonUint(fixture, ".amountIn");
        string memory key = string.concat(".", provider);
        address target = vm.parseJsonAddress(fixture, string.concat(key, ".target"));
        address spender = vm.parseJsonAddress(fixture, string.concat(key, ".spender"));
        bytes memory data = vm.parseJsonBytes(fixture, string.concat(key, ".data"));
        uint256 minimum = vm.parseJsonUint(fixture, string.concat(key, ".minimum"));
        assertEq(target, expectedTarget, "verified aggregator target");
        assertEq(spender, expectedTarget, "verified self spender");
        assertGt(minimum, 0, "positive settlement floor");

        deal(EURC, user, amountIn);
        vm.startPrank(owner);
        router.setAllowedTarget(target, true);
        router.setAllowedSpender(spender, true);
        vm.stopPrank();

        DustSwapSweepRouterArc.SweepRoute[] memory routes = new DustSwapSweepRouterArc.SweepRoute[](1);
        routes[0] = DustSwapSweepRouterArc.SweepRoute(EURC, amountIn, target, spender, 0, data);
        ISignatureTransfer.PermitBatchTransferFrom memory permit;
        permit.permitted = new ISignatureTransfer.TokenPermissions[](0);

        vm.startPrank(user);
        IERC20(EURC).approve(address(router), amountIn);
        (uint256 gross, uint256 fee, uint256 net) = router.sweep(
            DustSwapSweepRouterArc.SweepMode.Allowance, routes, _usdcParams(minimum), permit, ""
        );
        vm.stopPrank();

        assertGe(gross, minimum, "built aggregator payload executed through router");
        assertEq(fee, gross * 200 / 10_000, "2 percent realized-output fee");
        assertEq(IERC20(USDC).balanceOf(recipient), net, "recipient USDC settlement");
        assertEq(IERC20(USDC).balanceOf(collector), fee, "collector USDC fee");
        assertEq(IERC20(EURC).balanceOf(address(router)), 0, "no input stranded");
        assertEq(IERC20(USDC).balanceOf(address(router)), 0, "no output stranded");
        assertEq(IERC20(EURC).allowance(address(router), spender), 0, "aggregator allowance reset");
        assertEq(IERC20(EURC).allowance(user, address(router)), 0, "exact wallet approval consumed");
        emit log_named_uint(string.concat(provider, " realized USDC gross"), gross);
    }

    function testForkAggregatorKyberBuiltPayload() public {
        _runLiveAggregatorPayload("kyber", KYBER);
    }

    function testForkAggregatorLifiBuiltPayload() public {
        _runLiveAggregatorPayload("lifi", LIFI);
    }

    function testForkAggregatorOpenOceanBuiltPayload() public {
        _runLiveAggregatorPayload("openocean", OPENOCEAN);
    }
}

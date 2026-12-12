// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test, Vm} from "forge-std/Test.sol";
import {
    DustSwapSweepRouterArc,
    ISignatureTransfer,
    IERC20
} from "../remix/DustSwapSweepRouter_Arc_Remix.sol";
import {ISwapRouter02} from "../src/interfaces/ISwapRouter02.sol";
import {IArcQuoterV2, IArcV2Router} from "./DustSwapSweepRouterArcFork.t.sol";

/// @notice Exercises the ACTUAL deployed Arc Mainnet router without deploying a replacement or
///         impersonating/modifying its owner allowlists. Opt in with DUST_SWEEP_ARC_DEPLOYED_FORK_TESTS=1
///         and DUST_SWEEP_ARC_ROUTER_ADDRESS=0x...
contract ArcDeployedForceSender {
    constructor(address payable to) payable {
        selfdestruct(to);
    }
}

contract ArcDeployedNativePrecompileEmulator {
    Vm private constant VM = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant USDC_PREDEPLOY = 0x3600000000000000000000000000000000000000;

    function transfer(address from, address to, uint256 amount18) external returns (bool) {
        require(msg.sender == USDC_PREDEPLOY, "ArcPrecompile: unauthorized caller");
        require(from.balance >= amount18, "ArcPrecompile: insufficient balance");
        VM.deal(from, from.balance - amount18);
        new ArcDeployedForceSender{value: amount18}(payable(to));
        return true;
    }

    function totalSupply() external pure returns (uint256) {
        return type(uint128).max;
    }
}

contract DustSwapSweepRouterArcDeployedForkTest is Test {
    address constant ARC_NATIVE_PRECOMPILE = 0x1800000000000000000000000000000000000000;
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address constant WETH_STUB = 0x8bcEaA40B9AcdfAedF85AdF4FF01F5Ad6517937f;
    address constant USDC = 0x3600000000000000000000000000000000000000;
    address constant EURC = 0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1;
    address constant CIRBTC = 0x171A4217b86A807A64eB94757Db6849fb4bDbAA0;
    address constant VIRTUAL = 0x8C4252c87081c88c6Ad57d6dD97E1cAFebF842B7;

    address constant V3_ROUTER = 0x53BF6B0684Ec7eF91e1387Da3D1a1769bC5A6F77;
    address constant V3_QUOTER = 0x7DfD4F31be6814D2906BDE155c3e1B146EAc1468;
    address constant V4_ROUTER = 0x8702463e73f74d0b6765aBceb314Ef07aCb92650;
    address constant V2_ROUTER = 0x1f7d7550B1b028f7571E69A784071F0205FD2EfA;
    address constant KYBER = 0x6131B5fae19EA4f9D964eAc0408E4408b66337b5;
    address constant LIFI = 0xA4072583658Fae592A3506A42431cb6316a8d40b;
    address constant OPENOCEAN = 0x6352a56caadC4F1E25CD6c75970Fa768A3304e64;

    DustSwapSweepRouterArc internal router;
    address internal user = makeAddr("deployedArcUser");
    address internal recipient = makeAddr("deployedArcRecipient");
    bool internal forked;

    function setUp() public {
        if (vm.envOr("DUST_SWEEP_ARC_DEPLOYED_FORK_TESTS", uint256(0)) == 0) return;
        address deployed = vm.envOr("DUST_SWEEP_ARC_ROUTER_ADDRESS", address(0));
        require(deployed != address(0), "Set DUST_SWEEP_ARC_ROUTER_ADDRESS");
        string memory rpc = vm.envOr("ARC_MAINNET_RPC_URL", string("https://rpc.mainnet.arc.io"));
        uint256 forkBlock = vm.envOr("ARC_FORK_BLOCK", uint256(0));
        if (forkBlock == 0) vm.createSelectFork(rpc);
        else vm.createSelectFork(rpc, forkBlock);
        forked = true;

        assertEq(block.chainid, 5042);
        assertGt(deployed.code.length, 0, "deployed Arc router must have code");
        router = DustSwapSweepRouterArc(payable(deployed));
        assertEq(address(router.permit2()), PERMIT2);
        assertEq(address(router.weth()), WETH_STUB);
        assertEq(router.feeBps(), 200);
        assertFalse(router.paused());

        assertTrue(router.allowedTargets(V3_ROUTER) && router.allowedSpenders(V3_ROUTER), "V3 allowlist");
        assertTrue(router.allowedTargets(V4_ROUTER) && router.allowedSpenders(PERMIT2), "V4 allowlist");
        assertTrue(router.allowedTargets(V2_ROUTER) && router.allowedSpenders(V2_ROUTER), "V2 allowlist");
        assertTrue(router.allowedTargets(KYBER) && router.allowedSpenders(KYBER), "Kyber allowlist");
        assertTrue(router.allowedTargets(LIFI) && router.allowedSpenders(LIFI), "LI.FI allowlist");
        assertTrue(router.allowedTargets(OPENOCEAN) && router.allowedSpenders(OPENOCEAN), "OpenOcean allowlist");
        (bool precompileOk,) = ARC_NATIVE_PRECOMPILE.staticcall(abi.encodeWithSelector(0x18160ddd));
        if (!precompileOk) {
            ArcDeployedNativePrecompileEmulator emulator = new ArcDeployedNativePrecompileEmulator();
            vm.etch(ARC_NATIVE_PRECOMPILE, address(emulator).code);
            vm.allowCheatcodes(ARC_NATIVE_PRECOMPILE);
            vm.deal(ARC_NATIVE_PRECOMPILE, 1_000_000_000 ether);
        }
    }

    function _skipUnlessEnabled() internal {
        vm.skip(!forked, "Set DUST_SWEEP_ARC_DEPLOYED_FORK_TESTS=1 for deployed Arc router checks");
    }

    function testDeployedMixedThreeTokenSweep() public {
        _skipUnlessEnabled();
        DustSwapSweepRouterArc.SweepRoute[] memory routes = new DustSwapSweepRouterArc.SweepRoute[](3);
        uint256 totalQuote;
        {
            uint256 cirIn = 100_000;
            deal(CIRBTC, user, cirIn);
            (uint256 cirQuote,,,) = IArcQuoterV2(V3_QUOTER).quoteExactInputSingle(
                IArcQuoterV2.QuoteExactInputSingleParams(CIRBTC, USDC, cirIn, 100, 0)
            );
            totalQuote += cirQuote;
            routes[0] = DustSwapSweepRouterArc.SweepRoute(
                CIRBTC, cirIn, V3_ROUTER, V3_ROUTER, 0,
                abi.encodeCall(ISwapRouter02.exactInputSingle, (ISwapRouter02.ExactInputSingleParams(CIRBTC, USDC, 100, address(router), cirIn, cirQuote * 99 / 100, 0)))
            );
            vm.prank(user);
            IERC20(CIRBTC).approve(address(router), cirIn);
        }
        {
            uint256 eurcIn = 5_000_000;
            deal(EURC, user, eurcIn);
            (uint256 eurcQuote,,,) = IArcQuoterV2(V3_QUOTER).quoteExactInputSingle(
                IArcQuoterV2.QuoteExactInputSingleParams(EURC, USDC, eurcIn, 500, 0)
            );
            totalQuote += eurcQuote;
            routes[1] = DustSwapSweepRouterArc.SweepRoute(
                EURC, eurcIn, V3_ROUTER, V3_ROUTER, 0,
                abi.encodeCall(ISwapRouter02.exactInputSingle, (ISwapRouter02.ExactInputSingleParams(EURC, USDC, 500, address(router), eurcIn, eurcQuote * 99 / 100, 0)))
            );
            vm.prank(user);
            IERC20(EURC).approve(address(router), eurcIn);
        }
        {
            uint256 virtIn = 5 ether;
            deal(VIRTUAL, user, virtIn);
            address[] memory v2Path = new address[](2);
            v2Path[0] = VIRTUAL;
            v2Path[1] = USDC;
            uint256 virtQuote = IArcV2Router(V2_ROUTER).getAmountsOut(virtIn, v2Path)[1];
            totalQuote += virtQuote;
            routes[2] = DustSwapSweepRouterArc.SweepRoute(
                VIRTUAL, virtIn, V2_ROUTER, V2_ROUTER, 0,
                abi.encodeCall(IArcV2Router.swapExactTokensForTokens, (virtIn, virtQuote * 99 / 100, v2Path, address(router), block.timestamp + 1200))
            );
            vm.prank(user);
            IERC20(VIRTUAL).approve(address(router), virtIn);
        }

        uint256 collectorBefore = IERC20(USDC).balanceOf(router.feeCollector());
        uint256 recipientBefore = IERC20(USDC).balanceOf(recipient);
        uint256 routerUsdcBefore = IERC20(USDC).balanceOf(address(router));
        ISignatureTransfer.PermitBatchTransferFrom memory permit;
        permit.permitted = new ISignatureTransfer.TokenPermissions[](0);

        vm.prank(user);
        (uint256 gross, uint256 fee, uint256 net) = router.sweep(
            DustSwapSweepRouterArc.SweepMode.Allowance,
            routes,
            DustSwapSweepRouterArc.SweepParams(USDC, recipient, totalQuote, block.timestamp + 1200, 200),
            permit,
            ""
        );

        assertEq(gross, totalQuote);
        assertEq(fee, gross * 200 / 10_000);
        assertEq(IERC20(USDC).balanceOf(recipient) - recipientBefore, net);
        assertEq(IERC20(USDC).balanceOf(router.feeCollector()) - collectorBefore, fee);
        assertEq(IERC20(USDC).balanceOf(address(router)), routerUsdcBefore);
    }

    function _runDeployedAggregator(string memory provider, address expectedTarget) internal {
        _skipUnlessEnabled();
        vm.skip(
            vm.envOr("DUST_SWEEP_ARC_DEPLOYED_AGGREGATOR_FORK_TESTS", uint256(0)) == 0,
            "Run script/VerifyArcAggregators.ps1 -RouterAddress 0x..."
        );
        string memory fixture = vm.readFile("out/arc-deployed-aggregator-fixture.json");
        assertEq(vm.parseJsonAddress(fixture, ".taker"), address(router));
        assertEq(vm.parseJsonUint(fixture, ".forkBlock"), block.number);
        uint256 amountIn = vm.parseJsonUint(fixture, ".amountIn");
        string memory key = string.concat(".", provider);
        address target = vm.parseJsonAddress(fixture, string.concat(key, ".target"));
        address spender = vm.parseJsonAddress(fixture, string.concat(key, ".spender"));
        bytes memory data = vm.parseJsonBytes(fixture, string.concat(key, ".data"));
        uint256 minimum = vm.parseJsonUint(fixture, string.concat(key, ".minimum"));
        assertEq(target, expectedTarget);
        assertEq(spender, expectedTarget);

        deal(EURC, user, amountIn);
        uint256 collectorBefore = IERC20(USDC).balanceOf(router.feeCollector());
        uint256 recipientBefore = IERC20(USDC).balanceOf(recipient);
        DustSwapSweepRouterArc.SweepRoute[] memory routes = new DustSwapSweepRouterArc.SweepRoute[](1);
        routes[0] = DustSwapSweepRouterArc.SweepRoute(EURC, amountIn, target, spender, 0, data);
        ISignatureTransfer.PermitBatchTransferFrom memory permit;
        permit.permitted = new ISignatureTransfer.TokenPermissions[](0);

        vm.startPrank(user);
        IERC20(EURC).approve(address(router), amountIn);
        (uint256 gross, uint256 fee, uint256 net) = router.sweep(
            DustSwapSweepRouterArc.SweepMode.Allowance,
            routes,
            DustSwapSweepRouterArc.SweepParams(USDC, recipient, minimum, block.timestamp + 1200, 200),
            permit,
            ""
        );
        vm.stopPrank();

        assertGe(gross, minimum);
        assertEq(IERC20(USDC).balanceOf(recipient) - recipientBefore, net);
        assertEq(IERC20(USDC).balanceOf(router.feeCollector()) - collectorBefore, fee);
    }

    function testDeployedAggregatorKyber() public {
        _runDeployedAggregator("kyber", KYBER);
    }

    function testDeployedAggregatorLifi() public {
        _runDeployedAggregator("lifi", LIFI);
    }

    function testDeployedAggregatorOpenOcean() public {
        _runDeployedAggregator("openocean", OPENOCEAN);
    }
}

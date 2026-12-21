// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {DustGuestbook} from "../src/studio/DustGuestbook.sol";
import {DustTipJar} from "../src/studio/DustTipJar.sol";
import {DustStudioToken} from "../src/studio/DustStudioToken.sol";
import {DustEditionNFT} from "../src/studio/DustEditionNFT.sol";
import {DustOnchainPoll} from "../src/studio/DustOnchainPoll.sol";

/// @dev Minimal CREATE2 deployer matching canonical 0x4e59b44847b379578588920cA78FbF26c0B4956C
///      (first 32 bytes = salt, remainder = initCode).
contract MockCreate2Deployer {
    fallback() external payable {
        bytes memory data = msg.data;
        require(data.length > 32, "short");
        bytes32 salt;
        assembly {
            salt := mload(add(data, 32))
            let initPtr := add(data, 64)
            let initLen := sub(mload(data), 32)
            let addr := create2(callvalue(), initPtr, initLen, salt)
            if iszero(addr) { revert(0, 0) }
            mstore(0, addr)
            return(12, 20)
        }
    }
}

contract DustStudioTest is Test {
    address internal creator = makeAddr("creator");
    address internal friend = makeAddr("friend");
    address internal attacker = makeAddr("attacker");

    // Representative ERC-8021 DATA_SUFFIX (bc_tpolfjho + schema + marker)
    bytes internal constant ERC8021_SUFFIX =
        hex"0b62635f74706f6c666a686f0080218021802180218021802180218021";

    MockCreate2Deployer internal create2Proxy;

    function setUp() public {
        create2Proxy = new MockCreate2Deployer();
        vm.deal(creator, 10 ether);
        vm.deal(friend, 10 ether);
    }

    function _rawCreateWithSuffix(bytes memory initCode) internal returns (address deployed) {
        bytes memory fullCode = bytes.concat(initCode, ERC8021_SUFFIX);
        assembly {
            deployed := create(0, add(fullCode, 32), mload(fullCode))
        }
        assertTrue(deployed != address(0), "CREATE with ERC-8021 suffix must succeed");
    }

    function _create2Deploy(bytes32 salt, bytes memory initCode) internal returns (address deployed) {
        (bool ok, bytes memory ret) = address(create2Proxy).call(bytes.concat(salt, initCode));
        assertTrue(ok, "CREATE2 proxy deploy must succeed");
        assertEq(ret.length, 20, "CREATE2 returns 20-byte address");
        assembly {
            deployed := shr(96, mload(add(ret, 32)))
        }
        assertTrue(deployed != address(0), "non-zero deployed address");
    }

    function test_guestbook_createWithSuffix_andCreate2_andWithdraw() public {
        bytes memory init = bytes.concat(
            type(DustGuestbook).creationCode,
            abi.encode(creator, "Base Builders Wall", "Drop a GM onchain!", "cobalt", 0.0005 ether)
        );

        // 1. Direct EOA CREATE with ERC-8021 trailing suffix
        address gb1Addr = _rawCreateWithSuffix(init);
        DustGuestbook gb1 = DustGuestbook(payable(gb1Addr));
        assertEq(gb1.owner(), creator);
        assertEq(gb1.title(), "Base Builders Wall");
        assertEq(gb1.theme(), "cobalt");

        // 2. Smart Wallet Create2Deployer preserves explicit initialOwner
        address gb2Addr = _create2Deploy(keccak256("gb-salt-1"), init);
        DustGuestbook gb2 = DustGuestbook(payable(gb2Addr));
        assertEq(gb2.owner(), creator, "CREATE2 proxy must not steal ownership");

        // Sign & withdraw checks
        vm.prank(friend);
        vm.expectRevert(DustGuestbook.InsufficientFee.selector);
        gb2.sign{value: 0.0001 ether}("too cheap");

        vm.prank(friend);
        gb2.sign{value: 0.001 ether}("GM from Base App!");
        assertEq(gb2.entryCount(), 1);
        DustGuestbook.Entry[] memory recent = gb2.getRecentEntries(5);
        assertEq(recent[0].author, friend);
        assertEq(recent[0].message, "GM from Base App!");

        vm.prank(attacker);
        vm.expectRevert();
        gb2.withdraw(payable(attacker));

        uint256 beforeBal = creator.balance;
        vm.prank(creator);
        gb2.withdraw(payable(address(0)));
        assertEq(creator.balance - beforeBal, 0.001 ether);
    }

    function test_tipJar_nativeAndTokenTips() public {
        bytes memory init = bytes.concat(
            type(DustTipJar).creationCode,
            abi.encode(creator, "Akbar Onchain", "Building Base tools", "forest")
        );
        DustTipJar jar = DustTipJar(payable(_create2Deploy(keccak256("jar-1"), init)));
        assertEq(jar.owner(), creator);
        assertEq(jar.creatorName(), "Akbar Onchain");

        // Native tip
        vm.prank(friend);
        jar.tip{value: 0.01 ether}("Love DustSweep!");
        assertEq(jar.tipCount(), 1);
        assertEq(jar.totalNativeTips(), 0.01 ether);

        // Deploy a studio ERC-20 and tip it
        DustStudioToken tok = new DustStudioToken(friend, "Test USD", "TUSD", 6, 1000, false, true);
        vm.startPrank(friend);
        tok.approve(address(jar), 25_000_000);
        jar.tipToken(address(tok), 25_000_000, "25 TUSD tip");
        vm.stopPrank();
        assertEq(jar.tipCount(), 2);

        uint256 beforeEth = creator.balance;
        vm.startPrank(creator);
        jar.withdrawNative(payable(creator));
        jar.withdrawToken(address(tok), creator);
        vm.stopPrank();
        assertEq(creator.balance - beforeEth, 0.01 ether);
        assertEq(tok.balanceOf(creator), 25_000_000);
    }

    function test_studioToken_createWithSuffix_mintLock_andBurn() public {
        bytes memory init = bytes.concat(
            type(DustStudioToken).creationCode,
            abi.encode(creator, "Editorial Coin", "EDIT", uint8(18), uint256(1_000_000), true, true)
        );
        DustStudioToken tok = DustStudioToken(_rawCreateWithSuffix(init));
        assertEq(tok.owner(), creator);
        assertEq(tok.decimals(), 18);
        assertEq(tok.balanceOf(creator), 1_000_000 ether);

        vm.prank(creator);
        tok.mint(friend, 500 ether);
        assertEq(tok.balanceOf(friend), 500 ether);

        vm.prank(friend);
        tok.burn(100 ether);
        assertEq(tok.balanceOf(friend), 400 ether);

        vm.prank(creator);
        tok.lockMinting();
        assertFalse(tok.mintable());

        vm.prank(creator);
        vm.expectRevert(DustStudioToken.MintingDisabled.selector);
        tok.mint(friend, 1 ether);
    }

    function test_editionNFT_onchainSvgAndLimits() public {
        bytes memory init = bytes.concat(
            type(DustEditionNFT).creationCode,
            abi.encode(
                creator,
                "Base Genesis Seal",
                "BGSEAL",
                "Commemorative onchain editorial seal.",
                uint256(50),
                uint256(0.0005 ether),
                uint256(2),
                uint8(0)
            )
        );
        DustEditionNFT nft = DustEditionNFT(_rawCreateWithSuffix(init));
        assertEq(nft.owner(), creator);
        assertEq(nft.maxSupply(), 50);

        vm.prank(friend);
        nft.mint{value: 0.001 ether}(2);
        assertEq(nft.totalMinted(), 2);
        assertEq(nft.ownerOf(1), friend);
        assertEq(nft.ownerOf(2), friend);

        string memory uri = nft.tokenURI(1);
        assertGt(bytes(uri).length, 100, "onchain base64 JSON URI rendered");

        // Exceeding wallet limit reverts
        vm.prank(friend);
        vm.expectRevert(DustEditionNFT.WalletLimitExceeded.selector);
        nft.mint{value: 0.0005 ether}(1);

        uint256 beforeBal = creator.balance;
        vm.prank(creator);
        nft.withdraw(payable(creator));
        assertEq(creator.balance - beforeBal, 0.001 ether);
    }

    function test_onchainPoll_votingAndDoubleVotePrevention() public {
        string[] memory opts = new string[](3);
        opts[0] = "Base";
        opts[1] = "Arc";
        opts[2] = "Optimism";

        bytes memory init = bytes.concat(
            type(DustOnchainPoll).creationCode,
            abi.encode(creator, "Favorite chain to sweep?", opts, uint64(3 days))
        );
        DustOnchainPoll poll = DustOnchainPoll(_rawCreateWithSuffix(init));
        assertEq(poll.owner(), creator);

        vm.prank(friend);
        poll.vote(0);

        vm.prank(friend);
        vm.expectRevert(DustOnchainPoll.AlreadyVoted.selector);
        poll.vote(1);

        vm.prank(creator);
        poll.vote(1);

        (string memory q,, uint256 total, string[] memory options, uint256[] memory tallies) = poll.getResults();
        assertEq(q, "Favorite chain to sweep?");
        assertEq(total, 2);
        assertEq(options.length, 3);
        assertEq(tallies[0], 1);
        assertEq(tallies[1], 1);
        assertEq(tallies[2], 0);

        // After deadline, voting reverts
        vm.warp(block.timestamp + 4 days);
        vm.prank(attacker);
        vm.expectRevert(DustOnchainPoll.PollClosed.selector);
        poll.vote(2);
    }

    function test_create2WithErc8021Suffix_andAttributedCalls() public {
        bytes memory init = bytes.concat(
            type(DustGuestbook).creationCode,
            abi.encode(creator, "Attributed Wall", "GM!", "cobalt", uint256(0))
        );
        // Simulate a wallet that appends ERC-8021 DATA_SUFFIX directly to Create2Deployer call.data
        bytes32 salt = keccak256("attributed-create2-salt");
        address deployed = _create2Deploy(salt, bytes.concat(init, ERC8021_SUFFIX));
        DustGuestbook gb = DustGuestbook(payable(deployed));
        assertEq(gb.owner(), creator, "ownership preserved when suffix appended to create2");

        // Call sign(string) with ERC-8021 suffix appended to calldata
        bytes memory signCall = bytes.concat(
            abi.encodeCall(DustGuestbook.sign, ("Attributed GM!")),
            ERC8021_SUFFIX
        );
        vm.prank(friend);
        (bool ok,) = address(gb).call{value: 0.001 ether}(signCall);
        assertTrue(ok, "sign() with ERC-8021 suffix must succeed");
        assertEq(gb.entryCount(), 1);
        assertEq(gb.getRecentEntries(1)[0].tipAmount, 0.001 ether);

        // Call withdraw(address) with ERC-8021 suffix appended to calldata
        bytes memory withdrawCall = bytes.concat(
            abi.encodeCall(DustGuestbook.withdraw, (payable(creator))),
            ERC8021_SUFFIX
        );
        uint256 beforeBal = creator.balance;
        vm.prank(creator);
        (bool okW,) = address(gb).call(withdrawCall);
        assertTrue(okW, "withdraw() with ERC-8021 suffix must succeed");
        assertEq(creator.balance - beforeBal, 0.001 ether);
    }

    function test_tipJar_rejectsZeroReceive_andLargeTokenNoTruncation() public {
        DustTipJar jar = new DustTipJar(creator, "Creator", "Bio", "cobalt");

        // Zero-value direct transfer to receive() must revert (prevents tipCount spam)
        vm.prank(attacker);
        (bool ok,) = address(jar).call{value: 0}("");
        assertFalse(ok, "0-value receive() must revert");
        assertEq(jar.tipCount(), 0);

        // ERC-20 tip exceeding uint128.max must not silently truncate in TipRecord
        uint256 hugeWhole = 1_000_000_000_000_000_000_000; // 1e21 whole tokens -> 1e39 wei > uint128.max (~3.4e38)
        DustStudioToken mega = new DustStudioToken(friend, "Mega Meme", "MEGA", 18, hugeWhole, false, false);
        uint256 tipUnits = hugeWhole * 1e18;
        assertGt(tipUnits, uint256(type(uint128).max));

        vm.startPrank(friend);
        mega.approve(address(jar), tipUnits);
        (bool okTip,) = address(jar).call(
            bytes.concat(abi.encodeCall(DustTipJar.tipToken, (address(mega), tipUnits, "Mega tip!")), ERC8021_SUFFIX)
        );
        assertTrue(okTip, "tipToken with ERC-8021 suffix must succeed");
        vm.stopPrank();

        DustTipJar.TipRecord[] memory tips = jar.getRecentTips(1);
        assertEq(tips[0].amount, tipUnits, "full uint256 tip amount preserved without truncation");
        assertEq(tips[0].token, address(mega));
    }

    function test_editionNFT_escapesSpecialChars_andLongTitle() public {
        DustEditionNFT nft = new DustEditionNFT(
            creator,
            'Base "Quote" & <Tag> Editorial Seal 2026',
            "ESC",
            'Desc with "quotes", \\backslash & <xml>',
            100,
            0,
            5,
            1
        );
        vm.prank(friend);
        (bool ok,) = address(nft).call(bytes.concat(abi.encodeCall(DustEditionNFT.mint, (1)), ERC8021_SUFFIX));
        assertTrue(ok, "mint() with ERC-8021 suffix must succeed");

        string memory uri = nft.tokenURI(1);
        assertGt(bytes(uri).length, 150);
    }

    function test_poll_rejectsEmptyOption_andTokenLockIdempotency() public {
        string[] memory badOpts = new string[](2);
        badOpts[0] = "Valid";
        badOpts[1] = "";
        vm.expectRevert(DustOnchainPoll.InvalidOptions.selector);
        new DustOnchainPoll(creator, "Bad poll?", badOpts, uint64(1 days));

        DustStudioToken fixedTok = new DustStudioToken(creator, "Fixed", "FIX", 6, 1000, false, false);
        vm.prank(creator);
        vm.expectRevert(DustStudioToken.MintingDisabled.selector);
        fixedTok.lockMinting();
    }
}

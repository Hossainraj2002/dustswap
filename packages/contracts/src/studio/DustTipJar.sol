// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title DustTipJar
/// @notice Non-custodial personal onchain Tip Jar & Pay Link deployed via DustSwap Onchain Studio.
///         Supports native tips (ETH/BNB/USDC-native on Arc) and ERC-20 tips with onchain notes.
contract DustTipJar is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct TipRecord {
        address tipper;
        uint64 timestamp;
        address token; // address(0) for native currency
        uint256 amount;
        string note;
    }

    string public creatorName;
    string public bio;
    string public theme;
    uint256 public totalNativeTips;
    uint256 public tipCount;

    TipRecord[] private _tips;

    event Tipped(address indexed tipper, address indexed token, uint256 amount, string note);
    event NativeWithdrawn(address indexed to, uint256 amount);
    event TokenWithdrawn(address indexed token, address indexed to, uint256 amount);

    error ZeroAmount();
    error NoteTooLong();
    error NothingToWithdraw();
    error TransferFailed();

    constructor(
        address initialOwner_,
        string memory creatorName_,
        string memory bio_,
        string memory theme_
    ) Ownable(initialOwner_ == address(0) ? msg.sender : initialOwner_) {
        creatorName = bytes(creatorName_).length > 0 ? creatorName_ : "Creator Tip Jar";
        bio = bio_;
        theme = bytes(theme_).length > 0 ? theme_ : "cobalt";
    }

    function tip(string calldata note) external payable nonReentrant {
        if (msg.value == 0) revert ZeroAmount();
        if (bytes(note).length > 200) revert NoteTooLong();

        totalNativeTips += msg.value;
        tipCount += 1;
        _tips.push(
            TipRecord({
                tipper: msg.sender,
                timestamp: uint64(block.timestamp),
                token: address(0),
                amount: msg.value,
                note: note
            })
        );
        emit Tipped(msg.sender, address(0), msg.value, note);
    }

    function tipToken(address token, uint256 amount, string calldata note) external nonReentrant {
        if (token == address(0) || amount == 0) revert ZeroAmount();
        if (bytes(note).length > 200) revert NoteTooLong();

        uint256 beforeBal = IERC20(token).balanceOf(address(this));
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = IERC20(token).balanceOf(address(this)) - beforeBal;
        if (received == 0) revert ZeroAmount();

        tipCount += 1;
        _tips.push(
            TipRecord({
                tipper: msg.sender,
                timestamp: uint64(block.timestamp),
                token: token,
                amount: received,
                note: note
            })
        );
        emit Tipped(msg.sender, token, received, note);
    }

    function getRecentTips(uint256 limit) external view returns (TipRecord[] memory result) {
        uint256 total = _tips.length;
        uint256 count = limit < total ? limit : total;
        result = new TipRecord[](count);
        for (uint256 i = 0; i < count; i++) {
            result[i] = _tips[total - 1 - i];
        }
    }

    function withdrawNative(address payable to) external onlyOwner nonReentrant {
        uint256 bal = address(this).balance;
        if (bal == 0) revert NothingToWithdraw();
        address payable dest = to == address(0) ? payable(owner()) : to;
        (bool ok,) = dest.call{value: bal}("");
        if (!ok) revert TransferFailed();
        emit NativeWithdrawn(dest, bal);
    }

    function withdrawToken(address token, address to) external onlyOwner nonReentrant {
        uint256 bal = IERC20(token).balanceOf(address(this));
        if (bal == 0) revert NothingToWithdraw();
        address dest = to == address(0) ? owner() : to;
        IERC20(token).safeTransfer(dest, bal);
        emit TokenWithdrawn(token, dest, bal);
    }

    receive() external payable {
        if (msg.value == 0) revert ZeroAmount();
        totalNativeTips += msg.value;
        tipCount += 1;
        _tips.push(
            TipRecord({
                tipper: msg.sender,
                timestamp: uint64(block.timestamp),
                token: address(0),
                amount: msg.value,
                note: ""
            })
        );
        emit Tipped(msg.sender, address(0), msg.value, "");
    }
}

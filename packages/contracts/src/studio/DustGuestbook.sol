// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title DustGuestbook
/// @notice User-owned onchain Guestbook & GM Wall deployed via DustSwap Onchain Studio.
///         Accepts explicit `initialOwner` so ownership resolves identically for direct EOA
///         CREATE and smart-wallet Create2Deployer (0x4e59b448...) deployments.
contract DustGuestbook is Ownable, ReentrancyGuard {
    struct Entry {
        address author;
        uint64 timestamp;
        uint256 tipAmount;
        string message;
    }

    string public title;
    string public greeting;
    string public theme;
    uint256 public signFee;
    uint256 public totalTipsReceived;

    Entry[] private _entries;
    mapping(address => uint256) public signaturesByAddress;

    event Signed(address indexed author, uint256 indexed index, uint256 tipAmount, string message);
    event SignFeeUpdated(uint256 newFee);
    event Withdrawn(address indexed to, uint256 amount);

    error EmptyMessage();
    error MessageTooLong();
    error InsufficientFee();
    error NothingToWithdraw();
    error TransferFailed();

    constructor(
        address initialOwner_,
        string memory title_,
        string memory greeting_,
        string memory theme_,
        uint256 signFee_
    ) Ownable(initialOwner_ == address(0) ? msg.sender : initialOwner_) {
        title = bytes(title_).length > 0 ? title_ : "Onchain Guestbook";
        greeting = greeting_;
        theme = bytes(theme_).length > 0 ? theme_ : "cobalt";
        signFee = signFee_;
    }

    function sign(string calldata message) external payable nonReentrant {
        uint256 len = bytes(message).length;
        if (len == 0) revert EmptyMessage();
        if (len > 280) revert MessageTooLong();
        if (msg.value < signFee) revert InsufficientFee();

        uint256 index = _entries.length;
        _entries.push(
            Entry({
                author: msg.sender,
                timestamp: uint64(block.timestamp),
                tipAmount: msg.value,
                message: message
            })
        );
        signaturesByAddress[msg.sender] += 1;
        totalTipsReceived += msg.value;

        emit Signed(msg.sender, index, msg.value, message);
    }

    function entryCount() external view returns (uint256) {
        return _entries.length;
    }

    function getRecentEntries(uint256 limit) external view returns (Entry[] memory result) {
        uint256 total = _entries.length;
        uint256 count = limit < total ? limit : total;
        result = new Entry[](count);
        for (uint256 i = 0; i < count; i++) {
            result[i] = _entries[total - 1 - i];
        }
    }

    function setSignFee(uint256 newFee) external onlyOwner {
        signFee = newFee;
        emit SignFeeUpdated(newFee);
    }

    function withdraw(address payable to) external onlyOwner nonReentrant {
        uint256 bal = address(this).balance;
        if (bal == 0) revert NothingToWithdraw();
        address payable dest = to == address(0) ? payable(owner()) : to;
        (bool ok,) = dest.call{value: bal}("");
        if (!ok) revert TransferFailed();
        emit Withdrawn(dest, bal);
    }

    receive() external payable {
        totalTipsReceived += msg.value;
    }
}

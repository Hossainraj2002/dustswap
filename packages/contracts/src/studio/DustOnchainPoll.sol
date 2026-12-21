// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title DustOnchainPoll
/// @notice Verifiable 1-wallet-1-vote onchain Poll & Community Signal Box deployed via DustSwap Studio.
contract DustOnchainPoll is Ownable {
    string public question;
    uint64 public immutable closesAt;
    string[] private _options;
    uint256[] private _tallies;
    uint256 public totalVotes;

    mapping(address => bool) public hasVoted;
    mapping(address => uint8) public voterChoice;

    event Voted(address indexed voter, uint8 indexed optionIndex);

    error InvalidOptions();
    error PollClosed();
    error AlreadyVoted();
    error InvalidOption();

    constructor(
        address initialOwner_,
        string memory question_,
        string[] memory options_,
        uint64 durationSeconds_
    ) Ownable(initialOwner_ == address(0) ? msg.sender : initialOwner_) {
        if (options_.length < 2 || options_.length > 4) revert InvalidOptions();
        question = bytes(question_).length > 0 ? question_ : "Onchain Community Poll";
        uint64 dur = durationSeconds_ == 0 ? 7 days : durationSeconds_;
        if (dur > 90 days) dur = 90 days;
        closesAt = uint64(block.timestamp) + dur;

        for (uint256 i = 0; i < options_.length; i++) {
            if (bytes(options_[i]).length == 0) revert InvalidOptions();
            _options.push(options_[i]);
            _tallies.push(0);
        }
    }

    function vote(uint8 optionIndex) external {
        if (block.timestamp > closesAt) revert PollClosed();
        if (hasVoted[msg.sender]) revert AlreadyVoted();
        if (optionIndex >= _options.length) revert InvalidOption();

        hasVoted[msg.sender] = true;
        voterChoice[msg.sender] = optionIndex;
        _tallies[optionIndex] += 1;
        totalVotes += 1;

        emit Voted(msg.sender, optionIndex);
    }

    function getResults()
        external
        view
        returns (
            string memory pollQuestion,
            uint64 pollClosesAt,
            uint256 pollTotalVotes,
            string[] memory options,
            uint256[] memory tallies
        )
    {
        return (question, closesAt, totalVotes, _options, _tallies);
    }
}

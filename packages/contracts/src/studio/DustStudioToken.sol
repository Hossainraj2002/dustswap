// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title DustStudioToken
/// @notice Clean, transparent OpenZeppelin ERC-20 token deployed via DustSwap Onchain Studio.
///         Zero hidden tax, zero blacklist, explicit initialOwner for EOA & Smart Wallet parity,
///         with user-selected decimals (6 or 18), burnable, and lockable mintable options.
contract DustStudioToken is ERC20, Ownable {
    uint8 private immutable _tokenDecimals;
    bool public immutable burnable;
    bool public mintable;

    event MintingLocked();

    error MintingDisabled();
    error BurningDisabled();
    error InvalidDecimals();

    constructor(
        address initialOwner_,
        string memory name_,
        string memory symbol_,
        uint8 decimals_,
        uint256 initialSupplyWhole_,
        bool mintable_,
        bool burnable_
    )
        ERC20(name_, symbol_)
        Ownable(initialOwner_ == address(0) ? msg.sender : initialOwner_)
    {
        if (decimals_ != 6 && decimals_ != 18) revert InvalidDecimals();
        _tokenDecimals = decimals_;
        mintable = mintable_;
        burnable = burnable_;

        if (initialSupplyWhole_ > 0) {
            _mint(owner(), initialSupplyWhole_ * (10 ** uint256(decimals_)));
        }
    }

    function decimals() public view override returns (uint8) {
        return _tokenDecimals;
    }

    function mint(address to, uint256 amount) external onlyOwner {
        if (!mintable) revert MintingDisabled();
        _mint(to, amount);
    }

    function lockMinting() external onlyOwner {
        if (!mintable) revert MintingDisabled();
        mintable = false;
        emit MintingLocked();
    }

    function burn(uint256 amount) external {
        if (!burnable) revert BurningDisabled();
        _burn(msg.sender, amount);
    }
}

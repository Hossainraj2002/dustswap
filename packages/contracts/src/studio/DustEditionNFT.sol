// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";

/// @title DustEditionNFT
/// @notice 100% Onchain SVG Commemorative Edition ERC-721 deployed via DustSwap Onchain Studio.
///         Zero IPFS dependency — every minted token renders a deterministic editorial SVG directly
///         from `tokenURI(tokenId)`.
contract DustEditionNFT is ERC721, Ownable, ReentrancyGuard {
    using Strings for uint256;

    string public description;
    uint256 public immutable maxSupply;
    uint256 public immutable maxPerWallet;
    uint256 public mintPrice;
    uint8 public immutable artStyle; // 0: Cobalt Paper, 1: Obsidian Prism, 2: Forest Seal, 3: Terracotta Grid
    uint256 public totalMinted;
    mapping(address => uint256) public mintedByWallet;

    event EditionMinted(address indexed minter, uint256 firstTokenId, uint256 quantity, uint256 paid);
    event Withdrawn(address indexed to, uint256 amount);

    error InvalidQuantity();
    error SoldOut();
    error WalletLimitExceeded();
    error InsufficientPayment();
    error TokenDoesNotExist();
    error NothingToWithdraw();
    error TransferFailed();

    constructor(
        address initialOwner_,
        string memory name_,
        string memory symbol_,
        string memory description_,
        uint256 maxSupply_,
        uint256 mintPrice_,
        uint256 maxPerWallet_,
        uint8 artStyle_
    )
        ERC721(
            bytes(name_).length > 0 ? name_ : "Genesis Edition",
            bytes(symbol_).length > 0 ? symbol_ : "EDN"
        )
        Ownable(initialOwner_ == address(0) ? msg.sender : initialOwner_)
    {
        description = description_;
        maxSupply = maxSupply_ == 0 ? 1000 : maxSupply_;
        mintPrice = mintPrice_;
        maxPerWallet = maxPerWallet_ == 0 ? 10 : maxPerWallet_;
        artStyle = artStyle_ > 3 ? 0 : artStyle_;
    }

    function mint(uint256 quantity) external payable nonReentrant {
        if (quantity == 0 || quantity > 20) revert InvalidQuantity();
        if (totalMinted + quantity > maxSupply) revert SoldOut();
        if (mintedByWallet[msg.sender] + quantity > maxPerWallet) revert WalletLimitExceeded();
        if (msg.value < mintPrice * quantity) revert InsufficientPayment();

        uint256 firstId = totalMinted + 1;
        mintedByWallet[msg.sender] += quantity;
        totalMinted += quantity;

        for (uint256 i = 0; i < quantity; i++) {
            _safeMint(msg.sender, firstId + i);
        }
        emit EditionMinted(msg.sender, firstId, quantity, msg.value);
    }

    function withdraw(address payable to) external onlyOwner nonReentrant {
        uint256 bal = address(this).balance;
        if (bal == 0) revert NothingToWithdraw();
        address payable dest = to == address(0) ? payable(owner()) : to;
        (bool ok,) = dest.call{value: bal}("");
        if (!ok) revert TransferFailed();
        emit Withdrawn(dest, bal);
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        if (_ownerOf(tokenId) == address(0)) revert TokenDoesNotExist();

        string memory svg = _renderSvg(tokenId);
        string memory json = string.concat(
            '{"name":"',
            _escapeJson(name()),
            ' #',
            tokenId.toString(),
            '","description":"',
            _escapeJson(description),
            '","image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(svg)),
            '"}'
        );

        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    function _renderSvg(uint256 tokenId) internal view returns (string memory) {
        (string memory bg, string memory accent, string memory ink) = _palette();
        string memory rawName = name();
        uint256 nameLen = bytes(rawName).length;
        string memory titleSize = nameLen > 28 ? "19" : nameLen > 20 ? "24" : "30";
        string memory top = string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">',
            '<rect width="600" height="600" fill="', bg, '"/>',
            '<rect x="28" y="28" width="544" height="544" rx="28" fill="none" stroke="', accent, '" stroke-width="2" opacity="0.35"/>',
            '<circle cx="300" cy="255" r="118" fill="none" stroke="', accent, '" stroke-width="3"/>',
            '<circle cx="300" cy="255" r="82" fill="', accent, '" opacity="0.14"/>',
            '<circle cx="300" cy="255" r="44" fill="', accent, '"/>'
        );
        string memory bottom = string.concat(
            '<text x="300" y="438" text-anchor="middle" font-family="Georgia,serif" font-size="', titleSize, '" fill="', ink, '">',
            _escapeXml(rawName),
            '</text>',
            '<text x="300" y="482" text-anchor="middle" font-family="monospace" font-size="18" fill="', accent, '">EDITION #',
            tokenId.toString(),
            ' / ',
            maxSupply.toString(),
            '</text>',
            '<text x="300" y="534" text-anchor="middle" font-family="monospace" font-size="13" fill="', ink, '" opacity="0.6">DUSTSWAP ONCHAIN STUDIO</text></svg>'
        );
        return string.concat(top, bottom);
    }

    function _escapeJson(string memory input) internal pure returns (string memory) {
        bytes memory src = bytes(input);
        bytes memory out;
        for (uint256 i = 0; i < src.length; i++) {
            bytes1 c = src[i];
            if (c == '"') {
                out = bytes.concat(out, '\\"');
            } else if (c == "\\") {
                out = bytes.concat(out, "\\\\");
            } else if (uint8(c) < 0x20 || c == 0x7f) {
                out = bytes.concat(out, " ");
            } else {
                out = bytes.concat(out, c);
            }
        }
        return string(out);
    }

    function _escapeXml(string memory input) internal pure returns (string memory) {
        bytes memory src = bytes(input);
        bytes memory out;
        for (uint256 i = 0; i < src.length; i++) {
            bytes1 c = src[i];
            if (c == "&") {
                out = bytes.concat(out, "&amp;");
            } else if (c == "<") {
                out = bytes.concat(out, "&lt;");
            } else if (c == ">") {
                out = bytes.concat(out, "&gt;");
            } else if (c == '"') {
                out = bytes.concat(out, "&quot;");
            } else if (c == "'") {
                out = bytes.concat(out, "&#39;");
            } else if (uint8(c) < 0x20 || c == 0x7f) {
                out = bytes.concat(out, " ");
            } else {
                out = bytes.concat(out, c);
            }
        }
        return string(out);
    }

    function _palette() internal view returns (string memory bg, string memory accent, string memory ink) {
        if (artStyle == 1) return ("#12110F", "#4F7BFF", "#F4EFE6");
        if (artStyle == 2) return ("#F4EFE6", "#157347", "#161513");
        if (artStyle == 3) return ("#F4EFE6", "#C2410C", "#161513");
        return ("#F4EFE6", "#1B4BFF", "#161513");
    }
}

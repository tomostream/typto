// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC721Enumerable} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721Enumerable.sol";
import {ERC2981} from "@openzeppelin/contracts/token/common/ERC2981.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";

/// @title TyptoKeycap
/// @notice ERC-721 access pass for Typto. Grants 5 glyphs per day on the 25x25 Sheet.
///         Supply: 20 free Genesis Keycaps + 1 Keycap/hour drip capped at 10 stacked slots.
contract TyptoKeycap is ERC721Enumerable, ERC2981, Ownable, ReentrancyGuard {
    using ECDSA for bytes32;
    using MessageHashUtils for bytes32;
    using Strings for uint256;

    uint256 public constant GENESIS_MAX = 20;
    uint256 public constant MINT_PRICE = 0.0006 ether;
    uint256 public constant DRIP_INTERVAL = 1 hours;
    uint256 public constant MAX_STACK = 10;
    uint96 public constant ROYALTY_BPS = 500; // 5%
    uint256 public constant MAX_COOLDOWN = 24 hours;

    uint256 public immutable mintStart;

    address public treasury;
    address public royaltyReceiver;
    address public signer;
    bool public signatureRequired;
    uint256 public walletCooldown = 12 hours;

    uint256 public nextTokenId = 1;
    uint256 public genesisMinted;
    uint256 public dripMinted;

    // Token-bucket drip state
    uint256 public storedSlots;
    uint256 public lastAccrualTime;
    bool private _dripInitialized;

    mapping(uint256 => bool) public usedNonces;
    mapping(address => uint256) public lastMintAt;

    event GenesisMinted(address indexed to, uint256 indexed tokenId);
    event KeycapMinted(address indexed minter, uint256 indexed tokenId, uint256 slotsRemaining);
    event SignerUpdated(address indexed newSigner);
    event SignatureRequiredUpdated(bool required);
    event TreasuryUpdated(address indexed newTreasury);
    event RoyaltyReceiverUpdated(address indexed newRoyaltyReceiver);
    event WalletCooldownUpdated(uint256 cooldownSeconds);
    event Withdrawn(address indexed to, uint256 amount);

    error ZeroAddress();
    error MintNotStarted();
    error NoSlotsAvailable();
    error IncorrectPayment();
    error GenesisLimitExceeded();
    error InvalidSignature();
    error SignatureExpired();
    error NonceAlreadyUsed();
    error CooldownActive();
    error CooldownTooLong();
    error WithdrawFailed();
    error Unauthorized();

    constructor(
        address _treasury,
        address _royaltyReceiver,
        address _signer,
        uint256 _mintStart,
        bool _signatureRequired
    ) ERC721("Typto Keycap", "KEYCAP") Ownable(msg.sender) {
        if (_treasury == address(0) || _royaltyReceiver == address(0)) revert ZeroAddress();
        treasury = _treasury;
        royaltyReceiver = _royaltyReceiver;
        signer = _signer;
        mintStart = _mintStart;
        signatureRequired = _signatureRequired;
        lastAccrualTime = _mintStart;
        _setDefaultRoyalty(_royaltyReceiver, ROYALTY_BPS);
    }

    /// @notice Mint free Genesis Keycaps (up to 20 total) for Day 1 community seeding.
    function mintGenesis(address[] calldata recipients) external onlyOwner {
        uint256 len = recipients.length;
        if (genesisMinted + len > GENESIS_MAX) revert GenesisLimitExceeded();
        for (uint256 i = 0; i < len; ) {
            address to = recipients[i];
            if (to == address(0)) revert ZeroAddress();
            uint256 tokenId = nextTokenId++;
            genesisMinted++;
            _safeMint(to, tokenId);
            emit GenesisMinted(to, tokenId);
            unchecked {
                ++i;
            }
        }
    }

    /// @notice Returns the number of Keycap slots currently available to mint (0..10).
    ///         Opens with 1 slot at mintStart, then +1 per hour capped at MAX_STACK (10).
    function availableSlots() public view returns (uint256) {
        if (block.timestamp < mintStart) return 0;
        if (!_dripInitialized) {
            uint256 elapsed = block.timestamp - mintStart;
            uint256 slots = 1 + (elapsed / DRIP_INTERVAL);
            return slots > MAX_STACK ? MAX_STACK : slots;
        }
        if (storedSlots >= MAX_STACK) return MAX_STACK;
        uint256 elapsedSince = block.timestamp - lastAccrualTime;
        uint256 gained = elapsedSince / DRIP_INTERVAL;
        uint256 total = storedSlots + gained;
        return total > MAX_STACK ? MAX_STACK : total;
    }

    /// @notice Seconds until the next drip slot accrues (0 if already at MAX_STACK).
    function secondsUntilNextSlot() external view returns (uint256) {
        if (block.timestamp < mintStart) {
            return mintStart - block.timestamp;
        }
        if (availableSlots() >= MAX_STACK) {
            return 0;
        }
        uint256 refTime = _dripInitialized ? lastAccrualTime : mintStart;
        uint256 elapsed = block.timestamp - refTime;
        uint256 remainder = elapsed % DRIP_INTERVAL;
        return DRIP_INTERVAL - remainder;
    }

    /// @notice Mint 1 Keycap from the hourly drip pool. Max 1 per transaction.
    function mint(uint256 deadline, uint256 nonce, bytes calldata signature) external payable nonReentrant {
        if (block.timestamp < mintStart) revert MintNotStarted();
        if (msg.value != MINT_PRICE) revert IncorrectPayment();

        if (walletCooldown > 0 && lastMintAt[msg.sender] != 0) {
            if (block.timestamp < lastMintAt[msg.sender] + walletCooldown) {
                revert CooldownActive();
            }
        }

        if (signatureRequired) {
            if (block.timestamp > deadline) revert SignatureExpired();
            if (usedNonces[nonce]) revert NonceAlreadyUsed();
            bytes32 digest = keccak256(
                abi.encodePacked(address(this), block.chainid, msg.sender, deadline, nonce)
            ).toEthSignedMessageHash();
            address recovered = digest.recover(signature);
            if (recovered == address(0) || recovered != signer) revert InvalidSignature();
            usedNonces[nonce] = true;
        }

        _accrueDrip();
        if (storedSlots == 0) revert NoSlotsAvailable();

        bool wasAtCap = (storedSlots == MAX_STACK);
        storedSlots -= 1;
        // If pool was paused at cap, restart the 1-hour drip timer from now.
        if (wasAtCap) {
            lastAccrualTime = block.timestamp;
        }

        lastMintAt[msg.sender] = block.timestamp;
        uint256 tokenId = nextTokenId++;
        dripMinted++;
        _safeMint(msg.sender, tokenId);

        emit KeycapMinted(msg.sender, tokenId, storedSlots);
    }

    function _accrueDrip() internal {
        if (!_dripInitialized) {
            _dripInitialized = true;
            uint256 elapsed = block.timestamp - mintStart;
            uint256 intervals = elapsed / DRIP_INTERVAL;
            uint256 total = 1 + intervals;
            if (total >= MAX_STACK) {
                storedSlots = MAX_STACK;
                lastAccrualTime = block.timestamp;
            } else {
                storedSlots = total;
                lastAccrualTime = mintStart + (intervals * DRIP_INTERVAL);
            }
            return;
        }

        if (storedSlots >= MAX_STACK) {
            lastAccrualTime = block.timestamp;
            return;
        }

        uint256 elapsedSince = block.timestamp - lastAccrualTime;
        uint256 gained = elapsedSince / DRIP_INTERVAL;
        if (gained > 0) {
            uint256 total = storedSlots + gained;
            if (total >= MAX_STACK) {
                storedSlots = MAX_STACK;
                lastAccrualTime = block.timestamp;
            } else {
                storedSlots = total;
                lastAccrualTime += gained * DRIP_INTERVAL;
            }
        }
    }

    function setSigner(address _signer) external onlyOwner {
        signer = _signer;
        emit SignerUpdated(_signer);
    }

    function setSignatureRequired(bool _required) external onlyOwner {
        signatureRequired = _required;
        emit SignatureRequiredUpdated(_required);
    }

    function setWalletCooldown(uint256 _cooldown) external onlyOwner {
        if (_cooldown > MAX_COOLDOWN) revert CooldownTooLong();
        walletCooldown = _cooldown;
        emit WalletCooldownUpdated(_cooldown);
    }

    function setTreasury(address _treasury) external onlyOwner {
        if (_treasury == address(0)) revert ZeroAddress();
        treasury = _treasury;
        emit TreasuryUpdated(_treasury);
    }

    function setRoyaltyReceiver(address _royaltyReceiver) external onlyOwner {
        if (_royaltyReceiver == address(0)) revert ZeroAddress();
        royaltyReceiver = _royaltyReceiver;
        _setDefaultRoyalty(_royaltyReceiver, ROYALTY_BPS);
        emit RoyaltyReceiverUpdated(_royaltyReceiver);
    }

    function withdraw() external nonReentrant {
        if (msg.sender != owner() && msg.sender != treasury) revert Unauthorized();
        uint256 bal = address(this).balance;
        (bool ok, ) = treasury.call{value: bal}("");
        if (!ok) revert WithdrawFailed();
        emit Withdrawn(treasury, bal);
    }

    /// @notice Returns all Keycap token IDs owned by a given address.
    function tokensOfOwner(address account) external view returns (uint256[] memory) {
        uint256 bal = balanceOf(account);
        uint256[] memory ids = new uint256[](bal);
        for (uint256 i = 0; i < bal; ) {
            ids[i] = tokenOfOwnerByIndex(account, i);
            unchecked {
                ++i;
            }
        }
        return ids;
    }

    /// @dev Finalized 1:1 Typto logo mark: square frame, center bar, two top square dots.
    function logoSVG() internal pure returns (string memory) {
        return
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000"><rect width="1000" height="1000" fill="#0A0A0A"/><path fill="#FAFAFA" fill-rule="evenodd" d="M230 230H770V770H230Z M286 286V714H714V286Z"/><rect x="472" y="364" width="56" height="272" fill="#FAFAFA"/><rect x="388" y="364" width="56" height="56" fill="#FAFAFA"/><rect x="556" y="364" width="56" height="56" fill="#FAFAFA"/></svg>';
    }

    /// @notice ERC-7572 collection-level metadata for marketplaces.
    function contractURI() external view returns (string memory) {
        string memory json = string.concat(
            '{"name":"Typto Keycap",',
            '"description":"Access pass for Typto, the daily 25x25 collaborative typewriter grid on Base. Each Keycap grants 5 permanent glyphs per day on the shared Sheet.",',
            '"image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(logoSVG())),
            '",',
            '"external_link":"https://typto.fun",',
            '"seller_fee_basis_points":500,',
            '"fee_recipient":"',
            Strings.toHexString(royaltyReceiver),
            '"}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    /// @notice On-chain 1:1 monochrome SVG metadata for each Keycap, featuring the Typto logo mark.
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        string memory idStr = tokenId.toString();
        string memory edition = tokenId <= GENESIS_MAX ? "Genesis" : "Drip";
        string memory svg = string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">',
            '<rect width="1000" height="1000" fill="#0A0A0A"/>',
            '<path fill="#FAFAFA" fill-rule="evenodd" d="M230 230H770V770H230Z M286 286V714H714V286Z"/>',
            '<rect x="472" y="364" width="56" height="272" fill="#FAFAFA"/>',
            '<rect x="388" y="364" width="56" height="56" fill="#FAFAFA"/>',
            '<rect x="556" y="364" width="56" height="56" fill="#FAFAFA"/>',
            '<text x="500" y="872" text-anchor="middle" font-family="ui-monospace, monospace" font-size="52" font-weight="700" fill="#FAFAFA">KEYCAP #',
            idStr,
            '</text>',
            '</svg>'
        );
        string memory json = string.concat(
            '{"name":"Typto Keycap #',
            idStr,
            '","description":"Access pass for Typto. Grants 5 permanent glyphs per day on the 25x25 collaborative Sheet on Base.",',
            '"attributes":[{"trait_type":"Series","value":"',
            edition,
            '"},{"trait_type":"Daily Quota","value":"5"}],',
            '"image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(svg)),
            '"}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC721Enumerable, ERC2981)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }
}

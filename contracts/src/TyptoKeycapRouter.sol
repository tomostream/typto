// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";

interface ITyptoKeycap {
    function mint(uint256 deadline, uint256 nonce, bytes calldata signature) external payable;
    function availableSlots() external view returns (uint256);
    function MINT_PRICE() external view returns (uint256);
}

/// @title TyptoKeycapRouter
/// @notice Mints an original TyptoKeycap V1 for a user who pays the V1 price of 0.0006 ETH
///         and burns a configurable amount of $TYPTO directly to the burn address.
///         No swap is involved, so the router creates zero sell pressure on $TYPTO.
///         The minted Keycap is a normal V1 Keycap and works on the live Sheet unchanged.
contract TyptoKeycapRouter is Ownable, ReentrancyGuard, IERC721Receiver {
    using SafeERC20 for IERC20;

    uint256 public constant MINT_PRICE = 0.0006 ether;
    uint256 public constant MAX_USER_COOLDOWN = 24 hours;
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    ITyptoKeycap public immutable keycap;
    IERC20 public immutable typto;

    /// @notice Amount of $TYPTO burned per mint. Default 156,000 $TYPTO.
    uint256 public burnAmount = 156_000 ether;
    /// @notice Per user cooldown enforced by the router. Default 12 hours.
    uint256 public userCooldown = 12 hours;
    bool public paused;

    mapping(address => uint256) public lastMintAt;

    // Guard and capture for the ERC-721 receive hook during a router mint.
    bool private _minting;
    uint256 private _receivedTokenId;

    event KeycapMintedWithBurn(address indexed user, uint256 indexed tokenId, uint256 ethPaid, uint256 typtoBurned);
    event BurnAmountUpdated(uint256 newBurnAmount);
    event UserCooldownUpdated(uint256 newCooldown);
    event PausedUpdated(bool paused);
    event ERC20Rescued(address indexed token, address indexed to, uint256 amount);
    event ETHRescued(address indexed to, uint256 amount);

    error RouterPaused();
    error IncorrectPayment();
    error CooldownActive();
    error NoSlotsAvailable();
    error MintFailed();
    error CooldownTooLong();
    error ZeroAddress();
    error UnexpectedReceiver();
    error RescueFailed();

    constructor(address _keycap, address _typto) Ownable(msg.sender) {
        if (_keycap == address(0) || _typto == address(0)) revert ZeroAddress();
        keycap = ITyptoKeycap(_keycap);
        typto = IERC20(_typto);
    }

    /// @notice Mint 1 Keycap by paying exactly 0.0006 ETH and burning burnAmount $TYPTO.
    ///         The caller must approve the router for at least burnAmount $TYPTO.
    function mintWithTyptoBurn() external payable nonReentrant returns (uint256) {
        return _mintWithBurn(0, 0, "");
    }

    /// @notice Same as mintWithTyptoBurn(), with a V1 signature forwarded in case
    ///         TyptoKeycap V1 later enables signatureRequired. The V1 signature is bound
    ///         to msg.sender of the V1 mint call, which is this router.
    function mintWithTyptoBurn(uint256 deadline, uint256 nonce, bytes calldata signature)
        external
        payable
        nonReentrant
        returns (uint256)
    {
        return _mintWithBurn(deadline, nonce, signature);
    }

    function _mintWithBurn(uint256 deadline, uint256 nonce, bytes memory signature) internal returns (uint256 tokenId) {
        if (paused) revert RouterPaused();
        if (msg.value != MINT_PRICE) revert IncorrectPayment();
        if (userCooldown > 0 && lastMintAt[msg.sender] != 0) {
            if (block.timestamp < lastMintAt[msg.sender] + userCooldown) revert CooldownActive();
        }
        // Fail fast before pulling any $TYPTO.
        if (keycap.availableSlots() == 0) revert NoSlotsAvailable();

        // Checks, effects, interactions.
        lastMintAt[msg.sender] = block.timestamp;

        // Burn directly from the user to DEAD, so the router never holds $TYPTO.
        uint256 burned = burnAmount;
        if (burned > 0) {
            typto.safeTransferFrom(msg.sender, DEAD, burned);
        }

        _minting = true;
        _receivedTokenId = 0;
        keycap.mint{value: msg.value}(deadline, nonce, signature);
        tokenId = _receivedTokenId;
        if (tokenId == 0) revert MintFailed();
        _minting = false;
        _receivedTokenId = 0;

        IERC721(address(keycap)).safeTransferFrom(address(this), msg.sender, tokenId);

        emit KeycapMintedWithBurn(msg.sender, tokenId, msg.value, burned);
    }

    /// @notice Accepts the Keycap only from TyptoKeycap V1 while a router mint is in progress.
    function onERC721Received(address, address, uint256 tokenId, bytes calldata) external returns (bytes4) {
        if (msg.sender != address(keycap) || !_minting) revert UnexpectedReceiver();
        _receivedTokenId = tokenId;
        return IERC721Receiver.onERC721Received.selector;
    }

    // Admin

    function setBurnAmount(uint256 newBurnAmount) external onlyOwner {
        burnAmount = newBurnAmount;
        emit BurnAmountUpdated(newBurnAmount);
    }

    function setUserCooldown(uint256 newCooldown) external onlyOwner {
        if (newCooldown > MAX_USER_COOLDOWN) revert CooldownTooLong();
        userCooldown = newCooldown;
        emit UserCooldownUpdated(newCooldown);
    }

    function setPaused(bool _paused) external onlyOwner {
        paused = _paused;
        emit PausedUpdated(_paused);
    }

    function rescueERC20(address token, address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        IERC20(token).safeTransfer(to, amount);
        emit ERC20Rescued(token, to, amount);
    }

    function rescueETH(address payable to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        (bool ok, ) = to.call{value: amount}("");
        if (!ok) revert RescueFailed();
        emit ETHRescued(to, amount);
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {ERC2981} from "@openzeppelin/contracts/token/common/ERC2981.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {ITyptoRendererV2} from "./ITyptoRendererV2.sol";

/// @title TyptoIssuesV2
/// @notice Daily 25x25 Sheet commitments with append-only chronological stamp log,
///         upgradeable on-chain SVG+HTML renderer, 24h unlimited ERC-1155 Open Edition Issues,
///         and strictly isolated 90% Typist / 10% protocol ETH revenue split.
contract TyptoIssuesV2 is ERC1155, ERC2981, Ownable, ReentrancyGuard {
    uint256 public constant GRID_SIZE = 625;
    uint256 public constant DAY_DURATION = 24 hours;
    uint256 public constant MAX_GLYPHS_PER_KEYCAP_PER_DAY = 5;
    uint256 public constant ISSUE_PRICE = 0.0003 ether;
    uint256 public constant TYPIST_SHARE_BPS = 9000;
    uint256 public constant BPS_DENOMINATOR = 10000;
    uint96 public constant ROYALTY_BPS = 500; // 5%

    IERC721 public immutable keycap;
    uint256 public immutable sheetStart;

    ITyptoRendererV2 public renderer;
    address public treasury;
    address public royaltyReceiver;
    uint256 public protocolAccrued;
    bool public migrationFinalized;

    // dayId => cellIndex (0..624) => ASCII byte (0x21..0x7E)
    mapping(uint256 => mapping(uint16 => uint8)) public sheetCell;
    // dayId => cellIndex => author address
    mapping(uint256 => mapping(uint16 => address)) public sheetCellAuthor;
    // dayId => keycapId => glyphs stamped today (max 5)
    mapping(uint256 => mapping(uint256 => uint8)) public glyphsUsedByKeycap;
    // dayId => typist => total glyphs stamped on dayId
    mapping(uint256 => mapping(address => uint256)) public typistGlyphs;
    // dayId => total glyphs stamped across all typists
    mapping(uint256 => uint256) public totalGlyphs;
    // dayId => total ERC-1155 editions minted
    mapping(uint256 => uint256) public issueMinted;
    // dayId => isolated 90% ETH pool strictly reserved for dayId's Typists
    mapping(uint256 => uint256) public typistPool;
    // dayId => typist => ETH already claimed
    mapping(uint256 => mapping(address => uint256)) public claimedByTypist;
    // dayId => chronological append-only stamp log
    mapping(uint256 => ITyptoRendererV2.StampEntry[]) private _dayStamps;

    event Stamped(
        uint256 indexed dayId,
        uint256 indexed keycapId,
        address indexed typist,
        uint16[] cellIndices,
        uint8[] chars
    );
    event IssueMinted(
        uint256 indexed dayId,
        address indexed collector,
        uint256 quantity,
        uint256 totalPaid
    );
    event EarningsClaimed(address indexed typist, uint256 amount, uint256[] dayIds);
    event ProtocolFeesWithdrawn(address indexed to, uint256 amount);
    event TreasuryUpdated(address indexed newTreasury);
    event RoyaltyReceiverUpdated(address indexed newRoyaltyReceiver);
    event RendererUpdated(address indexed newRenderer);
    event MigrationFinalized();

    error ZeroAddress();
    error SheetNotStarted();
    error WrongDay();
    error NotKeycapOwner();
    error EmptyInput();
    error LengthMismatch();
    error QuotaExceeded();
    error CellOutOfBounds();
    error CellAlreadyFilled();
    error InvalidCharacter();
    error IssueMintNotOpen();
    error ZeroQuantity();
    error IncorrectPayment();
    error NothingToClaim();
    error TransferFailed();
    error Unauthorized();
    error MigrationAlreadyFinalized();

    constructor(
        address _keycap,
        address _renderer,
        address _treasury,
        address _royaltyReceiver,
        uint256 _sheetStart
    ) ERC1155("") Ownable(msg.sender) {
        if (
            _keycap == address(0) ||
            _renderer == address(0) ||
            _treasury == address(0) ||
            _royaltyReceiver == address(0)
        ) {
            revert ZeroAddress();
        }
        keycap = IERC721(_keycap);
        renderer = ITyptoRendererV2(_renderer);
        treasury = _treasury;
        royaltyReceiver = _royaltyReceiver;
        sheetStart = _sheetStart;
        _setDefaultRoyalty(_royaltyReceiver, ROYALTY_BPS);
    }

    /// @notice Returns the active Day ID (0 before sheetStart, 1 on Day 1, etc.).
    function currentDayId() public view returns (uint256) {
        if (block.timestamp < sheetStart) return 0;
        return ((block.timestamp - sheetStart) / DAY_DURATION) + 1;
    }

    /// @notice Returns true if dayId's 24-hour Open Edition mint window is currently active.
    function isIssueMintOpen(uint256 dayId) public view returns (bool) {
        if (dayId == 0) return false;
        uint256 openAt = sheetStart + (dayId * DAY_DURATION);
        uint256 closeAt = openAt + DAY_DURATION;
        return block.timestamp >= openAt && block.timestamp < closeAt;
    }

    /// @notice Returns the chronological append-only stamp log for a given dayId.
    function getDayStamps(uint256 dayId) external view returns (ITyptoRendererV2.StampEntry[] memory) {
        return _dayStamps[dayId];
    }

    /// @notice Stamp 1 to 5 permanent glyphs on today's 25x25 Sheet.
    function stamp(
        uint256 dayId,
        uint256 keycapId,
        uint16[] calldata cellIndices,
        uint8[] calldata chars
    ) external nonReentrant {
        uint256 activeDay = currentDayId();
        if (activeDay == 0) revert SheetNotStarted();
        if (dayId != activeDay) revert WrongDay();
        if (keycap.ownerOf(keycapId) != msg.sender) revert NotKeycapOwner();

        uint256 len = cellIndices.length;
        if (len == 0) revert EmptyInput();
        if (len != chars.length) revert LengthMismatch();

        uint8 used = glyphsUsedByKeycap[dayId][keycapId];
        if (uint256(used) + len > MAX_GLYPHS_PER_KEYCAP_PER_DAY) revert QuotaExceeded();

        for (uint256 i = 0; i < len; ) {
            uint16 cellIndex = cellIndices[i];
            uint8 ch = chars[i];
            if (cellIndex >= GRID_SIZE) revert CellOutOfBounds();
            if (sheetCell[dayId][cellIndex] != 0) revert CellAlreadyFilled();
            if (!_isAllowedChar(ch)) revert InvalidCharacter();

            sheetCell[dayId][cellIndex] = ch;
            sheetCellAuthor[dayId][cellIndex] = msg.sender;
            _dayStamps[dayId].push(
                ITyptoRendererV2.StampEntry({
                    typist: msg.sender,
                    cellIndex: cellIndex,
                    charCode: ch
                })
            );
            unchecked {
                ++i;
            }
        }

        glyphsUsedByKeycap[dayId][keycapId] = uint8(uint256(used) + len);
        typistGlyphs[dayId][msg.sender] += len;
        totalGlyphs[dayId] += len;

        emit Stamped(dayId, keycapId, msg.sender, cellIndices, chars);
    }

    /// @notice One-shot Day 1 migration helper to copy live V1 Day 1 stamps before finalizing.
    function seedDay1Snapshot(
        uint16[] calldata cellIndices,
        uint8[] calldata chars,
        address[] calldata typists,
        uint256[] calldata keycapIds
    ) external onlyOwner {
        if (migrationFinalized) revert MigrationAlreadyFinalized();
        uint256 len = cellIndices.length;
        if (len == 0) revert EmptyInput();
        if (len != chars.length || len != typists.length || len != keycapIds.length) {
            revert LengthMismatch();
        }

        uint256 runStart = 0;
        for (uint256 i = 0; i < len; ) {
            address typist = typists[i];
            if (typist == address(0)) revert ZeroAddress();
            uint16 cellIndex = cellIndices[i];
            uint8 ch = chars[i];
            uint256 keycapId = keycapIds[i];

            if (cellIndex >= GRID_SIZE) revert CellOutOfBounds();
            if (sheetCell[1][cellIndex] != 0) revert CellAlreadyFilled();
            if (!_isAllowedChar(ch)) revert InvalidCharacter();

            uint8 used = glyphsUsedByKeycap[1][keycapId];
            if (uint256(used) + 1 > MAX_GLYPHS_PER_KEYCAP_PER_DAY) revert QuotaExceeded();

            sheetCell[1][cellIndex] = ch;
            sheetCellAuthor[1][cellIndex] = typist;
            glyphsUsedByKeycap[1][keycapId] = used + 1;
            typistGlyphs[1][typist] += 1;
            _dayStamps[1].push(
                ITyptoRendererV2.StampEntry({
                    typist: typist,
                    cellIndex: cellIndex,
                    charCode: ch
                })
            );

            bool isLast = (i + 1 == len);
            if (isLast || typists[i + 1] != typist || keycapIds[i + 1] != keycapId) {
                uint256 runLen = i - runStart + 1;
                uint16[] memory evCells = new uint16[](runLen);
                uint8[] memory evChars = new uint8[](runLen);
                for (uint256 j = 0; j < runLen; ) {
                    evCells[j] = cellIndices[runStart + j];
                    evChars[j] = chars[runStart + j];
                    unchecked {
                        ++j;
                    }
                }
                emit Stamped(1, keycapId, typist, evCells, evChars);
                runStart = i + 1;
            }

            unchecked {
                ++i;
            }
        }

        totalGlyphs[1] += len;
    }

    /// @notice Permanently locks Day 1 migration so seedDay1Snapshot can never be called again.
    function finalizeMigration() external onlyOwner {
        if (migrationFinalized) revert MigrationAlreadyFinalized();
        migrationFinalized = true;
        emit MigrationFinalized();
    }

    /// @notice Mint unlimited ERC-1155 editions of yesterday's locked Sheet during its 24h window.
    function mintIssue(uint256 dayId, uint256 quantity) external payable nonReentrant {
        if (!isIssueMintOpen(dayId)) revert IssueMintNotOpen();
        if (quantity == 0) revert ZeroQuantity();
        if (msg.value != ISSUE_PRICE * quantity) revert IncorrectPayment();

        if (totalGlyphs[dayId] > 0) {
            uint256 typistShare = (msg.value * TYPIST_SHARE_BPS) / BPS_DENOMINATOR;
            uint256 protocolShare = msg.value - typistShare;
            typistPool[dayId] += typistShare;
            protocolAccrued += protocolShare;
        } else {
            protocolAccrued += msg.value;
        }

        issueMinted[dayId] += quantity;
        _mint(msg.sender, dayId, quantity, "");

        emit IssueMinted(dayId, msg.sender, quantity, msg.value);
    }

    /// @notice Returns the currently claimable ETH for a Typist on a specific dayId.
    function claimableEarnings(uint256 dayId, address typist) public view returns (uint256) {
        uint256 total = totalGlyphs[dayId];
        if (total == 0) return 0;
        uint256 mine = typistGlyphs[dayId][typist];
        if (mine == 0) return 0;
        uint256 entitled = (typistPool[dayId] * mine) / total;
        uint256 alreadyClaimed = claimedByTypist[dayId][typist];
        if (entitled <= alreadyClaimed) return 0;
        return entitled - alreadyClaimed;
    }

    /// @notice Pull-based ETH claim for contributing Typists across one or more Issue days.
    function claimEarnings(uint256[] calldata dayIds) external nonReentrant {
        uint256 totalPayout = 0;
        uint256 len = dayIds.length;
        for (uint256 i = 0; i < len; ) {
            uint256 dayId = dayIds[i];
            uint256 due = claimableEarnings(dayId, msg.sender);
            if (due > 0) {
                claimedByTypist[dayId][msg.sender] += due;
                totalPayout += due;
            }
            unchecked {
                ++i;
            }
        }
        if (totalPayout == 0) revert NothingToClaim();

        (bool ok, ) = msg.sender.call{value: totalPayout}("");
        if (!ok) revert TransferFailed();

        emit EarningsClaimed(msg.sender, totalPayout, dayIds);
    }

    /// @notice Withdraw strictly the 10% protocol share. Cannot touch Typist earnings pools.
    function withdrawProtocolFees() external nonReentrant {
        if (msg.sender != owner() && msg.sender != treasury) revert Unauthorized();
        uint256 amount = protocolAccrued;
        if (amount == 0) revert NothingToClaim();
        protocolAccrued = 0;

        (bool ok, ) = treasury.call{value: amount}("");
        if (!ok) revert TransferFailed();

        emit ProtocolFeesWithdrawn(treasury, amount);
    }

    function setRenderer(address _renderer) external onlyOwner {
        if (_renderer == address(0)) revert ZeroAddress();
        renderer = ITyptoRendererV2(_renderer);
        emit RendererUpdated(_renderer);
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

    /// @notice Returns the full 625-byte sheet state for a given dayId.
    function getSheet(uint256 dayId) public view returns (bytes memory) {
        bytes memory grid = new bytes(GRID_SIZE);
        for (uint16 i = 0; i < GRID_SIZE; ) {
            grid[i] = bytes1(sheetCell[dayId][i]);
            unchecked {
                ++i;
            }
        }
        return grid;
    }

    /// @notice ERC-7572 collection-level metadata for marketplaces.
    function contractURI() external view returns (string memory) {
        string memory logo =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000"><rect width="1000" height="1000" fill="#0A0A0A"/><path fill="#FAFAFA" fill-rule="evenodd" d="M230 230H770V770H230Z M286 286V714H714V286Z"/><rect x="472" y="364" width="56" height="272" fill="#FAFAFA"/><rect x="388" y="364" width="56" height="56" fill="#FAFAFA"/><rect x="556" y="364" width="56" height="56" fill="#FAFAFA"/></svg>';
        string memory json = string.concat(
            '{"name":"Typto Issues",',
            '"description":"Daily 1:1 monochrome Issues from Typto, the 25x25 collaborative typewriter grid on Base. Each locked Sheet opens as a 24-hour unlimited Open Edition, and 90% of mint proceeds go to that day\'s Typists.",',
            '"image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(logo)),
            '",',
            '"external_link":"https://typto.fun",',
            '"seller_fee_basis_points":500,',
            '"fee_recipient":"',
            Strings.toHexString(royaltyReceiver),
            '"}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    /// @notice On-chain ERC-1155 metadata with embedded 1:1 monochrome SVG cover and HTML animation_url.
    function uri(uint256 dayId) public view override returns (string memory) {
        return renderer.tokenURI(
            dayId,
            getSheet(dayId),
            totalGlyphs[dayId],
            issueMinted[dayId],
            _dayStamps[dayId]
        );
    }

    function supportsInterface(bytes4 interfaceId) public view override(ERC1155, ERC2981) returns (bool) {
        return super.supportsInterface(interfaceId);
    }

    /// @notice Allows printable ASCII letters (A-Z, a-z), digits (0-9), and standard punctuation (0x21..0x7E).
    function _isAllowedChar(uint8 ch) internal pure returns (bool) {
        return ch >= 0x21 && ch <= 0x7E;
    }
}

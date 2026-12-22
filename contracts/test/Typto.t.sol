// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {TyptoKeycap} from "../src/TyptoKeycap.sol";
import {TyptoRenderer} from "../src/TyptoRenderer.sol";
import {TyptoIssues} from "../src/TyptoIssues.sol";

contract TyptoTest is Test {
    using MessageHashUtils for bytes32;

    uint256 constant MINT_START = 1798102800;   // 2026-12-24 09:00 UTC
    uint256 constant SHEET_START = 1798113600; // 2026-12-24 12:00 UTC

    address owner = address(this);
    address treasury = makeAddr("treasury");
    address royaltyReceiver = makeAddr("royaltyReceiver");
    uint256 signerPk = 0xA11CE;
    address signer = vm.addr(signerPk);

    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address collector = makeAddr("collector");

    TyptoRenderer renderer;
    TyptoKeycap keycap;
    TyptoIssues issues;

    function setUp() public {
        vm.warp(MINT_START - 1 hours);
        renderer = new TyptoRenderer();
        keycap = new TyptoKeycap(treasury, royaltyReceiver, signer, MINT_START, true);
        issues = new TyptoIssues(address(keycap), address(renderer), treasury, royaltyReceiver, SHEET_START);

        vm.deal(alice, 10 ether);
        vm.deal(bob, 10 ether);
        vm.deal(collector, 10 ether);
    }

    function _signPermit(address minter, uint256 deadline, uint256 nonce) internal view returns (bytes memory) {
        bytes32 digest = keccak256(
            abi.encodePacked(address(keycap), block.chainid, minter, deadline, nonce)
        ).toEthSignedMessageHash();
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(signerPk, digest);
        return abi.encodePacked(r, s, v);
    }

    function test_GenesisMintAndCapAt20() public {
        address[] memory batch = new address[](20);
        for (uint256 i = 0; i < 20; i++) {
            batch[i] = address(uint160(0x1000 + i));
        }
        keycap.mintGenesis(batch);
        assertEq(keycap.genesisMinted(), 20);
        assertEq(keycap.totalSupply(), 20);
        assertEq(keycap.ownerOf(1), address(uint160(0x1000)));
        assertEq(keycap.ownerOf(20), address(uint160(0x1013)));

        address[] memory extra = new address[](1);
        extra[0] = alice;
        vm.expectRevert(TyptoKeycap.GenesisLimitExceeded.selector);
        keycap.mintGenesis(extra);
    }

    function test_Royalty5PercentERC2981() public {
        (address kReceiver, uint256 kAmount) = keycap.royaltyInfo(1, 1 ether);
        assertEq(kReceiver, royaltyReceiver);
        assertEq(kAmount, 0.05 ether);
        assertTrue(keycap.supportsInterface(0x2a55205a));

        (address iReceiver, uint256 iAmount) = issues.royaltyInfo(1, 1 ether);
        assertEq(iReceiver, royaltyReceiver);
        assertEq(iAmount, 0.05 ether);
        assertTrue(issues.supportsInterface(0x2a55205a));

        // Updating treasury must NOT overwrite royaltyReceiver
        address newTreasury = makeAddr("newTreasury");
        keycap.setTreasury(newTreasury);
        issues.setTreasury(newTreasury);
        assertEq(keycap.treasury(), newTreasury);
        assertEq(issues.treasury(), newTreasury);
        (address kReceiverAfter, ) = keycap.royaltyInfo(1, 1 ether);
        (address iReceiverAfter, ) = issues.royaltyInfo(1, 1 ether);
        assertEq(kReceiverAfter, royaltyReceiver);
        assertEq(iReceiverAfter, royaltyReceiver);

        // Updating royaltyReceiver updates ERC-2981 on both contracts
        address newRoyalty = makeAddr("newRoyalty");
        keycap.setRoyaltyReceiver(newRoyalty);
        issues.setRoyaltyReceiver(newRoyalty);
        (kReceiverAfter, ) = keycap.royaltyInfo(1, 1 ether);
        (iReceiverAfter, ) = issues.royaltyInfo(1, 1 ether);
        assertEq(kReceiverAfter, newRoyalty);
        assertEq(iReceiverAfter, newRoyalty);
    }

    function test_HourlyDripCapAt10AndResumesAfterMint() public {
        // Before mintStart: 0 slots
        assertEq(keycap.availableSlots(), 0);

        // At mintStart (09:00 UTC): 1 slot opens
        vm.warp(MINT_START);
        assertEq(keycap.availableSlots(), 1);

        // After 3 hours: 4 slots
        vm.warp(MINT_START + 3 hours);
        assertEq(keycap.availableSlots(), 4);

        // After 20 hours: capped strictly at 10
        vm.warp(MINT_START + 20 hours);
        assertEq(keycap.availableSlots(), 10);
        assertEq(keycap.secondsUntilNextSlot(), 0);

        // Alice mints 1 -> drops to 9, timer restarts for next slot
        uint256 deadline = block.timestamp + 10 minutes;
        bytes memory sig = _signPermit(alice, deadline, 1);
        vm.prank(alice);
        keycap.mint{value: 0.0006 ether}(deadline, 1, sig);

        assertEq(keycap.availableSlots(), 9);
        assertEq(keycap.secondsUntilNextSlot(), 1 hours);

        // 1 hour later, back to 10
        vm.warp(block.timestamp + 1 hours);
        assertEq(keycap.availableSlots(), 10);
    }

    function test_AntiSniperSignatureAndCooldown() public {
        vm.warp(MINT_START + 2 hours);
        uint256 deadline = block.timestamp + 5 minutes;

        // Invalid signature reverts
        bytes memory badSig = _signPermit(bob, deadline, 10);
        vm.prank(alice);
        vm.expectRevert(TyptoKeycap.InvalidSignature.selector);
        keycap.mint{value: 0.0006 ether}(deadline, 10, badSig);

        // Valid signature succeeds
        bytes memory goodSig = _signPermit(alice, deadline, 11);
        vm.prank(alice);
        keycap.mint{value: 0.0006 ether}(deadline, 11, goodSig);
        assertEq(keycap.balanceOf(alice), 1);

        // Immediate second mint from same wallet reverts due to cooldown
        bytes memory goodSig2 = _signPermit(alice, deadline, 12);
        vm.prank(alice);
        vm.expectRevert(TyptoKeycap.CooldownActive.selector);
        keycap.mint{value: 0.0006 ether}(deadline, 12, goodSig2);

        // After 12h cooldown, Alice can mint again
        vm.warp(block.timestamp + 12 hours);
        uint256 deadline2 = block.timestamp + 5 minutes;
        bytes memory goodSig3 = _signPermit(alice, deadline2, 13);
        vm.prank(alice);
        keycap.mint{value: 0.0006 ether}(deadline2, 13, goodSig3);
        assertEq(keycap.balanceOf(alice), 2);
    }

    function test_KeycapWithdrawToTreasury() public {
        vm.warp(MINT_START);
        keycap.setSignatureRequired(false);
        vm.prank(alice);
        keycap.mint{value: 0.0006 ether}(0, 0, "");

        uint256 beforeBal = treasury.balance;
        keycap.withdraw();
        assertEq(treasury.balance - beforeBal, 0.0006 ether);
    }

    function test_StampQuotaNoOverwriteAndAllowedChars() public {
        // Seed Alice and Bob with Genesis Keycaps #1 and #2
        address[] memory g = new address[](2);
        g[0] = alice;
        g[1] = bob;
        keycap.mintGenesis(g);

        // Before 12:00 UTC, sheet is not started
        assertEq(issues.currentDayId(), 0);
        uint16[] memory cells1 = new uint16[](1);
        uint8[] memory chars1 = new uint8[](1);
        cells1[0] = 0;
        chars1[0] = uint8(bytes1("T"));
        vm.prank(alice);
        vm.expectRevert(TyptoIssues.SheetNotStarted.selector);
        issues.stamp(1, 1, cells1, chars1);

        // At 12:00 UTC: Day 1 opens
        vm.warp(SHEET_START);
        assertEq(issues.currentDayId(), 1);

        // Reject space (0x20) or control char
        chars1[0] = 0x20;
        vm.prank(alice);
        vm.expectRevert(TyptoIssues.InvalidCharacter.selector);
        issues.stamp(1, 1, cells1, chars1);

        // Alice stamps "TYPTO" (5 glyphs) across cells 0..4
        uint16[] memory fiveCells = new uint16[](5);
        uint8[] memory fiveChars = new uint8[](5);
        fiveCells[0] = 0; fiveChars[0] = uint8(bytes1("T"));
        fiveCells[1] = 1; fiveChars[1] = uint8(bytes1("Y"));
        fiveCells[2] = 2; fiveChars[2] = uint8(bytes1("P"));
        fiveCells[3] = 3; fiveChars[3] = uint8(bytes1("T"));
        fiveCells[4] = 4; fiveChars[4] = uint8(bytes1("O"));

        vm.prank(alice);
        issues.stamp(1, 1, fiveCells, fiveChars);
        assertEq(issues.glyphsUsedByKeycap(1, 1), 5);
        assertEq(issues.totalGlyphs(1), 5);

        // 6th glyph by Alice on same day reverts (QuotaExceeded)
        cells1[0] = 5;
        chars1[0] = uint8(bytes1("!"));
        vm.prank(alice);
        vm.expectRevert(TyptoIssues.QuotaExceeded.selector);
        issues.stamp(1, 1, cells1, chars1);

        // Bob tries to overwrite cell 0 -> reverts (CellAlreadyFilled)
        cells1[0] = 0;
        chars1[0] = uint8(bytes1("X"));
        vm.prank(bob);
        vm.expectRevert(TyptoIssues.CellAlreadyFilled.selector);
        issues.stamp(1, 2, cells1, chars1);
    }

    function test_DailyResetOpenEdition90_10SplitAndClaim() public {
        address[] memory g = new address[](2);
        g[0] = alice;
        g[1] = bob;
        keycap.mintGenesis(g);

        // Day 1 at 12:00 UTC
        vm.warp(SHEET_START);

        // Alice stamps 3 glyphs, Bob stamps 2 glyphs (total 5 glyphs: 60% / 40%)
        uint16[] memory aCells = new uint16[](3);
        uint8[] memory aChars = new uint8[](3);
        aCells[0] = 0; aChars[0] = uint8(bytes1("B"));
        aCells[1] = 1; aChars[1] = uint8(bytes1("A"));
        aCells[2] = 2; aChars[2] = uint8(bytes1("S"));
        vm.prank(alice);
        issues.stamp(1, 1, aCells, aChars);

        uint16[] memory bCells = new uint16[](2);
        uint8[] memory bChars = new uint8[](2);
        bCells[0] = 3; bChars[0] = uint8(bytes1("E"));
        bCells[1] = 4; bChars[1] = uint8(bytes1("!"));
        vm.prank(bob);
        issues.stamp(1, 2, bCells, bChars);

        // Issue #1 mint cannot open during Day 1
        assertFalse(issues.isIssueMintOpen(1));
        vm.prank(collector);
        vm.expectRevert(TyptoIssues.IssueMintNotOpen.selector);
        issues.mintIssue{value: 0.0003 ether}(1, 1);

        // Advance exactly 24h -> 2026-12-25 12:00 UTC: Day 2 starts, Issue #1 Open Edition opens
        vm.warp(SHEET_START + 24 hours);
        assertEq(issues.currentDayId(), 2);
        assertTrue(issues.isIssueMintOpen(1));

        // Collector mints 100 editions of Issue #1 (0.03 ETH total)
        vm.prank(collector);
        issues.mintIssue{value: 0.03 ether}(1, 100);
        assertEq(issues.balanceOf(collector, 1), 100);
        assertEq(issues.issueMinted(1), 100);

        // 90% = 0.027 ETH to Typists, 10% = 0.003 ETH to protocol
        assertEq(issues.typistPool(1), 0.027 ether);
        assertEq(issues.protocolAccrued(), 0.003 ether);

        // Alice (3/5 = 60%) -> 0.0162 ETH; Bob (2/5 = 40%) -> 0.0108 ETH
        assertEq(issues.claimableEarnings(1, alice), 0.0162 ether);
        assertEq(issues.claimableEarnings(1, bob), 0.0108 ether);

        // Admin withdraws protocol fees -> ONLY 0.003 ETH moves, Typist pool untouched
        uint256 treasuryBefore = treasury.balance;
        issues.withdrawProtocolFees();
        assertEq(treasury.balance - treasuryBefore, 0.003 ether);
        assertEq(address(issues).balance, 0.027 ether);

        // Alice & Bob claim their exact shares
        uint256[] memory dayIds = new uint256[](1);
        dayIds[0] = 1;

        uint256 aliceBefore = alice.balance;
        vm.prank(alice);
        issues.claimEarnings(dayIds);
        assertEq(alice.balance - aliceBefore, 0.0162 ether);
        assertEq(issues.claimableEarnings(1, alice), 0);

        uint256 bobBefore = bob.balance;
        vm.prank(bob);
        issues.claimEarnings(dayIds);
        assertEq(bob.balance - bobBefore, 0.0108 ether);
        assertEq(address(issues).balance, 0);

        // After another 24h, Issue #1 mint window closes
        vm.warp(SHEET_START + 48 hours);
        assertFalse(issues.isIssueMintOpen(1));
        vm.prank(collector);
        vm.expectRevert(TyptoIssues.IssueMintNotOpen.selector);
        issues.mintIssue{value: 0.0003 ether}(1, 1);
    }

    function test_OnChain1to1SVGRendererAndEscaping() public {
        address[] memory g = new address[](1);
        g[0] = alice;
        keycap.mintGenesis(g);

        vm.warp(SHEET_START);
        uint16[] memory cells = new uint16[](3);
        uint8[] memory chars = new uint8[](3);
        cells[0] = 0; chars[0] = uint8(bytes1("<"));
        cells[1] = 1; chars[1] = uint8(bytes1("&"));
        cells[2] = 624; chars[2] = uint8(bytes1(">"));

        vm.prank(alice);
        issues.stamp(1, 1, cells, chars);

        bytes memory grid = issues.getSheet(1);
        assertEq(grid.length, 625);

        string memory svg = renderer.renderSVG(1, grid);
        assertTrue(bytes(svg).length > 100);
        // Verify 1:1 1000x1000 square viewBox and XML escaping
        assertTrue(_contains(svg, 'viewBox="0 0 1000 1000"'));
        assertTrue(_contains(svg, "&lt;"));
        assertTrue(_contains(svg, "&amp;"));
        assertTrue(_contains(svg, "&gt;"));

        string memory uriStr = issues.uri(1);
        assertTrue(_contains(uriStr, "data:application/json;base64,"));
    }

    function _decodeDataJson(string memory uri) internal pure returns (string memory) {
        bytes memory b = bytes(uri);
        bytes memory prefix = bytes("data:application/json;base64,");
        require(b.length > prefix.length, "not data uri");
        for (uint256 j = 0; j < prefix.length; j++) {
            require(b[j] == prefix[j], "bad prefix");
        }
        bytes memory enc = new bytes(b.length - prefix.length);
        for (uint256 j = 0; j < enc.length; j++) {
            enc[j] = b[j + prefix.length];
        }
        return string(_b64decode(string(enc)));
    }

    function _b64decode(string memory data) internal pure returns (bytes memory) {
        bytes memory input = bytes(data);
        uint256 len = input.length;
        uint256 pad = 0;
        if (len > 0 && input[len - 1] == "=") pad++;
        if (len > 1 && input[len - 2] == "=") pad++;
        bytes memory out = new bytes((len / 4) * 3 - pad);
        uint256 o = 0;
        for (uint256 p = 0; p < len; p += 4) {
            uint256 n = 0;
            for (uint256 q = 0; q < 4; q++) {
                n = (n << 6) | (input[p + q] == "=" ? 0 : _b64val(input[p + q]));
            }
            if (o < out.length) out[o++] = bytes1(uint8(n >> 16));
            if (o < out.length) out[o++] = bytes1(uint8(n >> 8));
            if (o < out.length) out[o++] = bytes1(uint8(n));
        }
        return out;
    }

    function _b64val(bytes1 c) internal pure returns (uint256) {
        uint8 v = uint8(c);
        if (v >= 65 && v <= 90) return v - 65;
        if (v >= 97 && v <= 122) return v - 71;
        if (v >= 48 && v <= 57) return v + 4;
        if (v == 43) return 62;
        if (v == 47) return 63;
        revert("bad b64");
    }

    function test_KeycapContractURIAndLogoTokenURI() public {
        string memory json = _decodeDataJson(keycap.contractURI());
        assertTrue(_contains(json, '"name":"Typto Keycap"'));
        assertTrue(_contains(json, '"external_link":"https://typto.fun"'));
        assertTrue(_contains(json, '"seller_fee_basis_points":500'));
        assertTrue(_contains(json, string.concat('"fee_recipient":"', vm.toLowercase(Strings.toHexString(royaltyReceiver)), '"')));
        assertTrue(_contains(json, '"image":"data:image/svg+xml;base64,'));

        address[] memory g = new address[](1);
        g[0] = alice;
        keycap.mintGenesis(g);
        string memory tokenJson = _decodeDataJson(keycap.tokenURI(1));
        assertTrue(_contains(tokenJson, '"name":"Typto Keycap #1"'));
        assertTrue(_contains(tokenJson, '"image":"data:image/svg+xml;base64,'));
    }

    function test_IssuesContractURI() public view {
        string memory json = _decodeDataJson(issues.contractURI());
        assertTrue(_contains(json, '"name":"Typto Issues"'));
        assertTrue(_contains(json, '"external_link":"https://typto.fun"'));
        assertTrue(_contains(json, '"seller_fee_basis_points":500'));
        assertTrue(_contains(json, string.concat('"fee_recipient":"', vm.toLowercase(Strings.toHexString(royaltyReceiver)), '"')));
        assertTrue(_contains(json, '"image":"data:image/svg+xml;base64,'));
    }

    function _contains(string memory haystack, string memory needle) internal pure returns (bool) {
        bytes memory h = bytes(haystack);
        bytes memory n = bytes(needle);
        if (n.length > h.length) return false;
        for (uint256 i = 0; i <= h.length - n.length; i++) {
            bool matchFound = true;
            for (uint256 j = 0; j < n.length; j++) {
                if (h[i + j] != n[j]) {
                    matchFound = false;
                    break;
                }
            }
            if (matchFound) return true;
        }
        return false;
    }
}

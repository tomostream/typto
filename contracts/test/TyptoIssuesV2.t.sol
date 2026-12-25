// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console2} from "forge-std/Test.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ITyptoRendererV2} from "../src/ITyptoRendererV2.sol";
import {TyptoRendererV2} from "../src/TyptoRendererV2.sol";
import {TyptoIssuesV2} from "../src/TyptoIssuesV2.sol";

contract MockKeycap is ERC721 {
    constructor() ERC721("MockKeycap", "MKC") {}
    function mint(address to, uint256 tokenId) external {
        _mint(to, tokenId);
    }
}

contract DummyRenderer is ITyptoRendererV2 {
    function renderSVG(uint256, bytes memory) external pure returns (string memory) {
        return "<svg>v3</svg>";
    }
    function renderAnimationHTML(uint256, bytes memory, uint256, StampEntry[] memory) external pure returns (string memory) {
        return "<html>v3</html>";
    }
    function tokenURI(uint256, bytes memory, uint256, uint256, StampEntry[] memory) external pure returns (string memory) {
        return "data:application/json;base64,eyJuYW1lIjoidjMifQ==";
    }
}

contract TyptoIssuesV2Test is Test {
    MockKeycap keycap;
    TyptoRendererV2 renderer;
    TyptoIssuesV2 issues;

    address owner = address(this);
    address treasury = address(0x1001);
    address royalty = address(0x1002);
    address alice = address(0xA11CE);
    address bob = address(0xB0B);
    address collector = address(0xC011EC);

    uint256 sheetStart = 1_798_113_600;

    function setUp() public {
        vm.warp(sheetStart + 1 hours); // Day 1
        keycap = new MockKeycap();
        renderer = new TyptoRendererV2();
        issues = new TyptoIssuesV2(address(keycap), address(renderer), treasury, royalty, sheetStart);

        keycap.mint(alice, 1);
        keycap.mint(bob, 2);
        vm.deal(collector, 10 ether);
    }

    function test_SetRendererAccessControlAndLiveUpgrade() public {
        DummyRenderer v3 = new DummyRenderer();

        vm.prank(alice);
        vm.expectRevert();
        issues.setRenderer(address(v3));

        vm.expectRevert(TyptoIssuesV2.ZeroAddress.selector);
        issues.setRenderer(address(0));

        issues.setRenderer(address(v3));
        assertEq(address(issues.renderer()), address(v3));
        assertEq(issues.uri(1), "data:application/json;base64,eyJuYW1lIjoidjMifQ==");
    }

    function test_SeedDay1SnapshotAndFinalizeMigration() public {
        uint16[] memory cells = new uint16[](3);
        uint8[] memory chars = new uint8[](3);
        address[] memory typists = new address[](3);
        uint256[] memory keycapIds = new uint256[](3);

        cells[0] = 100; chars[0] = uint8(bytes1("H")); typists[0] = alice; keycapIds[0] = 1;
        cells[1] = 101; chars[1] = uint8(bytes1("I")); typists[1] = alice; keycapIds[1] = 1;
        cells[2] = 102; chars[2] = uint8(bytes1("!")); typists[2] = bob;   keycapIds[2] = 2;

        vm.prank(alice);
        vm.expectRevert();
        issues.seedDay1Snapshot(cells, chars, typists, keycapIds);

        issues.seedDay1Snapshot(cells, chars, typists, keycapIds);

        assertEq(issues.totalGlyphs(1), 3);
        assertEq(issues.typistGlyphs(1, alice), 2);
        assertEq(issues.typistGlyphs(1, bob), 1);
        assertEq(issues.glyphsUsedByKeycap(1, 1), 2);
        assertEq(issues.glyphsUsedByKeycap(1, 2), 1);
        assertEq(issues.sheetCell(1, 100), uint8(bytes1("H")));
        assertEq(issues.sheetCellAuthor(1, 102), bob);

        ITyptoRendererV2.StampEntry[] memory stamps = issues.getDayStamps(1);
        assertEq(stamps.length, 3);
        assertEq(stamps[0].typist, alice);
        assertEq(stamps[0].cellIndex, 100);
        assertEq(stamps[2].typist, bob);
        assertEq(stamps[2].charCode, uint8(bytes1("!")));

        issues.finalizeMigration();
        assertTrue(issues.migrationFinalized());

        vm.expectRevert(TyptoIssuesV2.MigrationAlreadyFinalized.selector);
        issues.seedDay1Snapshot(cells, chars, typists, keycapIds);

        vm.expectRevert(TyptoIssuesV2.MigrationAlreadyFinalized.selector);
        issues.finalizeMigration();
    }

    function test_StampAppendsLogAndEnforcesQuotaAndNoOverwrite() public {
        uint16[] memory c1 = new uint16[](3);
        uint8[] memory ch1 = new uint8[](3);
        c1[0] = 0; ch1[0] = 0x41; // A
        c1[1] = 1; ch1[1] = 0x42; // B
        c1[2] = 2; ch1[2] = 0x43; // C

        vm.prank(alice);
        issues.stamp(1, 1, c1, ch1);
        assertEq(issues.getDayStamps(1).length, 3);

        // Overwrite blocked
        uint16[] memory dup = new uint16[](1);
        uint8[] memory dupCh = new uint8[](1);
        dup[0] = 1; dupCh[0] = 0x5A;
        vm.prank(bob);
        vm.expectRevert(TyptoIssuesV2.CellAlreadyFilled.selector);
        issues.stamp(1, 2, dup, dupCh);

        // Exceeds 5 glyphs/day for keycap 1
        uint16[] memory c2 = new uint16[](3);
        uint8[] memory ch2 = new uint8[](3);
        c2[0] = 3; ch2[0] = 0x44;
        c2[1] = 4; ch2[1] = 0x45;
        c2[2] = 5; ch2[2] = 0x46;
        vm.prank(alice);
        vm.expectRevert(TyptoIssuesV2.QuotaExceeded.selector);
        issues.stamp(1, 1, c2, ch2);
    }

    function test_RevenueSplitAndMultiDayClaim() public {
        // Day 1: alice 2 glyphs, bob 1 glyph
        uint16[] memory ca = new uint16[](2);
        uint8[] memory cha = new uint8[](2);
        ca[0] = 10; cha[0] = 0x41;
        ca[1] = 11; cha[1] = 0x42;
        vm.prank(alice);
        issues.stamp(1, 1, ca, cha);

        uint16[] memory cb = new uint16[](1);
        uint8[] memory chb = new uint8[](1);
        cb[0] = 12; chb[0] = 0x43;
        vm.prank(bob);
        issues.stamp(1, 2, cb, chb);

        // Day 2: Issue 1 mint opens, alice also stamps 1 glyph on Day 2
        vm.warp(sheetStart + 24 hours + 10);
        vm.prank(collector);
        issues.mintIssue{value: 0.003 ether}(1, 10);

        assertEq(issues.typistPool(1), 0.0027 ether);
        assertEq(issues.protocolAccrued(), 0.0003 ether);

        uint16[] memory c2 = new uint16[](1);
        uint8[] memory ch2 = new uint8[](1);
        c2[0] = 50; ch2[0] = 0x58;
        vm.prank(alice);
        issues.stamp(2, 1, c2, ch2);

        // Day 3: Issue 2 mint opens
        vm.warp(sheetStart + 48 hours + 10);
        vm.prank(collector);
        issues.mintIssue{value: 0.0006 ether}(2, 2);

        // Alice claims both Day 1 and Day 2 in one tx
        uint256[] memory daysToClaim = new uint256[](2);
        daysToClaim[0] = 1;
        daysToClaim[1] = 2;

        uint256 aliceBefore = alice.balance;
        vm.prank(alice);
        issues.claimEarnings(daysToClaim);
        uint256 expectedAlice = (0.0027 ether * 2) / 3 + 0.00054 ether;
        assertEq(alice.balance - aliceBefore, expectedAlice);

        // Treasury withdraws protocol fees
        uint256 treasBefore = treasury.balance;
        vm.prank(treasury);
        issues.withdrawProtocolFees();
        assertEq(treasury.balance - treasBefore, 0.00036 ether);
    }

    function test_UriContainsImageAndAnimationUrl_AndEmptySheet() public view {
        string memory u = issues.uri(1);
        assertGt(bytes(u).length, 100);
        // Check prefix
        bytes memory prefix = bytes("data:application/json;base64,");
        for (uint256 i = 0; i < prefix.length; i++) {
            assertEq(bytes(u)[i], prefix[i]);
        }
        string memory html = renderer.renderAnimationHTML(1, issues.getSheet(1), 0, issues.getDayStamps(1));
        assertGt(bytes(html).length, 1000);
    }

    function test_Full625CellSheetUriGasBenchmark() public {
        // Fill all 625 cells using 125 keycaps across 25 distinct typists
        for (uint256 k = 0; k < 125; k++) {
            address typist = address(uint160(0x2000 + (k % 25)));
            uint256 tokenId = 100 + k;
            keycap.mint(typist, tokenId);

            uint16[] memory cells = new uint16[](5);
            uint8[] memory chars = new uint8[](5);
            for (uint256 j = 0; j < 5; j++) {
                uint16 idx = uint16(k * 5 + j);
                cells[j] = idx;
                chars[j] = uint8(0x21 + (idx % 90));
            }
            vm.prank(typist);
            issues.stamp(1, tokenId, cells, chars);
        }

        assertEq(issues.totalGlyphs(1), 625);

        uint256 gasBefore = gasleft();
        string memory u = issues.uri(1);
        uint256 gasUsed = gasBefore - gasleft();

        console2.log("625-cell uri(1) gas used:", gasUsed);
        console2.log("625-cell uri(1) total bytes:", bytes(u).length);
        // Must comfortably stay under standard 30M RPC eth_call gas limit!
        assertLt(gasUsed, 25_000_000);
    }
}

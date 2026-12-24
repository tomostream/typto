// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console2} from "forge-std/Test.sol";
import {TyptoKeycapRouter} from "../src/TyptoKeycapRouter.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";

interface IKeycapV1 {
    function owner() external view returns (address);
    function ownerOf(uint256 tokenId) external view returns (address);
    function availableSlots() external view returns (uint256);
    function walletCooldown() external view returns (uint256);
    function setWalletCooldown(uint256 cooldown) external;
    function mint(uint256 deadline, uint256 nonce, bytes calldata signature) external payable;
    function safeTransferFrom(address from, address to, uint256 tokenId) external;
    function nextTokenId() external view returns (uint256);
    function lastMintAt(address) external view returns (uint256);
}

interface IIssuesV1 {
    function keycap() external view returns (address);
}

contract TyptoKeycapRouterTest is Test {
    address constant KEYCAP = 0x0C27570F98Ab56b16d1B544c9a42B3290b81CA69;
    address constant ISSUES = 0xd20253c5cE6E59126F937691ab5e46a0C201dCAA;
    address constant TYPTO = 0x016b77a95fCEaE9271E85C8e89501Ec5001AccCC;
    address constant DEAD = 0x000000000000000000000000000000000000dEaD;
    address constant V1_OWNER = 0x4a88B426AEBec69176F9f20d6c6a84EC68eed01c;

    uint256 constant PRICE = 0.0006 ether;
    uint256 constant BURN = 156_000 ether;

    IKeycapV1 keycap = IKeycapV1(KEYCAP);
    IERC20 typto = IERC20(TYPTO);
    TyptoKeycapRouter router;

    address user1 = address(0xA11CE001);
    address user2 = address(0xB0B0002);

    function setUp() public {
        vm.createSelectFork("https://base-rpc.publicnode.com");
        router = new TyptoKeycapRouter(KEYCAP, TYPTO);
        _fund(user1);
        _fund(user2);
    }

    function _fund(address u) internal {
        vm.deal(u, 1 ether);
        deal(TYPTO, u, 1_000_000 ether);
        vm.prank(u);
        typto.approve(address(router), type(uint256).max);
    }

    /// @dev Make sure at least one drip slot is available and that V1 does not
    ///      enforce its 12h wallet cooldown on the router address.
    function _openRouter() internal {
        vm.prank(V1_OWNER);
        keycap.setWalletCooldown(0);
    }

    function _ensureSlot() internal {
        uint256 guard = 0;
        while (keycap.availableSlots() == 0 && guard < 24) {
            vm.warp(block.timestamp + 1 hours);
            guard++;
        }
        require(keycap.availableSlots() > 0, "no slot");
    }

    function _mint(address u) internal returns (uint256) {
        vm.prank(u);
        return router.mintWithTyptoBurn{value: PRICE}();
    }

    // 1
    function test_01_SingleUserMint() public {
        _openRouter();
        _ensureSlot();
        uint256 kBalBefore = KEYCAP.balance;
        uint256 deadBefore = typto.balanceOf(DEAD);
        uint256 uTyptoBefore = typto.balanceOf(user1);
        uint256 expectedId = keycap.nextTokenId();

        uint256 g = gasleft();
        uint256 tokenId = _mint(user1);
        uint256 mintGas = g - gasleft();

        assertEq(tokenId, expectedId, "tokenId");
        assertEq(keycap.ownerOf(tokenId), user1, "owner");
        uint256 ethToKeycap = KEYCAP.balance - kBalBefore;
        uint256 typtoBurned = typto.balanceOf(DEAD) - deadBefore;
        assertEq(ethToKeycap, PRICE, "eth to keycap");
        assertEq(typtoBurned, BURN, "typto burned");
        assertEq(uTyptoBefore - typto.balanceOf(user1), BURN, "user paid burn");
        assertEq(address(router).balance, 0, "router eth");
        assertEq(typto.balanceOf(address(router)), 0, "router typto");
        assertEq(IERC721(KEYCAP).balanceOf(address(router)), 0, "router nft");
        assertEq(router.lastMintAt(user1), block.timestamp, "lastMintAt");

        console2.log("ethToKeycap (wei):", ethToKeycap);
        console2.log("typtoBurned (wei):", typtoBurned);
        console2.log("mintGas (incl. test overhead):", mintGas);
    }

    // 2
    function test_02_TwoUsersBackToBack() public {
        _openRouter();
        _ensureSlot();
        uint256 deadBefore = typto.balanceOf(DEAD);
        uint256 id1 = _mint(user1);
        _ensureSlot();
        uint256 id2 = _mint(user2);
        assertEq(keycap.ownerOf(id1), user1);
        assertEq(keycap.ownerOf(id2), user2);
        assertTrue(id1 != id2);
        assertEq(typto.balanceOf(DEAD) - deadBefore, 2 * BURN);
    }

    function test_02b_WithoutV1CooldownChange_SecondUserBlockedByV1() public {
        // Documents the trade-off: while V1 walletCooldown stays 12h, V1 records the
        // cooldown on the router address, so a second router user inside 12h fails.
        _ensureSlot();
        _mint(user1);
        _ensureSlot();
        vm.prank(user2);
        vm.expectRevert();
        router.mintWithTyptoBurn{value: PRICE}();
    }

    // 3 and 4
    function test_03_04_UserCooldown() public {
        _openRouter();
        _ensureSlot();
        _mint(user1);

        _ensureSlot();
        vm.prank(user1);
        vm.expectRevert(TyptoKeycapRouter.CooldownActive.selector);
        router.mintWithTyptoBurn{value: PRICE}();

        // One second before the 12 hour cooldown ends it must still revert.
        vm.warp(router.lastMintAt(user1) + 12 hours - 1);
        _ensureSlot();
        vm.prank(user1);
        vm.expectRevert(TyptoKeycapRouter.CooldownActive.selector);
        router.mintWithTyptoBurn{value: PRICE}();

        vm.warp(router.lastMintAt(user1) + 12 hours + 1);
        _ensureSlot();
        uint256 id = _mint(user1);
        assertEq(keycap.ownerOf(id), user1);
    }

    // 5
    function test_05_SetBurnAmount() public {
        _openRouter();
        vm.prank(user1);
        vm.expectRevert();
        router.setBurnAmount(1);

        router.setBurnAmount(200_000 ether);
        assertEq(router.burnAmount(), 200_000 ether);
        _ensureSlot();
        uint256 deadBefore = typto.balanceOf(DEAD);
        uint256 id = _mint(user1);
        assertEq(keycap.ownerOf(id), user1);
        assertEq(typto.balanceOf(DEAD) - deadBefore, 200_000 ether);

        router.setBurnAmount(0);
        assertEq(router.burnAmount(), 0);
        _ensureSlot();
        deadBefore = typto.balanceOf(DEAD);
        vm.prank(user2);
        typto.approve(address(router), 0);
        uint256 id2 = _mint(user2);
        assertEq(keycap.ownerOf(id2), user2);
        assertEq(typto.balanceOf(DEAD) - deadBefore, 0);
    }

    // 6
    function test_06_SetUserCooldown() public {
        vm.expectRevert(TyptoKeycapRouter.CooldownTooLong.selector);
        router.setUserCooldown(24 hours + 1);

        vm.prank(user1);
        vm.expectRevert();
        router.setUserCooldown(1 hours);

        router.setUserCooldown(24 hours);
        assertEq(router.userCooldown(), 24 hours);
        router.setUserCooldown(0);
        assertEq(router.userCooldown(), 0);
    }

    // 7
    function test_07_PausedAndNoSlots() public {
        _openRouter();
        router.setPaused(true);
        vm.prank(user1);
        vm.expectRevert(TyptoKeycapRouter.RouterPaused.selector);
        router.mintWithTyptoBurn{value: PRICE}();
        router.setPaused(false);

        // Drain all available slots with direct V1 mints from fresh wallets.
        uint256 i = 0;
        while (keycap.availableSlots() > 0) {
            address m = address(uint160(0xBEEF00 + i));
            vm.deal(m, 1 ether);
            vm.prank(m);
            keycap.mint{value: PRICE}(0, 0, "");
            i++;
            require(i < 20, "drain");
        }
        assertEq(keycap.availableSlots(), 0);
        uint256 uBefore = typto.balanceOf(user1);
        vm.prank(user1);
        vm.expectRevert(TyptoKeycapRouter.NoSlotsAvailable.selector);
        router.mintWithTyptoBurn{value: PRICE}();
        assertEq(typto.balanceOf(user1), uBefore, "no typto pulled");
        assertEq(router.lastMintAt(user1), 0);
    }

    // 8
    function test_08_WrongPayment() public {
        _openRouter();
        _ensureSlot();
        vm.prank(user1);
        vm.expectRevert(TyptoKeycapRouter.IncorrectPayment.selector);
        router.mintWithTyptoBurn{value: 0.0005 ether}();
        vm.prank(user1);
        vm.expectRevert(TyptoKeycapRouter.IncorrectPayment.selector);
        router.mintWithTyptoBurn{value: 0.0007 ether}();
    }

    // 9
    function test_09_UnsolicitedERC721Reverts() public {
        _openRouter();
        _ensureSlot();
        uint256 id = _mint(user1);
        vm.prank(user1);
        vm.expectRevert(TyptoKeycapRouter.UnexpectedReceiver.selector);
        keycap.safeTransferFrom(user1, address(router), id);
        assertEq(keycap.ownerOf(id), user1);

        // Direct call to the hook from a non-keycap address also reverts.
        vm.prank(user1);
        vm.expectRevert(TyptoKeycapRouter.UnexpectedReceiver.selector);
        router.onERC721Received(user1, user1, id, "");
    }

    // 10
    function test_10_InsufficientAllowanceOrBalance() public {
        _openRouter();
        _ensureSlot();
        uint256 kBefore = KEYCAP.balance;
        uint256 nextId = keycap.nextTokenId();

        vm.prank(user1);
        typto.approve(address(router), BURN - 1);
        vm.prank(user1);
        vm.expectRevert();
        router.mintWithTyptoBurn{value: PRICE}();

        address poor = address(0xDEADBEEF01);
        vm.deal(poor, 1 ether);
        deal(TYPTO, poor, BURN - 1);
        vm.prank(poor);
        typto.approve(address(router), type(uint256).max);
        vm.prank(poor);
        vm.expectRevert();
        router.mintWithTyptoBurn{value: PRICE}();

        assertEq(KEYCAP.balance, kBefore, "no eth moved");
        assertEq(keycap.nextTokenId(), nextId, "no keycap minted");
        assertEq(router.lastMintAt(user1), 0);
        assertEq(router.lastMintAt(poor), 0);
        assertEq(poor.balance, 1 ether);
    }

    // 11
    function test_11_GasCosts() public {
        _openRouter();
        _ensureSlot();

        uint256 g = gasleft();
        TyptoKeycapRouter r2 = new TyptoKeycapRouter(KEYCAP, TYPTO);
        uint256 deployExecGas = g - gasleft();
        uint256 codeLen = address(r2).code.length;

        vm.prank(user1);
        g = gasleft();
        router.mintWithTyptoBurn{value: PRICE}();
        uint256 mintCallGas = g - gasleft();

        // Intrinsic tx cost: 21000 + calldata (4 selector bytes, non-zero).
        uint256 deployGas = deployExecGas + 21000 + _creationCalldataCost();
        uint256 mintGas = mintCallGas + 21000 + 4 * 16;

        uint256 gasPriceWei = 0.006 gwei;
        uint256 ethUsd1e8 = 156581; // $1,565.81
        console2.log("deployExecGas:", deployExecGas);
        console2.log("deployGas (with intrinsic + calldata):", deployGas);
        console2.log("runtime code bytes:", codeLen);
        console2.log("mintCallGas:", mintCallGas);
        console2.log("mintGas (with intrinsic + calldata):", mintGas);
        console2.log("deploy cost USD (1e6 scale):", (deployGas * gasPriceWei * ethUsd1e8) / 1e14);
        console2.log("mint cost USD (1e6 scale):", (mintGas * gasPriceWei * ethUsd1e8) / 1e14);
    }

    function _creationCalldataCost() internal returns (uint256 cost) {
        bytes memory creation = abi.encodePacked(
            vm.getCode("TyptoKeycapRouter.sol:TyptoKeycapRouter"), abi.encode(KEYCAP, TYPTO)
        );
        for (uint256 i = 0; i < creation.length; i++) {
            cost += creation[i] == 0 ? 4 : 16;
        }
    }

    // 12
    function test_12_IssuesCompatibility() public {
        _openRouter();
        _ensureSlot();
        uint256 id = _mint(user1);
        assertEq(IIssuesV1(ISSUES).keycap(), KEYCAP);
        assertEq(IKeycapV1(IIssuesV1(ISSUES).keycap()).ownerOf(id), user1);
    }

    // Extra: signature overload works while V1 signatureRequired is false.
    function test_13_SignatureOverload() public {
        _openRouter();
        _ensureSlot();
        vm.prank(user1);
        uint256 id = router.mintWithTyptoBurn{value: PRICE}(block.timestamp + 600, 42, hex"1234");
        assertEq(keycap.ownerOf(id), user1);
    }

    function test_14_Defaults() public view {
        assertEq(router.burnAmount(), 156_000 ether);
        assertEq(router.userCooldown(), 12 hours);
        assertEq(router.paused(), false);
        assertEq(router.owner(), address(this));
        assertEq(address(router.keycap()), KEYCAP);
        assertEq(address(router.typto()), TYPTO);
    }
}

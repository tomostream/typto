// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {TyptoKeycapRouter} from "../src/TyptoKeycapRouter.sol";

/// @notice Dry-run deployment script for TyptoKeycapRouter on Base Mainnet.
///         Run WITHOUT --broadcast to simulate only:
///         forge script script/DeployKeycapRouter.s.sol --rpc-url https://base-rpc.publicnode.com
contract DeployKeycapRouter is Script {
    address constant KEYCAP_V1 = 0x0C27570F98Ab56b16d1B544c9a42B3290b81CA69;
    address constant TYPTO = 0x016b77a95fCEaE9271E85C8e89501Ec5001AccCC;

    function run() external {
        vm.startBroadcast();
        TyptoKeycapRouter router = new TyptoKeycapRouter(KEYCAP_V1, TYPTO);
        vm.stopBroadcast();

        console2.log("TyptoKeycapRouter:", address(router));
        console2.log("keycap:           ", address(router.keycap()));
        console2.log("typto:            ", address(router.typto()));
        console2.log("owner:            ", router.owner());
        console2.log("burnAmount:       ", router.burnAmount());
        console2.log("userCooldown:     ", router.userCooldown());
    }
}

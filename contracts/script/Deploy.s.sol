// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {TyptoKeycap} from "../src/TyptoKeycap.sol";
import {TyptoRenderer} from "../src/TyptoRenderer.sol";
import {TyptoIssues} from "../src/TyptoIssues.sol";

contract DeployTypto is Script {
    // Defaults: 2026-12-24T09:00:00Z and 2026-12-24T12:00:00Z
    uint256 constant DEFAULT_MINT_START = 1798102800;
    uint256 constant DEFAULT_SHEET_START = 1798113600;

    function run() external {
        address treasury = vm.envAddress("TREASURY");
        address royaltyReceiver = vm.envAddress("ROYALTY_RECEIVER");
        address signer = vm.envOr("SIGNER", treasury);
        uint256 mintStart = vm.envOr("MINT_START", DEFAULT_MINT_START);
        uint256 sheetStart = vm.envOr("SHEET_START", DEFAULT_SHEET_START);
        bool signatureRequired = vm.envOr("SIGNATURE_REQUIRED", false);

        vm.startBroadcast();

        TyptoRenderer renderer = new TyptoRenderer();
        TyptoKeycap keycap = new TyptoKeycap(treasury, royaltyReceiver, signer, mintStart, signatureRequired);
        TyptoIssues issues = new TyptoIssues(address(keycap), address(renderer), treasury, royaltyReceiver, sheetStart);

        vm.stopBroadcast();

        console2.log("TyptoRenderer:  ", address(renderer));
        console2.log("TyptoKeycap:    ", address(keycap));
        console2.log("TyptoIssues:    ", address(issues));
        console2.log("Treasury:       ", treasury);
        console2.log("RoyaltyReceiver:", royaltyReceiver);
        console2.log("Signer:         ", signer);
        console2.log("MintStart:      ", mintStart);
        console2.log("SheetStart:     ", sheetStart);
    }
}

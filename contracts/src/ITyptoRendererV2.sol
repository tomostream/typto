// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface ITyptoRendererV2 {
    struct StampEntry {
        address typist;
        uint16 cellIndex;
        uint8 charCode;
    }

    function renderSVG(uint256 dayId, bytes memory grid) external pure returns (string memory);

    function renderAnimationHTML(
        uint256 dayId,
        bytes memory grid,
        uint256 glyphCount,
        StampEntry[] memory stamps
    ) external pure returns (string memory);

    function tokenURI(
        uint256 dayId,
        bytes memory grid,
        uint256 glyphCount,
        uint256 mintCount,
        StampEntry[] memory stamps
    ) external pure returns (string memory);
}

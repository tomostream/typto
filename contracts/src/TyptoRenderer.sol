// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";

/// @title TyptoRenderer
/// @notice Read-only on-chain 1:1 square monochrome SVG renderer for Typto 25x25 Sheets.
contract TyptoRenderer {
    using Strings for uint256;

    uint256 public constant GRID_DIM = 25;
    uint256 public constant GRID_SIZE = 625;
    uint256 public constant CELL_PX = 40; // 25 * 40 = 1000x1000 square viewBox

    error InvalidGridLength();

    /// @notice Renders a 625-byte 25x25 sheet into a 1:1 monochrome SVG (1000x1000).
    function renderSVG(uint256 /* dayId */, bytes memory grid) public pure returns (string memory) {
        if (grid.length != GRID_SIZE) revert InvalidGridLength();

        bytes memory out = abi.encodePacked(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">',
            '<rect width="1000" height="1000" fill="#FFFFFF"/>',
            '<g stroke="#E5E5E5" stroke-width="1">'
        );

        // Internal 25x25 grid lines
        for (uint256 i = 1; i < GRID_DIM; ) {
            string memory pos = (i * CELL_PX).toString();
            out = abi.encodePacked(
                out,
                '<line x1="', pos, '" y1="0" x2="', pos, '" y2="1000"/>',
                '<line x1="0" y1="', pos, '" x2="1000" y2="', pos, '"/>'
            );
            unchecked {
                ++i;
            }
        }

        out = abi.encodePacked(
            out,
            '</g>',
            '<rect x="1" y="1" width="998" height="998" fill="none" stroke="#000000" stroke-width="2"/>',
            '<g font-family="ui-monospace, monospace" font-size="24" font-weight="600" fill="#000000" text-anchor="middle" dominant-baseline="central">'
        );

        for (uint256 idx = 0; idx < GRID_SIZE; ) {
            uint8 ch = uint8(grid[idx]);
            if (ch != 0) {
                uint256 row = idx / GRID_DIM;
                uint256 col = idx % GRID_DIM;
                uint256 cx = col * CELL_PX + (CELL_PX / 2);
                uint256 cy = row * CELL_PX + (CELL_PX / 2);
                out = abi.encodePacked(
                    out,
                    '<text x="', cx.toString(), '" y="', cy.toString(), '">',
                    _escapeChar(ch),
                    '</text>'
                );
            }
            unchecked {
                ++idx;
            }
        }

        out = abi.encodePacked(out, '</g></svg>');
        return string(out);
    }

    /// @notice Returns base64-encoded ERC-1155 JSON metadata with embedded 1:1 on-chain SVG.
    function tokenURI(
        uint256 dayId,
        bytes memory grid,
        uint256 glyphCount,
        uint256 mintCount
    ) external pure returns (string memory) {
        string memory svg = renderSVG(dayId, grid);
        string memory dayStr = dayId.toString();
        string memory json = string.concat(
            '{"name":"Typto Issue #',
            dayStr,
            '","description":"Collaborative 25x25 monochrome typewriter Sheet created on Day #',
            dayStr,
            ' of Typto. 90% of mint proceeds go directly to the contributing Typists.",',
            '"attributes":[{"trait_type":"Issue","value":"',
            dayStr,
            '"},{"trait_type":"Glyphs Stamped","value":"',
            glyphCount.toString(),
            '"},{"trait_type":"Editions Minted","value":"',
            mintCount.toString(),
            '"}],',
            '"image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(svg)),
            '"}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    function _escapeChar(uint8 ch) internal pure returns (string memory) {
        if (ch == 0x26) return "&amp;";
        if (ch == 0x3C) return "&lt;";
        if (ch == 0x3E) return "&gt;";
        if (ch == 0x22) return "&quot;";
        if (ch == 0x27) return "&#39;";
        bytes memory b = new bytes(1);
        b[0] = bytes1(ch);
        return string(b);
    }
}

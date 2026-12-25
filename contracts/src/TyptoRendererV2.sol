// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {ITyptoRendererV2} from "./ITyptoRendererV2.sol";

/// @title TyptoRendererV2
/// @notice Pure on-chain 1:1 monochrome SVG cover + self-contained animated HTML replay for Typto Issues V2.
contract TyptoRendererV2 is ITyptoRendererV2 {
    using Strings for uint256;

    uint256 public constant GRID_DIM = 25;
    uint256 public constant GRID_SIZE = 625;
    uint256 public constant CELL_PX = 40;
    uint256 public constant CANVAS_PX = 1000;

    bytes16 private constant HEX = "0123456789abcdef";

    /// @notice Renders a crisp 1000x1000 monochrome 25x25 SVG cover for a given dayId and 625-byte grid.
    function renderSVG(uint256 /* dayId */, bytes memory grid) public pure override returns (string memory) {
        require(grid.length == GRID_SIZE, "Invalid grid length");

        bytes memory gridLines = _buildGridLines();
        bytes[] memory rowChunks = new bytes[](GRID_DIM);

        for (uint256 row = 0; row < GRID_DIM; ) {
            bytes memory rowBuf;
            uint256 cy = row * CELL_PX + 28;
            for (uint256 col = 0; col < GRID_DIM; ) {
                uint8 ch = uint8(grid[row * GRID_DIM + col]);
                if (ch >= 0x21 && ch <= 0x7E) {
                    uint256 cx = col * CELL_PX + 20;
                    rowBuf = abi.encodePacked(
                        rowBuf,
                        '<text x="', cx.toString(), '" y="', cy.toString(), '">',
                        _escapeChar(ch),
                        '</text>'
                    );
                }
                unchecked {
                    ++col;
                }
            }
            rowChunks[row] = rowBuf;
            unchecked {
                ++row;
            }
        }

        bytes memory glyphs = _concatBytesArray(rowChunks);

        return string(
            abi.encodePacked(
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">',
                '<rect width="1000" height="1000" fill="#FFFFFF"/>',
                '<g stroke="#CCCCCC" stroke-width="1.5" shape-rendering="crispEdges">',
                gridLines,
                '</g>',
                '<rect x="1" y="1" width="998" height="998" fill="none" stroke="#000000" stroke-width="2"/>',
                '<g font-family="ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace" font-size="26" font-weight="700" fill="#000000" text-anchor="middle">',
                glyphs,
                '</g></svg>'
            )
        );
    }

    /// @notice Renders a self-contained, responsive 1:1 monochrome HTML typewriter replay.
    function renderAnimationHTML(
        uint256 dayId,
        bytes memory /* grid */,
        uint256 glyphCount,
        StampEntry[] memory stamps
    ) public pure override returns (string memory) {
        uint256 n = stamps.length;

        // Deduplicate typist addresses in chronological order of first appearance.
        address[] memory uniqueAuthors = new address[](n);
        uint16[] memory stampAuthorIdx = new uint16[](n);
        uint256 authorCount = 0;

        for (uint256 i = 0; i < n; ) {
            address a = stamps[i].typist;
            uint256 found = authorCount;
            for (uint256 j = 0; j < authorCount; ) {
                if (uniqueAuthors[j] == a) {
                    found = j;
                    break;
                }
                unchecked {
                    ++j;
                }
            }
            if (found == authorCount) {
                uniqueAuthors[authorCount] = a;
                unchecked {
                    ++authorCount;
                }
            }
            stampAuthorIdx[i] = uint16(found);
            unchecked {
                ++i;
            }
        }

        // Encode authors as comma-separated 12-char shortened hex tags: 0x1234..abcd
        bytes memory authorsCsv = _encodeAuthorsCsv(uniqueAuthors, authorCount);
        // Encode stamps as flat comma-separated triples: cellIndex,charCode,authorIdx
        bytes memory stampsCsv = _encodeStampsCsv(stamps, stampAuthorIdx, n);

        string memory dayStr = dayId.toString();
        string memory glyphStr = glyphCount.toString();
        string memory authorCountStr = authorCount.toString();

        return string(
            abi.encodePacked(
                _htmlHead(dayStr),
                _htmlBodyTop(dayStr),
                _htmlBodyBottom(glyphStr, authorCountStr),
                '<script>const A="',
                authorsCsv,
                '".split(",").filter(Boolean),S=[',
                stampsCsv,
                '];',
                _htmlScript(),
                '</script></body></html>'
            )
        );
    }

    /// @notice Returns base64-encoded ERC-1155 JSON metadata with SVG cover and animated HTML animation_url.
    function tokenURI(
        uint256 dayId,
        bytes memory grid,
        uint256 glyphCount,
        uint256 mintCount,
        StampEntry[] memory stamps
    ) external pure override returns (string memory) {
        string memory svg = renderSVG(dayId, grid);
        string memory html = renderAnimationHTML(dayId, grid, glyphCount, stamps);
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
            '","animation_url":"data:text/html;base64,',
            Base64.encode(bytes(html)),
            '"}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    function _buildGridLines() internal pure returns (bytes memory) {
        bytes[] memory lines = new bytes[](GRID_DIM - 1);
        for (uint256 i = 1; i < GRID_DIM; ) {
            string memory pos = (i * CELL_PX).toString();
            lines[i - 1] = abi.encodePacked(
                '<line x1="', pos, '" y1="0" x2="', pos, '" y2="1000"/>',
                '<line x1="0" y1="', pos, '" x2="1000" y2="', pos, '"/>'
            );
            unchecked {
                ++i;
            }
        }
        return _concatBytesArray(lines);
    }

    function _encodeAuthorsCsv(address[] memory authors, uint256 count) internal pure returns (bytes memory) {
        if (count == 0) return "";
        // Each tag is 12 bytes ("0x1234..abcd"), plus 1 byte comma separator between tags.
        bytes memory buf = new bytes(count * 13 - 1);
        uint256 p = 0;
        for (uint256 i = 0; i < count; ) {
            if (i > 0) {
                buf[p] = ",";
                unchecked { ++p; }
            }
            uint160 v = uint160(authors[i]);
            buf[p] = "0";
            buf[p + 1] = "x";
            // Top 2 bytes (4 hex nibbles)
            buf[p + 2] = HEX[(v >> 156) & 0xF];
            buf[p + 3] = HEX[(v >> 152) & 0xF];
            buf[p + 4] = HEX[(v >> 148) & 0xF];
            buf[p + 5] = HEX[(v >> 144) & 0xF];
            buf[p + 6] = ".";
            buf[p + 7] = ".";
            // Bottom 2 bytes (4 hex nibbles)
            buf[p + 8] = HEX[(v >> 12) & 0xF];
            buf[p + 9] = HEX[(v >> 8) & 0xF];
            buf[p + 10] = HEX[(v >> 4) & 0xF];
            buf[p + 11] = HEX[v & 0xF];
            unchecked {
                p += 12;
                ++i;
            }
        }
        return buf;
    }

    function _encodeStampsCsv(
        StampEntry[] memory stamps,
        uint16[] memory authorIdx,
        uint256 n
    ) internal pure returns (bytes memory) {
        if (n == 0) return "";
        // Chunk in groups of 25 to avoid quadratic memory expansion.
        uint256 numChunks = (n + 24) / 25;
        bytes[] memory chunks = new bytes[](numChunks);
        for (uint256 c = 0; c < numChunks; ) {
            uint256 start = c * 25;
            uint256 end = start + 25;
            if (end > n) end = n;
            bytes memory chunk;
            for (uint256 i = start; i < end; ) {
                bytes memory sep = (i == 0) ? bytes("") : bytes(",");
                chunk = abi.encodePacked(
                    chunk,
                    sep,
                    uint256(stamps[i].cellIndex).toString(),
                    ",",
                    uint256(stamps[i].charCode).toString(),
                    ",",
                    uint256(authorIdx[i]).toString()
                );
                unchecked {
                    ++i;
                }
            }
            chunks[c] = chunk;
            unchecked {
                ++c;
            }
        }
        return _concatBytesArray(chunks);
    }

    function _concatBytesArray(bytes[] memory arr) internal pure returns (bytes memory) {
        uint256 totalLen = 0;
        uint256 len = arr.length;
        for (uint256 i = 0; i < len; ) {
            totalLen += arr[i].length;
            unchecked {
                ++i;
            }
        }
        bytes memory out = new bytes(totalLen);
        uint256 offset = 0;
        for (uint256 i = 0; i < len; ) {
            bytes memory part = arr[i];
            uint256 partLen = part.length;
            if (partLen > 0) {
                assembly {
                    let dst := add(add(out, 32), offset)
                    let src := add(part, 32)
                    // Copy 32-byte words
                    for { let j := 0 } lt(j, partLen) { j := add(j, 32) } {
                        mstore(add(dst, j), mload(add(src, j)))
                    }
                }
                offset += partLen;
            }
            unchecked {
                ++i;
            }
        }
        return out;
    }

    function _htmlHead(string memory dayStr) internal pure returns (bytes memory) {
        return abi.encodePacked(
            '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Typto Issue #',
            dayStr,
            '</title><style>',
            '*{box-sizing:border-box;margin:0;padding:0}',
            'html,body{width:100%;height:100%;background:#0A0A0A;color:#FAFAFA;display:flex;align-items:center;justify-content:center;overflow:hidden;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}',
            '.f{width:min(100vw,100vh);height:min(100vw,100vh);padding:5.5% 13% 5.5%;display:flex;flex-direction:column;justify-content:space-between;align-items:center;background:#0A0A0A;user-select:none}',
            '.hd{width:100%;display:flex;align-items:center;justify-content:space-between;height:6.5%}',
            '.br{display:flex;align-items:center;gap:10px;font-weight:700;font-size:clamp(12px,3.2vmin,28px);letter-spacing:-.02em}',
            '.lg{width:clamp(18px,4.2vmin,36px);height:clamp(18px,4.2vmin,36px);display:block}',
            '.bd{border:1px solid #3A3A3A;padding:3px 10px;font-size:clamp(9px,1.8vmin,15px);letter-spacing:.08em;color:#FAFAFA}',
            '.sw{position:relative;width:100%;aspect-ratio:1/1;flex-shrink:0;background:#FFF;border:2px solid #000;overflow:hidden}',
            '.sw svg.g{width:100%;height:100%;display:block}',
            '.cur{position:absolute;left:0;top:0;pointer-events:none;opacity:0;transition:left 95ms cubic-bezier(.22,1,.36,1),top 95ms cubic-bezier(.22,1,.36,1),opacity 140ms ease;z-index:5;will-change:left,top}',
            '.cur.on{opacity:1}',
            '.ca{width:clamp(10px,2.1vmin,18px);height:clamp(10px,2.1vmin,18px);display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))}',
            '.tg{position:absolute;left:clamp(8px,1.6vmin,14px);top:clamp(9px,1.7vmin,15px);padding:2px 6px;font-size:clamp(8px,1.45vmin,13px);font-weight:700;letter-spacing:.02em;white-space:nowrap;border:1.5px solid #0A0A0A;line-height:1.25}',
            '.tg.d{background:#0A0A0A;color:#FAFAFA}',
            '.tg.l{background:#FAFAFA;color:#0A0A0A}',
            '.tg.fl{left:auto;right:clamp(8px,1.6vmin,14px)}',
            '.tg.fu{top:auto;bottom:clamp(10px,1.9vmin,16px)}',
            '.pb{width:100%;height:2px;background:#262626;margin-top:1.4%;overflow:hidden}',
            '.pf{height:100%;width:0%;background:#FAFAFA;transition:width 80ms linear}',
            '.ft{width:100%;display:flex;align-items:center;justify-content:space-between;height:7%;padding-top:.5%}',
            '.st{font-size:clamp(9px,1.9vmin,16px);color:#A3A3A3;letter-spacing:.01em}',
            '.ur{background:#FAFAFA;color:#0A0A0A;padding:4px 12px;font-size:clamp(9px,1.8vmin,15px);font-weight:700;letter-spacing:.02em}',
            '@keyframes bk{0%,49%{opacity:1}50%,100%{opacity:0}}',
            '.ct{animation:bk 1s steps(1) infinite}',
            '</style></head><body>'
        );
    }

    function _htmlBodyTop(string memory dayStr) internal pure returns (bytes memory) {
        return abi.encodePacked(
            '<div class="f"><div class="hd"><div class="br">',
            '<svg class="lg" viewBox="0 0 1000 1000" xmlns="http://www.w3.org/2000/svg">',
            '<path fill="#FAFAFA" fill-rule="evenodd" d="M60 60H940V940H60Z M145 145V855H855V145Z"/>',
            '<rect x="462" y="310" width="76" height="380" fill="#FAFAFA"/>',
            '<rect x="348" y="310" width="76" height="76" fill="#FAFAFA"/>',
            '<rect x="576" y="310" width="76" height="76" fill="#FAFAFA"/>',
            '</svg><span>typto</span></div>',
            '<div class="bd">ISSUE #', dayStr, '</div></div>',
            '<div class="sw"><svg class="g" id="g" viewBox="0 0 1000 1000" xmlns="http://www.w3.org/2000/svg">',
            '<rect width="1000" height="1000" fill="#FFFFFF"/><g id="gl" stroke="#CCCCCC" stroke-width="1.5" shape-rendering="crispEdges"></g>',
            '<g id="hl"></g>',
            '<g id="tx" font-family="ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace" font-size="26" font-weight="700" fill="#0A0A0A" text-anchor="middle"></g>',
            '</svg><div class="cur" id="c">',
            '<svg class="ca" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">',
            '<path d="M3 2L20 11L12.5 13.2L9.5 21L3 2Z" fill="#0A0A0A" stroke="#FAFAFA" stroke-width="2" stroke-linejoin="round"/></svg>',
            '<div class="tg d" id="t"></div></div></div>'
        );
    }

    function _htmlBodyBottom(string memory glyphStr, string memory authorCountStr) internal pure returns (bytes memory) {
        return abi.encodePacked(
            '<div class="pb"><div class="pf" id="p"></div></div>',
            '<div class="ft"><div class="st">',
            glyphStr,
            ' letters / ',
            authorCountStr,
            ' typists</div><div class="ur">typto.fun</div></div></div>'
        );
    }

    function _htmlScript() internal pure returns (bytes memory) {
        return abi.encodePacked(
            'const NS="http://www.w3.org/2000/svg",gl=document.getElementById("gl"),hl=document.getElementById("hl"),tx=document.getElementById("tx"),cur=document.getElementById("c"),tg=document.getElementById("t"),pf=document.getElementById("p");',
            'const E=(k,a)=>{const e=document.createElementNS(NS,k);for(const x in a)e.setAttribute(x,a[x]);return e};',
            'for(let i=1;i<25;i++){const v=i*40;gl.appendChild(E("line",{x1:v,y1:0,x2:v,y2:1000}));gl.appendChild(E("line",{x1:0,y1:v,x2:1000,y2:v}))}',
            'const N=S.length/3;',
            'if(N===0){hl.appendChild(E("rect",{x:496,y:488,width:8,height:24,fill:"#0A0A0A",class:"ct"}));pf.style.width="100%"}',
            'else{',
            'const step=Math.max(28,Math.min(170,Math.floor(9000/N)));',
            'let idx=0,lastA=-1,tm=0;',
            'function reset(){tx.textContent="";hl.textContent="";pf.style.width="0%";idx=0;lastA=-1;cur.classList.remove("on");tm=setTimeout(tick,350)}',
            'function tick(){',
            'if(idx>=N){cur.classList.remove("on");hl.textContent="";pf.style.width="100%";tm=setTimeout(reset,3200);return}',
            'const ci=S[idx*3],ch=S[idx*3+1],ai=S[idx*3+2];',
            'const r=(ci/25)|0,co=ci%25,x=co*40,y=r*40;',
            'const px=((co+0.5)*4).toFixed(2),py=((r+0.5)*4).toFixed(2);',
            'cur.style.left=px+"%";cur.style.top=py+"%";',
            'tg.textContent=A[ai]||"";',
            'tg.className="tg "+(ai%2===0?"d":"l")+(co>16?" fl":"")+(r>21?" fu":"");',
            'cur.classList.add("on");',
            'const sw=lastA!==-1&&lastA!==ai;lastA=ai;',
            'hl.textContent="";',
            'hl.appendChild(E("rect",{x:x+1,y:y+1,width:38,height:38,fill:"#0A0A0A"}));',
            'const t=E("text",{x:x+20,y:y+28,fill:"#FAFAFA"});t.textContent=String.fromCharCode(ch);tx.appendChild(t);',
            'setTimeout(()=>{t.setAttribute("fill","#0A0A0A")},Math.min(160,step*1.1));',
            'idx++;pf.style.width=((idx/N)*100).toFixed(2)+"%";',
            'tm=setTimeout(tick,step+(sw?180:0));',
            '}',
            'tm=setTimeout(tick,300);',
            '}'
        );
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

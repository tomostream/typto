import { BUILDER_CODE } from "../config";

const ERC_8021_MARKER = "80218021802180218021802180218021";

function asciiToHex(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    out += value.charCodeAt(i).toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Builds an ERC-8021 Schema 0 calldata suffix for Base transaction attribution.
 * Layout: <codes_ascii_bytes><codes_length_1byte><schema_id_0x00><16byte_8021_marker>
 */
export function toErc8021DataSuffix(codes: string[]): `0x${string}` {
  const joined = codes.join(",");
  const codesHex = asciiToHex(joined);
  const byteLen = joined.length.toString(16).padStart(2, "0");
  const schemaId = "00";
  return `0x${codesHex}${byteLen}${schemaId}${ERC_8021_MARKER}`;
}

export const BUILDER_DATA_SUFFIX: `0x${string}` = toErc8021DataSuffix([BUILDER_CODE]);

export const BUILDER_CAPABILITIES = {
  dataSuffix: {
    value: BUILDER_DATA_SUFFIX,
    optional: true,
  },
} as const;

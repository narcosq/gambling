/* ============================================================
   AURUM — vendored jetton-transfer body builder (op 0x0f8a7ea5).

   Builds the message body for a TEP-74 jetton "transfer" so a connected
   wallet can move USDT to AURUM's hot wallet with the per-user memo
   carried as a forward text comment. The serialised body is a base64
   BoC handed to tonConnectUI.sendTransaction.

   IMPORTANT — why the address+memo+QR path stays canonical
   --------------------------------------------------------
   A jetton transfer must be sent to the *sender's own jetton wallet*
   contract (not the jetton master, not AURUM's address). Resolving that
   wallet client-side requires a `get_wallet_address(owner)` get-method
   call against the jetton master, which means a TON RPC endpoint
   (toncenter/HTTP-API) and extra runtime config we deliberately do NOT
   add here (offline-first, no network deps).

   Therefore the one-tap on-chain transfer is only attempted when the
   caller can supply the sender's jetton wallet address (e.g. from a
   future indexer/RPC field). When it cannot, the Wallet screen falls
   back to the documented canonical flow: copy address + memo + scan the
   real QR. No balance is ever credited client-side.

   transfer#0f8a7ea5
     query_id:uint64
     amount:(VarUInteger 16)
     destination:MsgAddress           ; AURUM hot wallet (jetton owner)
     response_destination:MsgAddress  ; excess TON return address
     custom_payload:(Maybe ^Cell)     ; none
     forward_ton_amount:(VarUInteger 16)
     forward_payload:(Either Cell ^Cell)  ; text comment (op 0) = memo
   ============================================================ */

import { Cell, CellBuilder, cellToBocBase64, type TonAddress } from './cell';

export const JETTON_TRANSFER_OP = 0x0f8a7ea5;

export interface JettonTransferParams {
  /** Jetton amount in the token's smallest units (USDT has 6 decimals). */
  amount: bigint;
  /** AURUM hot-wallet address that owns the destination jetton wallet. */
  destination: TonAddress;
  /** Where leftover TON is returned (usually the sender's own wallet). */
  responseDestination: TonAddress;
  /** Per-user deposit memo, carried as a forward text comment. */
  comment: string;
  /** TON attached for the forward notification (nanotons). Default tiny. */
  forwardTonAmount?: bigint;
  /** Optional explicit query id; defaults to a time-derived value. */
  queryId?: bigint;
}

/** Build a text-comment cell (op = 0x00000000 prefix + UTF-8 bytes). */
function buildCommentCell(comment: string): Cell {
  return new CellBuilder().storeUint(0, 32).storeStringTail(comment).endCell();
}

/** Build the jetton-transfer body cell. */
export function buildJettonTransferBody(p: JettonTransferParams): Cell {
  const queryId = p.queryId ?? BigInt(Date.now());
  const forwardTon = p.forwardTonAmount ?? 1n; // 1 nanoton: enough to attach the comment
  const forwardPayload = buildCommentCell(p.comment);

  return new CellBuilder()
    .storeUint(JETTON_TRANSFER_OP, 32)
    .storeUint(queryId, 64)
    .storeCoins(p.amount)
    .storeAddress(p.destination)
    .storeAddress(p.responseDestination)
    .storeBit(0) // custom_payload: none
    .storeCoins(forwardTon)
    .storeBit(1) // forward_payload stored as a ref (Either right)
    .storeRef(forwardPayload)
    .endCell();
}

/** Convenience: body serialised to a base64 BoC for TON Connect. */
export function jettonTransferPayloadBase64(p: JettonTransferParams): string {
  return cellToBocBase64(buildJettonTransferBody(p));
}

/* ---- TON address parsing (user-friendly + raw) --------------------------- */

/**
 * Parse a TON address in either raw `wc:hex` form or the user-friendly
 * base64url form (EQ.../UQ...). Returns the workchain + 32-byte hash.
 * Pure: no checksum verification beyond length (the wallet/back-end is
 * authoritative for validity); used only to compose an outgoing message.
 */
export function parseTonAddress(address: string): TonAddress {
  if (address.includes(':')) {
    const [wcStr, hexStr] = address.split(':');
    const workchain = parseInt(wcStr, 10);
    const hash = hexToBytes(hexStr);
    if (hash.length !== 32) throw new Error('parseTonAddress: raw hash must be 32 bytes');
    return { workchain, hash };
  }
  // User-friendly base64url: 1 tag + 1 workchain + 32 hash + 2 crc = 36 bytes.
  const bytes = base64UrlToBytes(address);
  if (bytes.length !== 36) throw new Error('parseTonAddress: bad user-friendly length');
  const workchain = bytes[1] === 0xff ? -1 : bytes[1];
  return { workchain, hash: bytes.slice(2, 34) };
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0) throw new Error('hexToBytes: odd length');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64UrlToBytes(input: string): Uint8Array {
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const padded = b64 + pad;
  if (typeof atob !== 'undefined') {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }
  // Pure-TS fallback (no Node Buffer dependency).
  const clean = padded.replace(/=+$/, '');
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const idx = B64_ALPHABET.indexOf(ch);
    if (idx < 0) continue;
    buffer = (buffer << 6) | idx;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}

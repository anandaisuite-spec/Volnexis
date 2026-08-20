'use strict';

/**
 * upstoxProto.js
 * ─────────────────────────────────────────────────────────────────
 * Loads the Upstox V3 protobuf schema synchronously at startup and
 * exports a ready-to-use FeedResponse decoder.
 *
 * Used exclusively by upstoxFeed._decodeProto() to decode binary
 * frames from the V3 WSS market-data feed.
 *
 * Requires: protobufjs (already in package.json dependencies)
 * Schema:   ../proto/MarketDataFeed.proto
 * ─────────────────────────────────────────────────────────────────
 */

const path       = require('path');
const protobufjs = require('protobufjs');

const PROTO_PATH = path.join(__dirname, '..', 'proto', 'MarketDataFeed.proto');
const TYPE_NAME  = 'com.upstox.marketdatafeederv3udapi.rpc.proto.FeedResponse';

let _FeedResponse = null;
let _loadError    = null;

// Load synchronously so the first decode call isn't delayed.
try {
  const root = protobufjs.loadSync(PROTO_PATH);
  _FeedResponse = root.lookupType(TYPE_NAME);
  console.log('[UpstoxProto] Schema loaded — FeedResponse ready');
} catch (err) {
  _loadError = err;
  console.error('[UpstoxProto] Failed to load proto schema:', err.message);
}

/**
 * Decodes a raw binary Buffer from the Upstox V3 WebSocket.
 * Returns a plain JS object matching the FeedResponse schema,
 * or null if the schema failed to load or decoding fails.
 *
 * @param {Buffer} buf  Raw binary frame from ws.on('message')
 * @returns {object|null}
 */
function decode(buf) {
  if (!_FeedResponse) return null;
  try {
    const msg = _FeedResponse.decode(buf);
    return _FeedResponse.toObject(msg, {
      longs:   Number,   // convert Long instances to JS numbers
      enums:   String,
      bytes:   String,
      defaults: false,
      arrays:  true,
      objects: true,
      oneofs:  true,     // populate the oneof field name (marketFF / indexFF)
    });
  } catch {
    return null;
  }
}

module.exports = {
  FeedResponse: _FeedResponse,
  decode,
  loadError:    _loadError,
};

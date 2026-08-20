'use strict';

/**
 * r2Storage.js
 * ─────────────────────────────────────────────────────────────────
 * Cloudflare R2 (S3-compatible) media storage — avatars, covers,
 * gallery uploads. Configured from Server/.env:
 *   R2_ACCOUNT_ID, R2_ACCESS_KEY, R2_SECRET_ACCESS_KEY,
 *   R2_BUCKET_NAME, R2_ENDPOINT
 *
 * Contract: when the env vars aren't set, isConfigured() is false and
 * upload endpoints return 503 — a missing bucket never crashes a request.
 * ─────────────────────────────────────────────────────────────────
 */

const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const crypto = require('crypto');

let _client = null;

function _env(name) {
  return (process.env[name] ?? '').trim() || null;   // trim guards stray spaces in .env
}

function isConfigured() {
  return !!(
    _env('R2_ACCOUNT_ID') &&
    _env('R2_ACCESS_KEY') &&
    _env('R2_SECRET_ACCESS_KEY') &&
    _env('R2_BUCKET_NAME') &&
    _env('R2_ENDPOINT')
  );
}

function _getClient() {
  if (!_client) {
    _client = new S3Client({
      region:   'auto',                    // R2 requires "auto"
      endpoint: _env('R2_ENDPOINT'),
      credentials: {
        accessKeyId:     _env('R2_ACCESS_KEY'),
        secretAccessKey: _env('R2_SECRET_ACCESS_KEY'),
      },
    });
  }
  return _client;
}

/**
 * Uploads a buffer to R2 under a folder prefix with a random-suffixed name.
 * @returns {Promise<{ key: string, bucket: string }>}
 */
async function uploadBuffer({ folder = 'uploads', originalName = 'file', buffer, contentType }) {
  if (!isConfigured()) {
    const err = new Error('R2 storage is not configured');
    err.statusCode = 503;
    throw err;
  }

  const ext  = (originalName.match(/\.[a-z0-9]+$/i)?.[0] ?? '').toLowerCase();
  const key  = `${folder}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;

  await _getClient().send(new PutObjectCommand({
    Bucket:      _env('R2_BUCKET_NAME'),
    Key:         key,
    Body:        buffer,
    ContentType: contentType,
  }));

  return { key, bucket: _env('R2_BUCKET_NAME') };
}

/** Deletes an object by key (used by cleanup / replace flows). */
async function deleteObject(key) {
  if (!isConfigured()) return;
  await _getClient().send(new DeleteObjectCommand({
    Bucket: _env('R2_BUCKET_NAME'),
    Key:    key,
  }));
}

module.exports = { isConfigured, uploadBuffer, deleteObject };

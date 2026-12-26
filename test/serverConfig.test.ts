import assert from 'node:assert/strict';
import test from 'node:test';
import { resolvePublicSiteUrl } from '../serverConfig';

test('uses the configured public site URL when provided', () => {
  assert.equal(
    resolvePublicSiteUrl('https://www.example.com/', 'https://service.onrender.com', true),
    'https://www.example.com',
  );
});

test('uses Render public URL when no explicit site URL is configured', () => {
  assert.equal(
    resolvePublicSiteUrl(undefined, 'https://facheebook.onrender.com', true),
    'https://facheebook.onrender.com',
  );
});

test('returns no site URL when no public origin is configured', () => {
  assert.equal(resolvePublicSiteUrl(undefined, undefined, false), null);
});

test('rejects non-HTTPS public origins in production', () => {
  assert.throws(
    () => resolvePublicSiteUrl('http://example.com', undefined, true),
    /PUBLIC_SITE_URL must be a public HTTPS origin/,
  );
});

/* Node unit checks for public impact record eligibility, generalized coordinates, same-origin feeds and safe image metadata. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { configuredImpactFeedUrl, normalizePublicImpactItems, sameOriginFeedPath } from '../src/impact-map-data.js';

const publicItem = {
  id: 'public-project-1',
  type: 'project',
  title: 'Community water project',
  summary: 'Approved public summary.',
  visibility: 'public',
  approved: true,
  location: { label: 'Approved island', latitude: -9.5, longitude: 160.2 },
};

test('keeps explicitly approved public projects and businesses', () => {
  const items = normalizePublicImpactItems({
    items: [
      publicItem,
      { ...publicItem, id: 'public-business-1', type: 'business' },
    ],
  });

  assert.deepEqual(items.map(({ type }) => type), ['project', 'business']);
});

test('rejects unapproved records, unknown types, and duplicate IDs', () => {
  const items = normalizePublicImpactItems({
    items: [
      publicItem,
      { ...publicItem, id: 'private', visibility: 'private' },
      { ...publicItem, id: 'pending', approved: false },
      { ...publicItem, id: 'prototype-key', type: 'constructor' },
      { ...publicItem },
    ],
  });

  assert.deepEqual(items.map(({ id }) => id), ['public-project-1']);
});

test('requires generalized coordinates within the map bounds', () => {
  const items = normalizePublicImpactItems({
    items: [
      publicItem,
      { ...publicItem, id: 'outside', location: { label: 'Outside', latitude: -5, longitude: 170 } },
      { ...publicItem, id: 'missing', location: { label: 'Missing longitude', latitude: -9 } },
    ],
  });

  assert.deepEqual(items.map(({ id }) => id), ['public-project-1']);
});

test('defaults the public impact feed and preserves an explicit path', () => {
  for (const value of [undefined, '', '   ']) {
    assert.equal(configuredImpactFeedUrl(value), '/api/public/impact');
  }
  assert.equal(configuredImpactFeedUrl(' /custom/impact '), '/custom/impact');
});

test('only permits same-origin root-relative feed paths', () => {
  const origin = 'https://srnc.example';

  assert.equal(sameOriginFeedPath('/api/public/impact?locale=en', origin), '/api/public/impact?locale=en');
  assert.equal(sameOriginFeedPath('https://data.example/impact', origin), '');
  assert.equal(sameOriginFeedPath('//data.example/impact', origin), '');
  assert.equal(sameOriginFeedPath('/api/impact#private', origin), '');
});

test('exposes images only when the approved image has alt text', () => {
  const items = normalizePublicImpactItems({
    items: [
      { ...publicItem, imageUrl: 'https://cdn.example/public.jpg' },
      { ...publicItem, id: 'public-with-alt', imageUrl: 'https://cdn.example/public.jpg', imageAlt: 'Community wash station' },
      { ...publicItem, id: 'insecure-image', imageUrl: 'http://cdn.example/private.jpg', imageAlt: 'Not secure' },
    ],
  });

  assert.equal(items[0].imageUrl, '');
  assert.equal(items[1].imageUrl, 'https://cdn.example/public.jpg');
  assert.equal(items[2].imageUrl, '');
});

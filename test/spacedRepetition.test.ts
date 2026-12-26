import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateNextReview, daysUntilDue, isCardDue } from '../src/utils/spacedRepetition';

const now = '2026-06-08T12:00:00.000Z';

test('a new good card is scheduled for the next day', () => {
  const review = calculateNextReview(null, 'good', now);

  assert.equal(review.interval, 1);
  assert.equal(review.repetitions, 1);
  assert.equal(review.totalReviews, 1);
  assert.equal(daysUntilDue(review, now), 1);
  assert.equal(isCardDue(review, now), false);
});

test('a successful repeat advances to the second interval', () => {
  const firstReview = calculateNextReview(null, 'good', now);
  const nextReview = calculateNextReview(firstReview, 'good', '2026-06-09T12:00:00.000Z');

  assert.equal(nextReview.interval, 6);
  assert.equal(nextReview.repetitions, 2);
  assert.equal(nextReview.totalReviews, 2);
});

test('rating a card again resets its streak and records a lapse', () => {
  const firstReview = calculateNextReview(null, 'good', now);
  const retry = calculateNextReview(firstReview, 'again', '2026-06-09T12:00:00.000Z');

  assert.equal(retry.interval, 1);
  assert.equal(retry.repetitions, 0);
  assert.equal(retry.lapses, 1);
  assert.equal(retry.totalReviews, 2);
  assert.equal(retry.easeFactor, 2.3);
});

test('a card becomes due on its scheduled day and new cards are due immediately', () => {
  const review = calculateNextReview(null, 'good', now);

  assert.equal(isCardDue(null, now), true);
  assert.equal(isCardDue(review, '2026-06-09T12:00:00.000Z'), true);
  assert.equal(daysUntilDue(null, now), 0);
});

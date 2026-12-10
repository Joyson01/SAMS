import { describe, expect, it } from 'vitest';
import type { DetectedMatch, MatchResult } from './faceMatchShared';
import { sampleTimes, summarizeVideoMatches } from './videoFaceSummary';

const box: [number, number, number, number] = [0, 0, 10, 10];
const frame = (faces: DetectedMatch[]): MatchResult => ({
  width: 100, height: 100, faces, gallery_size: 5, latency_ms: 10, verified_threshold: 0.5,
});

describe('summarizeVideoMatches', () => {
  it('counts each person once per frame and picks the clearest frame', () => {
    const summary = summarizeVideoMatches([
      { time: 0, result: frame([]) },
      { time: 1, result: frame([
        { bbox: box, status: 'NEEDS_REVIEW', name: 'Asha', similarity: 0.45 },
        { bbox: box, status: 'VERIFIED', name: 'Asha', similarity: 0.7 },
        { bbox: box, status: 'UNKNOWN' },
      ]) },
      { time: 2, result: frame([
        { bbox: box, status: 'VERIFIED', name: 'Asha', similarity: 0.62 },
        { bbox: box, status: 'NEEDS_REVIEW', name: 'Ravi', similarity: 0.5 },
        { bbox: box, status: 'LOW_QUALITY' },
      ]) },
    ]);
    expect(summary.framesChecked).toBe(3);
    expect(summary.framesWithFaces).toBe(2);
    expect(summary.unknownDetections).toBe(1);
    expect(summary.lowQualityDetections).toBe(1);
    expect(summary.people).toEqual([
      { name: 'Asha', matchedFrames: 2, possibleFrames: 0, bestSimilarity: 0.7, firstSeen: 1, lastSeen: 2 },
      { name: 'Ravi', matchedFrames: 0, possibleFrames: 1, bestSimilarity: 0.5, firstSeen: 2, lastSeen: 2 },
    ]);
    expect(summary.bestFrame).toBe(1);
  });

  it('reports no best frame when no faces were found', () => {
    expect(summarizeVideoMatches([{ time: 0, result: frame([]) }]).bestFrame).toBeNull();
  });
});

describe('sampleTimes', () => {
  it('spreads at most the requested number of frames across the clip', () => {
    const times = sampleTimes(60, 24);
    expect(times).toHaveLength(24);
    expect(times[0]).toBe(0);
    expect(times.at(-1)).toBeLessThan(60);
  });

  it('keeps short clips at least half a second apart', () => {
    expect(sampleTimes(1.2)).toEqual([0, 0.575, 1.15]);
  });

  it('falls back to the first frame when the duration is unknown', () => {
    expect(sampleTimes(Infinity)).toEqual([0]);
  });
});

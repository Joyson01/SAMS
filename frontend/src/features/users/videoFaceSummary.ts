import type { MatchResult } from './faceMatchShared';

export type CheckedFrame = { time: number; result: MatchResult };

export type PersonSummary = {
  name: string;
  /** Frames where this person was a confident match. */
  matchedFrames: number;
  /** Frames where this person was only a possible match. */
  possibleFrames: number;
  bestSimilarity: number;
  firstSeen: number;
  lastSeen: number;
};

export type VideoSummary = {
  framesChecked: number;
  framesWithFaces: number;
  unknownDetections: number;
  lowQualityDetections: number;
  people: PersonSummary[];
  /** Index of the frame to show: most confident matches, then most faces. */
  bestFrame: number | null;
};

/** Combine per-frame face-match results from a video into one summary. */
export function summarizeVideoMatches(frames: CheckedFrame[]): VideoSummary {
  const people = new Map<string, PersonSummary>();
  let framesWithFaces = 0;
  let unknownDetections = 0;
  let lowQualityDetections = 0;
  let bestFrame: number | null = null;
  let bestScore = [-1, -1, -1];

  frames.forEach(({ time, result }, index) => {
    if (result.faces.length) framesWithFaces += 1;
    let verified = 0;
    let topSimilarity = 0;
    const seenInFrame = new Set<string>();
    const ordered = [...result.faces].sort((a, b) => Number(b.status === 'VERIFIED') - Number(a.status === 'VERIFIED'));
    for (const face of ordered) {
      if (face.status === 'UNKNOWN') { unknownDetections += 1; continue; }
      if (face.status === 'LOW_QUALITY') { lowQualityDetections += 1; continue; }
      // VERIFIED or NEEDS_REVIEW from here on; a possible match may have no name.
      const { name, similarity: score } = face as { name?: string; similarity?: number };
      if (!name) { unknownDetections += 1; continue; }
      const similarity = score ?? 0;
      topSimilarity = Math.max(topSimilarity, similarity);
      const person = people.get(name) ?? {
        name: name, matchedFrames: 0, possibleFrames: 0, bestSimilarity: 0, firstSeen: time, lastSeen: time,
      };
      if (!seenInFrame.has(name)) {
        seenInFrame.add(name);
        if (face.status === 'VERIFIED') { person.matchedFrames += 1; verified += 1; } else person.possibleFrames += 1;
      }
      person.bestSimilarity = Math.max(person.bestSimilarity, similarity);
      person.firstSeen = Math.min(person.firstSeen, time);
      person.lastSeen = Math.max(person.lastSeen, time);
      people.set(name, person);
    }
    const score = [verified, topSimilarity, result.faces.length];
    const better = score[0] !== bestScore[0] ? score[0] > bestScore[0]
      : score[1] !== bestScore[1] ? score[1] > bestScore[1] : score[2] > bestScore[2];
    if (result.faces.length && better) { bestScore = score; bestFrame = index; }
  });

  return {
    framesChecked: frames.length,
    framesWithFaces,
    unknownDetections,
    lowQualityDetections,
    people: [...people.values()].sort((a, b) =>
      b.matchedFrames - a.matchedFrames || b.possibleFrames - a.possibleFrames || b.bestSimilarity - a.bestSimilarity),
    bestFrame,
  };
}

/** Evenly spaced sample times (seconds) across a clip, avoiding the very last instant. */
export function sampleTimes(duration: number, maxFrames = 24, minGap = 0.5): number[] {
  if (!Number.isFinite(duration) || duration <= 0) return [0];
  const end = Math.max(0, duration - 0.05);
  const count = Math.max(1, Math.min(maxFrames, Math.floor(end / minGap) + 1));
  if (count === 1) return [Math.min(end, duration / 2)];
  return Array.from({ length: count }, (_, i) => Math.round((end * i / (count - 1)) * 1000) / 1000);
}

export type DetectedMatch = {
  bbox: [number, number, number, number];
  quality_flags?: string[];
} & (
  { status: 'VERIFIED'; name: string; similarity: number }
  | { status: 'NEEDS_REVIEW'; name?: string; similarity?: number }
  | { status: 'UNKNOWN' | 'LOW_QUALITY' }
);

export type MatchResult = {
  width: number;
  height: number;
  faces: DetectedMatch[];
  gallery_size: number;
  latency_ms: number;
  verified_threshold: number;
};

export function matchStatusLabel(face: DetectedMatch) {
  switch (face.status) {
    case 'VERIFIED': return face.name + ' · Match';
    case 'NEEDS_REVIEW': return face.name ? `Possible match: ${face.name}` : 'Uncertain match';
    case 'LOW_QUALITY': return 'Could not check';
    default: return 'Unknown';
  }
}

/** An image with the server's face boxes drawn over it. */
export function CheckedImage({ url, match, caption, alt }: { url: string; match: MatchResult; caption: string; alt: string }) {
  return <figure className="w-full">
    <figcaption className="mb-2 text-sm font-medium">{caption}</figcaption>
    <div className="relative overflow-hidden rounded-xl">
      <img src={url} alt={alt} width={match.width} height={match.height} className="block h-auto w-full" />
      {match.faces.map((face, index) => {
        const [left, top, right, bottom] = face.bbox;
        const { width, height } = match;
        const status = face.status === 'VERIFIED' ? `${face.name} · ${face.similarity.toFixed(3)}` : matchStatusLabel(face);
        return <div key={index} className={`pointer-events-none absolute border-2 ${face.status === 'VERIFIED' ? 'border-success' : face.status === 'UNKNOWN' ? 'border-danger' : 'border-warning'}`}
          style={{ left: 100 * left / width + '%', top: 100 * top / height + '%',
            width: 100 * (right - left) / width + '%', height: 100 * (bottom - top) / height + '%' }}>
          <span aria-label={`Face ${index + 1}: ${status}`} className={`absolute w-max max-w-36 truncate rounded px-1 py-0.5 text-caption font-semibold leading-tight text-on-solid sm:max-w-48 sm:text-xs
              ${top / height >= 0.055 ? 'bottom-full' : 'top-0'}
              ${left / width > 0.55 ? 'right-0' : 'left-0'}
              ${face.status === 'VERIFIED' ? 'bg-success-fill' : face.status === 'UNKNOWN' ? 'bg-danger-fill' : 'bg-warning-fill'}`}>
            {status}
          </span>
        </div>;
      })}
    </div>
  </figure>;
}

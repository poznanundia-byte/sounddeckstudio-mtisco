const CLICKS_STORAGE_KEY = 'sounddeck_social_outbound_clicks';

type ClickCountMap = Record<string, number>;

const listeners = new Set<(counts: ClickCountMap) => void>();

export function loadSocialClickCounts(): ClickCountMap {
  try {
    const raw = localStorage.getItem(CLICKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as ClickCountMap) : {};
  } catch {
    return {};
  }
}

export function recordSocialPlatformClick(platform: string): void {
  const key = platform.trim().toLowerCase() || 'custom';
  const current = loadSocialClickCounts();
  const next: ClickCountMap = {
    ...current,
    [key]: (Number(current[key]) || 0) + 1,
  };
  try {
    localStorage.setItem(CLICKS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota
  }
  listeners.forEach((cb) => cb(next));
}

export function subscribeSocialClickCounts(
  cb: (counts: ClickCountMap) => void
): () => void {
  listeners.add(cb);
  cb(loadSocialClickCounts());
  return () => {
    listeners.delete(cb);
  };
}

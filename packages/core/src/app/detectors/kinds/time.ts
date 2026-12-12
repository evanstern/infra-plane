// Small time words shared by the detector kinds.
export const spanText = (sec: number): string => {
  const min = Math.max(0, Math.round(sec / 60));
  if (min < 120) return `${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;
};

export const isoText = (d: Date): string => d.toISOString();

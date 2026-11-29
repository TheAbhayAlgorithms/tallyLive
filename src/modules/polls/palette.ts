export const POLL_OPTION_PALETTE = [
  "#4338CA", // Indigo
  "#0F766E", // Teal
  "#B45309", // Amber
  "#BE185D", // Rose
  "#1D4ED8", // Blue
  "#6D28D9", // Violet
  "#047857", // Emerald
  "#C2410C", // Orange
  "#0369A1", // Sky
  "#475569", // Slate
] as const;

export function getOptionColor(index: number): string {
  return POLL_OPTION_PALETTE[index % POLL_OPTION_PALETTE.length] ?? "#4338CA";
}

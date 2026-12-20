export const DAILY_EBBINGHAUS_START = "2026-11-13";
export function usesDailyEbbinghaus(today: string) { return today >= DAILY_EBBINGHAUS_START; }

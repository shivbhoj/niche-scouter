export const DASHBOARD_PAGE_SIZE = 25;

// Keep skip = (page - 1) * DASHBOARD_PAGE_SIZE within signed 32-bit Int bounds
// so Prisma/Postgres OFFSET never overflows on crafted query strings.
const MAX_SAFE_PAGE = Math.floor(2_147_483_647 / DASHBOARD_PAGE_SIZE);

export function parsePageParam(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !/^\d+$/.test(raw)) return 1;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_SAFE_PAGE) {
    return 1;
  }
  return parsed;
}

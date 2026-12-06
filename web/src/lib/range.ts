/** Parses ?from=YYYY-MM-DD&to=YYYY-MM-DD with a default of the last `defaultDays` days and a max span. */
export function parseRange(sp: URLSearchParams, defaultDays = 30, maxDays = 366): { from: string; to: string } {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const today = new Date();
  const toDefault = today.toISOString().slice(0, 10);
  const fromDefault = new Date(today.getTime() - (defaultDays - 1) * 86_400_000).toISOString().slice(0, 10);

  let to = sp.get("to") ?? "";
  let from = sp.get("from") ?? "";
  if (!iso.test(to) || Number.isNaN(Date.parse(to))) to = toDefault;
  if (!iso.test(from) || Number.isNaN(Date.parse(from))) from = fromDefault;
  if (from > to) [from, to] = [to, from];

  const span = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (span > maxDays) from = new Date(Date.parse(to) - maxDays * 86_400_000).toISOString().slice(0, 10);
  return { from, to };
}

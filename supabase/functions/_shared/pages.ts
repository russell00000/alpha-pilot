// PostgREST limits each response to 1,000 rows even for larger Range requests.
export async function readShard<T>(offset: number, limit: number,
  read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 0)
    throw new Error("Invalid shard range");
  const rows: T[] = [];
  while (rows.length < limit) {
    const start = offset + rows.length;
    const size = Math.min(1000, limit - rows.length);
    const { data, error } = await read(start, start + size - 1);
    if (error || !data) throw new Error("Market data page unavailable");
    rows.push(...data);
    if (data.length < size) break;
  }
  return rows;
}

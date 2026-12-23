/** Asks GitHub for this run's ID, and tries again when GitHub is briefly down (Dec 23: one 503 stopped a paid run half-way). */
const WAITS = [2_000, 5_000, 15_000];

export async function githubId(url: string, token: string, audience: string, o: { fetch?: typeof fetch; wait?: (ms: number) => Promise<unknown> } = {}): Promise<string> {
  const f = o.fetch ?? fetch;
  const wait = o.wait ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  for (let tries = 0; ; tries++) {
    let why: string;
    try {
      const got = await f(`${url}${url.includes('?') ? '&' : '?'}audience=${encodeURIComponent(audience)}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      if (got.ok) {
        const id = ((await got.json().catch(() => ({}))) as { value?: string }).value;
        if (!id) throw new Error('GitHub’s answer had no ID in it.');
        return id;
      }
      why = String(got.status);
      // A refusal stays a refusal; only GitHub's own trouble is worth another try.
      if (got.status < 500 && got.status !== 429) tries = WAITS.length;
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('GitHub’s answer')) throw e;
      why = 'no connection';
    }
    const ms = WAITS[tries];
    if (ms === undefined) throw new Error(`GitHub didn’t give an ID (${why}).`);
    await wait(ms);
  }
}

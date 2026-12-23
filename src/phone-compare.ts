// Compares the phone setups we could use for Bella: how fast the reply starts, how many scripted calls go right,
// and what a call costs. The service runs one scripted call per request on Example businesses only, and keeps the
// words in its private storage. It never changes which setup real calls use, and it never fails a release.
//
// Same way in as the answer exam (src/exam-gate.ts): GitHub's short-lived signed ID, no password.
// Public logs: only setup names, call ids, times, counts and cents are printed, never a reply.
import { fileURLToPath } from 'node:url';
import { asker, SAFE } from './exam-gate.ts';

type Turn = { firstWordMs?: number; firstSentenceMs?: number; doneMs?: number };
type Out = { setups?: string[]; scenarios?: string[]; ok?: boolean; problems?: number; turns?: Turn[]; cents?: number; error?: string };
type Opts = NonNullable<Parameters<typeof asker>[2]>;

export const at = (xs: number[], share: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * share))]! : 0);

/** `set` = another list of calls the service knows (danger = someone in danger, reasons = the questions by reason).
 * `only` = just these call ids, to run again what failed; an id the service doesn't know stops the run. */
export async function runCompare(engine: string, audience: string, o: Opts = {}, set = '', only: string[] = []) {
  const log = o.log ?? console.log;
  const ask = asker(engine, audience, o);
  const which = set ? { set } : {};
  const list = await ask<Out>({ compare: { ...which } });
  if (list.status !== 200 || !Array.isArray(list.out.setups) || !Array.isArray(list.out.scenarios)) throw new Error(`The service answered ${list.status} to the list.`);
  const safe = (xs: string[]) => xs.filter((x) => typeof x === 'string' && SAFE.test(x));
  const setups = safe(list.out.setups);
  const all = safe(list.out.scenarios);
  const unknown = only.filter((id) => !all.includes(id));
  if (unknown.length) throw new Error(`${unknown.length} of the ${only.length} named calls are not in this list${unknown.every((id) => SAFE.test(id)) ? `: ${unknown.join(', ')}` : ''}.`);
  const calls = only.length ? all.filter((id) => only.includes(id)) : all;
  log(`${only.length ? `Only ${calls.length} of ${all.length}` : calls.length} scripted calls, ${setups.length} setups.`);
  const sum = new Map(setups.map((s) => [s, { ran: 0, ok: 0, failed: [] as string[], broken: [] as string[], good: new Set<string>(), first: [] as number[], done: [] as number[], cents: 0 }]));
  let stop = '';
  // Call by call, all setups in turn, so a slow minute at the provider hits every setup alike.
  for (const [i, scenario] of calls.entries()) {
    for (let k = 0; k < setups.length && !stop; k++) {
      const setup = setups[(i + k) % setups.length]!;
      const t = sum.get(setup)!;
      const r = await ask<Out>({ compare: { ...which, setup, scenario } });
      if (r.status !== 200) {
        const why = r.out.error && SAFE.test(r.out.error) ? r.out.error : String(r.status);
        t.broken.push(scenario);
        log(`${setup} ${scenario}: did not run (${why}).`);
        if (why === 'budget_spent' || why === 'not_ready') stop = why;
        continue;
      }
      t.ran++;
      if (r.out.ok === true) {
        t.ok++;
        t.good.add(scenario);
      } else t.failed.push(scenario);
      t.cents += Number(r.out.cents) || 0;
      for (const turn of r.out.turns ?? []) {
        if (Number.isFinite(turn.firstSentenceMs)) t.first.push(Number(turn.firstSentenceMs));
        if (Number.isFinite(turn.doneMs)) t.done.push(Number(turn.doneMs));
      }
    }
    if (stop) break;
  }
  for (const [setup, t] of sum) {
    log(`== ${setup}: ${t.ok} of ${t.ran} right; first sentence ${at(t.first, 0.5)} ms typical, ${at(t.first, 0.9)} ms slow, ${Math.max(0, ...t.first)} ms slowest; whole reply ${at(t.done, 0.5)} ms typical; ${t.ran ? (t.cents / t.ran).toFixed(3) : '0'} cents a call, ${t.cents.toFixed(2)} cents in all.`);
    if (t.failed.length) log(`   wrong: ${t.failed.join(', ')}`);
    if (t.broken.length) log(`   did not run: ${t.broken.join(', ')}`);
  }
  // Everything that still needs a good run, ready to paste into "only". Calls never reached after an early stop count too.
  const again = calls.filter((id) => [...sum.values()].some((t) => !t.good.has(id)));
  if (again.length) log(`Run only these again: ${again.join(',')}`);
  return { sum, stop, again };
}

async function main() {
  try {
    const r = await runCompare(process.env.EXAM_ENGINE || '', process.env.EXAM_AUDIENCE || '', {}, process.env.EXAM_SET || '', (process.env.EXAM_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean));
    if (r.stop) {
      console.log(`::error title=Phone comparison::Stopped early (${r.stop}).`);
      process.exit(1);
    }
  } catch (e) {
    console.log(`::error title=Phone comparison::${String((e as Error).message ?? e).replace(/[\r\n]+/g, ' ')}`);
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) void main();

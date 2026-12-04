// The design job's last stage: the new chat box design on the client's website, in real iPhone Safari (Apple's
// iOS Simulator). GitHub runs it on a Mac after the device stage (the box-checker repository's check-box.yml);
// a person can run it on any Mac with Xcode:
//   DESIGN_ENGINE=https://ENGINE DESIGN_JOB=<job id> DESIGN_JOB_KEY=<key> npx tsx iphone.ts
// It needs the device stage to have read the website first (the new design comes from there). Which iPhones:
// IPHONES="iPhone 16e,iPhone 17 Pro Max" (names as Xcode lists them); otherwise the smallest and the largest
// current iPhones this Mac has. A problem on one iPhone becomes a failed check on the review page, not a
// stopped job.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PUBLIC_LOG, fail, redact, summary } from './publiclog.ts';
import { reportStageProblem, runSafariStage } from './safari-stage.ts';
import { phoneFor, pickIphones } from './simulator.ts';

async function main() {
  const engine = process.env.DESIGN_ENGINE ?? '';
  const job = process.env.DESIGN_JOB ?? '';
  const key = process.env.DESIGN_JOB_KEY ?? '';
  if (!/^https?:\/\//.test(engine) || !job || !key) throw new Error('Set DESIGN_ENGINE (the engine’s address), DESIGN_JOB and DESIGN_JOB_KEY.');
  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null;
  const dir = mkdtempSync(join(tmpdir(), 'design-iphone-'));
  try {
    let out: Awaited<ReturnType<typeof runSafariStage>>;
    let ios = '';
    try {
      const picked = pickIphones();
      ios = picked.ios;
      out = await runSafariStage({ engine, job, key, runUrl, phones: picked.sims.map((s) => phoneFor(s, picked.ios, dir)) });
    } catch (e) {
      await reportStageProblem({ engine, job, key }, String((e as Error).message ?? e));
      throw e;
    }
    const problems = (r: (typeof out.results)[number]) => r.failed.map((x) => (PUBLIC_LOG ? x.name : `${x.name} (${x.detail})`)).join('; ').replace(/\|/g, '/');
    summary([`## Chat box check: real iPhone Safari (iOS ${ios})`, '', `Status: **${out.status}**. ${out.results.filter((r) => r.pass).length} of ${out.results.length} iPhones passed.${PUBLIC_LOG ? ' Details and pictures: on the private review page.' : ''}`, '',
      '| iPhone | Screen | Result | Problems |', '|---|---|---|---|',
      ...out.results.map((r) => `| ${r.device} | ${r.width}×${r.height} | ${r.pass ? 'passed' : 'FAILED'} | ${problems(r)} |`)]);
    for (const r of out.results) {
      const line = `::${r.pass ? 'notice' : 'warning'} title=Design job (${r.device})::${r.pass ? `${r.checks} checks passed` : problems(r).replace(/[\r\n]+/g, ' ')}`;
      console.log(PUBLIC_LOG ? redact(line) : line);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((e) => fail('Design job (iPhone)', e));

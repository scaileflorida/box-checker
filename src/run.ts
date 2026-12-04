// Runs one design job (the custom design add-on). GitHub runs it (the box-checker repository's check-box.yml)
// when a business buys the add-on; a person can run it by hand on any computer with Playwright's browsers:
//   DESIGN_ENGINE=https://ENGINE DESIGN_JOB=<job id> DESIGN_JOB_KEY=<key> npx tsx run.ts
// On GitHub the key comes from claim.ts (GitHub's signed ID for the run). By hand, it comes from the review page
// ("Get a key"). It works for this one job only, for 3 hours; it goes in an environment variable, not on the
// command line, so it stays out of logs.
// Optional: DESIGN_DONE=false (another stage, real iPhone Safari on a Mac, reports after this one),
// DESIGN_DEVICES="iPhone 17,Small laptop" (only these), DESIGN_SAVE=folder (keep the pictures there too: by
// hand only; on GitHub the pictures go to the engine and nowhere else).
// The Claude designer (claude.ts) runs when CLAUDE_CODE_OAUTH_TOKEN is set (the owners' plan token, a GitHub
// secret) or DESIGNER_COMMAND is (a stand-in, for tests). DESIGNER_MODEL and DESIGNER_EFFORT pick the model and
// effort (GitHub settings, never files); DESIGNER_TOOLS is "Read" unless the skill needs "Read,Skill".
// Without either, the rules make the design, as before. With it, Claude does and the rules don't. When Claude
// can't finish (or the job waits for the plan's usage limit), the job stops before the devices and the run tells
// its later stages to skip it (the step output "stopped" on GitHub).
import { appendFileSync } from 'node:fs';
import { claudeDesigner } from './claude.ts';
import { DEVICES } from './devices.ts';
import { PUBLIC_LOG, fail, summary } from './publiclog.ts';
import { findPlaywright, runDesignJob } from './runner.ts';

async function main() {
  const engine = process.env.DESIGN_ENGINE ?? '';
  const job = process.env.DESIGN_JOB ?? '';
  const key = process.env.DESIGN_JOB_KEY ?? '';
  if (!/^https?:\/\//.test(engine) || !job || !key) throw new Error('Set DESIGN_ENGINE (the engine’s address), DESIGN_JOB and DESIGN_JOB_KEY.');
  const pw = findPlaywright();
  if (!pw) throw new Error('Playwright is not installed here (npm install playwright, then npx playwright install chromium webkit firefox).');
  const only = (process.env.DESIGN_DEVICES ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const devices = only.length ? DEVICES.filter((d) => only.includes(d.name.toLowerCase())) : DEVICES;
  if (!devices.length) throw new Error(`No devices match DESIGN_DEVICES. The list: ${DEVICES.map((d) => d.name).join(', ')}`);
  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null;
  const saveDir = PUBLIC_LOG ? undefined : process.env.DESIGN_SAVE || undefined;
  const command = (process.env.DESIGNER_COMMAND ?? '').trim().split(/\s+/).filter(Boolean);
  const designer = process.env.CLAUDE_CODE_OAUTH_TOKEN || command.length
    ? (skill: Parameters<typeof claudeDesigner>[0]['skill']) => claudeDesigner({
        skill,
        command: command.length ? command : undefined,
        model: process.env.DESIGNER_MODEL || undefined,
        effort: process.env.DESIGNER_EFFORT || undefined,
        tools: process.env.DESIGNER_TOOLS || undefined,
      })
    : undefined;
  const out = await runDesignJob({ engine, job, key, pw, devices, runUrl, done: process.env.DESIGN_DONE !== 'false', saveDir, designer });
  if (out.stopped && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'stopped=true\n');
  if (out.stopped) {
    summary(['## Chat box check', '', out.stopped === 'wait'
      ? 'The Claude plan’s usage limit was reached. The job waits for it to reset; the engine starts it again then.'
      : 'Claude couldn’t finish the design, so the job stopped before the devices. Nothing changed on the website. The reason is on the private review page.']);
    return;
  }

  // The run's summary page on GitHub. Public: devices and results only; the website, the design and the
  // problems' details are on the private review page.
  const passed = out.results.filter((r) => r.pass).length;
  summary(PUBLIC_LOG
    ? ['## Chat box check', '', `Status: **${out.status}**. ${passed} of ${out.results.length} device checks passed. Details and pictures: on the private review page.`, '',
      '| Kind | Device | Browser | Screen | Result | Failed checks |', '|---|---|---|---|---|---|',
      ...out.results.map((r) => `| ${r.group} | ${r.device} | ${r.browser} | ${r.width}×${r.height} | ${r.pass ? 'passed' : 'FAILED'} | ${r.failed.map((x) => x.name).join('; ').replace(/\|/g, '/')} |`)]
    : [`## Chat box design job: ${out.website}`, '', `Status: **${out.status}**. ${passed} of ${out.results.length} device checks passed.`, '',
      '### What changes', ...out.why.map((w) => `- ${w}`), '', '| Kind | Device | Browser | Screen | Result | Problems |', '|---|---|---|---|---|---|',
      ...out.results.map((r) => `| ${r.group} | ${r.device} | ${r.browser} | ${r.width}×${r.height} | ${r.pass ? 'passed' : 'FAILED'} | ${r.failed.map((x) => `${x.name} (${x.detail})`).join('; ').replace(/\|/g, '/')} |`),
      '', ...out.notes.map((n) => `Note: ${n}`)]);
  // The job itself worked even when a device failed: the review page shows it and blocks approval.
}

main().catch((e) => fail('Design job', e));

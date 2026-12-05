// The Claude designer on the robot (December 4): one `claude -p` call of the chatbox-design skill, on the owners'
// Claude plan (GitHub secret CLAUDE_CODE_OAUTH_TOKEN, made by the owners). The skill's contract/README.md (private
// plugins repository) is the other half of this file; the engine's src/designer.ts checks every answer again.
//
// Each call runs in a folder of its own that holds only input.json and the pictures it lists. The skill's files
// come from the engine (GET /v1/design-jobs/:id/skill) and go in a folder outside it. Read is the only tool, and
// --restricted keeps it inside those two folders (so it can't read the plan token). Never --bare: it ignores the
// plan's token. Model and effort come from GitHub settings (DESIGNER_MODEL, DESIGNER_EFFORT), never from files.
// A call that takes more than 10 minutes is stopped and counts as failed. A call stopped by the plan's usage limit
// says so (`limit`): the robot doesn't ask again, the engine waits for the reset. Nothing here is printed: the
// input, the answer and Claude's notes go to the engine only (the robot's log on GitHub is public).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export interface SkillBundle { version: string; files: { path: string; content: string }[]; outputSchema: unknown }
/** One picture for the skill: written next to input.json, and listed in its `pictures`. */
export interface DesignerPicture {
  file: string;
  data: Uint8Array;
  kind: 'site' | 'closed' | 'open' | 'failed' | 'before';
  device: string;
  group?: string;
  browser?: string;
  width: number;
  height: number;
  note?: string;
}
export interface DesignerCall {
  answer?: unknown;
  failure?: string;
  /** The call failed on the owners' plan's usage limit; when it resets, if `claude` said. */
  limit?: { resetsAt?: string };
  seconds: number;
}
export interface Designer {
  /** One call: the engine's input (without pictures) and the pictures. Never throws: a problem comes back as `failure`. */
  call(input: Record<string, unknown>, pictures: DesignerPicture[]): Promise<DesignerCall>;
  /** Removes the skill's folder. */
  close(): void;
}
export interface DesignerOptions {
  skill: SkillBundle;
  /** The command and any words before the arguments (default ["claude"]; tests use a stand-in). */
  command?: string[];
  model?: string;
  effort?: string;
  /** "Read" (default), or "Read,Skill" if the skill doesn't load with Read alone (the contract's fallback). */
  tools?: string;
  timeoutMs?: number;
  /** Where the folders go (default: the system's temporary folder). */
  root?: string;
}

export const DESIGNER_TIMEOUT_MS = 10 * 60_000;
const SAFE_PATH = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
const PICTURE = /^[a-z0-9][a-z0-9._-]*\.png$/;
/**
 * The only settings the call gets (security item A, December 5): what the claude command needs to start, find its
 * files and folders, reach Anthropic through a proxy, and the owners' plan token. Everything else on the machine
 * stays out: the robot's own job key, GitHub's tokens and anything a step adds. An Anthropic API key stays out too:
 * the designer runs on the owners' plan only, never on a pay-per-use key. ANTHROPIC_BASE_URL stays in: a test on a
 * computer cuts the call off from the internet with it.
 */
const CALL_ENV = /^(PATH|HOME|USER|LOGNAME|SHELL|TMPDIR|TMP|TEMP|LANG|LANGUAGE|LC_[A-Z]+|TERM|TZ|XDG_(CONFIG|CACHE|DATA|STATE)_HOME|XDG_RUNTIME_DIR|CLAUDE_CODE_OAUTH_TOKEN|CLAUDE_CONFIG_DIR|ANTHROPIC_BASE_URL|DISABLE_AUTOUPDATER|DISABLE_TELEMETRY|DISABLE_ERROR_REPORTING|CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC|HTTPS?_PROXY|https?_proxy|NO_PROXY|no_proxy|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SYSTEMROOT|SystemRoot|WINDIR|APPDATA|LOCALAPPDATA|USERPROFILE|PATHEXT|COMSPEC)$/;
/** The call's settings: only the named ones, from the robot's own. */
export function callEnv(from: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(Object.entries(from).filter((e): e is [string, string] => CALL_ENV.test(e[0]) && typeof e[1] === 'string'));
}

/** The plugin's name and its skill's name, from the bundle: the call starts with "/<plugin>:<skill> input.json". */
export function skillCommand(skill: SkillBundle): string {
  const manifest = skill.files.find((f) => f.path === '.claude-plugin/plugin.json');
  const plugin = manifest ? String((JSON.parse(manifest.content) as { name?: unknown }).name ?? '') : '';
  const skills = skill.files.map((f) => /^skills\/([a-z0-9-]+)\/SKILL\.md$/.exec(f.path)?.[1]).filter((s): s is string => !!s);
  if (!/^[a-z0-9-]+$/.test(plugin) || skills.length !== 1) throw new Error('The skill bundle has no plugin name or not exactly one skill.');
  return `/${plugin}:${skills[0]} input.json`;
}

/**
 * The answer's format as `--json-schema` takes it. Claude Code's checker refuses a format that names its JSON Schema
 * version ("$schema": the 2020-12 one in the skill's output schema): "no schema with key or ref …" (first real job,
 * December 5). So that line goes; the rest ($id, $defs and $ref included) is accepted as it is. The engine checks
 * every answer again with its own rules.
 */
export function cliSchema(schema: unknown): unknown {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return schema;
  const { $schema: _version, ...rest } = schema as Record<string, unknown>;
  return rest;
}

/** The arguments of one call (after the command). */
export function claudeArgs(o: { prompt: string; skillDir: string; schema: unknown; model?: string; effort?: string; tools?: string }): string[] {
  return [
    '-p', o.prompt,
    '--restricted', '--tools', o.tools || 'Read', '--strict-mcp-config',
    '--plugin-dir', o.skillDir, '--add-dir', o.skillDir,
    '--output-format', 'json', '--json-schema', JSON.stringify(cliSchema(o.schema)),
    ...(o.model ? ['--model', o.model] : []),
    ...(o.effort ? ['--effort', o.effort] : []),
  ];
}

/** Words `claude` uses when the plan's usage limit stops a call. */
const LIMIT_WORDS = /usage limit|rate limit|limit reached|hit your limit|limit will reset|out of (extra )?usage|too many requests|\b429\b/i;

/**
 * Whether a failed call's words say the plan's usage limit stopped it, and when it resets if they say (a Unix time
 * after "|", or an ISO time; only one from now to 8 days ahead counts).
 */
export function limitOf(text: string, now = Date.now()): { resetsAt?: string } | undefined {
  if (!LIMIT_WORDS.test(text)) return undefined;
  const unix = /\|\s*(\d{10})\b/.exec(text)?.[1];
  const iso = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})/.exec(text)?.[0];
  const at = unix ? Number(unix) * 1000 : iso ? Date.parse(iso) : NaN;
  return Number.isFinite(at) && at > now && at - now < 8 * 86_400_000 ? { resetsAt: new Date(at).toISOString() } : {};
}

/** The answer in `claude -p --output-format json`'s result (its structured output), or why there's none. */
export function readResult(stdout: string): { answer?: unknown; failure?: string; limit?: { resetsAt?: string } } {
  let r: Record<string, unknown>;
  try {
    r = JSON.parse(stdout.trim().split('\n').filter(Boolean).at(-1) ?? '') as Record<string, unknown>;
  } catch {
    return { failure: 'the call’s output wasn’t JSON' };
  }
  if (r.is_error || (r.subtype && r.subtype !== 'success')) {
    const why = typeof r.result === 'string' && r.result ? r.result : String(r.subtype ?? 'error');
    const limit = limitOf(why);
    return { failure: `the call ended with an error (${why.replace(/\s+/g, ' ').slice(0, 200)})`, ...(limit ? { limit } : {}) };
  }
  if (r.structured_output === undefined || r.structured_output === null) return { failure: 'the call gave no structured answer' };
  return { answer: r.structured_output };
}

export function claudeDesigner(o: DesignerOptions): Designer {
  const prompt = skillCommand(o.skill);
  for (const f of o.skill.files) {
    if (!SAFE_PATH.test(f.path) || f.path.split('/').includes('..')) throw new Error(`The skill bundle has a file with an unsafe name (${f.path.slice(0, 80)}).`);
  }
  const root = mkdtempSync(join(o.root ?? tmpdir(), 'designer-'));
  const skillDir = join(root, 'skill');
  for (const f of o.skill.files) {
    mkdirSync(dirname(join(skillDir, f.path)), { recursive: true });
    writeFileSync(join(skillDir, f.path), f.content);
  }
  const [cmd, ...pre] = o.command?.length ? o.command : ['claude'];
  const env = callEnv(process.env);
  let n = 0;
  return {
    async call(input, pictures) {
      const started = Date.now();
      const done = (r: { answer?: unknown; failure?: string; limit?: { resetsAt?: string } }): DesignerCall => ({ ...r, seconds: Math.round((Date.now() - started) / 1000) });
      const job = join(root, `job-${++n}`);
      try {
        mkdirSync(job);
        for (const p of pictures) {
          if (!PICTURE.test(p.file)) return done({ failure: `a picture had an unsafe name (${p.file.slice(0, 60)})` });
          writeFileSync(join(job, p.file), p.data);
        }
        writeFileSync(join(job, 'input.json'), JSON.stringify({ ...input, pictures: pictures.map(({ data: _d, ...p }) => p) }, null, 1));
        const args = claudeArgs({ prompt, skillDir, schema: o.skill.outputSchema, model: o.model, effort: o.effort, tools: o.tools });
        const out = await new Promise<{ code: number | null; stdout: string; stderr: string; late: boolean }>((resolve) => {
          const child = spawn(cmd!, [...pre, ...args], { cwd: job, env, stdio: ['ignore', 'pipe', 'pipe'] });
          let stdout = '', stderr = '', late = false;
          child.stdout.on('data', (b: Buffer) => { if (stdout.length < 4_000_000) stdout += b.toString('utf8'); });
          child.stderr.on('data', (b: Buffer) => { if (stderr.length < 20_000) stderr += b.toString('utf8'); });
          const timer = setTimeout(() => { late = true; child.kill('SIGKILL'); }, o.timeoutMs ?? DESIGNER_TIMEOUT_MS);
          child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: String(e.message), late }); });
          child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr, late }); });
        });
        const minutes = Math.max(1, Math.round((o.timeoutMs ?? DESIGNER_TIMEOUT_MS) / 60_000));
        if (out.late) return done({ failure: `the call took more than ${minutes} minute${minutes === 1 ? '' : 's'} and was stopped` });
        if (out.code === -1) return done({ failure: `the claude command didn’t start (${out.stderr.slice(0, 160)})` });
        const r = readResult(out.stdout);
        if (r.failure && out.code !== 0 && !out.stdout.trim()) {
          const limit = limitOf(out.stderr);
          return done({ failure: `the call stopped (exit ${out.code}${out.stderr.trim() ? `: ${out.stderr.trim().replace(/\s+/g, ' ').slice(0, 200)}` : ''})`, ...(limit ? { limit } : {}) });
        }
        return done(r);
      } catch (e) {
        return done({ failure: `the call couldn’t run (${String((e as Error).message ?? e).split('\n')[0]!.slice(0, 160)})` });
      } finally {
        rmSync(job, { recursive: true, force: true });
      }
    },
    close() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

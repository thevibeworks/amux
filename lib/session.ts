import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const AMUX_HOME = process.env.AMUX_HOME ?? join(homedir(), ".amux");
export const SESSIONS_DIR = join(AMUX_HOME, "sessions");

export type Status =
  | "starting"
  | "running"
  | "completed"
  | "failed"
  | "timeout"
  | "killed"
  | "dead";

export interface Session {
  id: string;
  agent: string;
  prompt: string;
  workdir: string;
  status: Status;
  created: string;
  finished: string;
  tmuxSession: string;
  extraArgs: string[];
  outputFile: string;
  transcriptPath: string;
  pid: number;
  error: string;
}

export function createSession(
  fields: Pick<Session, "id" | "agent" | "prompt" | "workdir" | "tmuxSession"> &
    Partial<Session>,
): Session {
  return {
    status: "starting",
    created: new Date().toISOString(),
    finished: "",
    extraArgs: [],
    outputFile: "",
    transcriptPath: "",
    pid: process.pid,
    error: "",
    ...fields,
  };
}

function ensureDir(): void {
  if (!existsSync(SESSIONS_DIR)) mkdirSync(SESSIONS_DIR, { recursive: true });
}

export function save(s: Session): void {
  ensureDir();
  writeFileSync(
    join(SESSIONS_DIR, `${s.id}.json`),
    JSON.stringify(s, null, 2) + "\n",
  );
}

export function load(id: string): Session | null {
  const p = join(SESSIONS_DIR, `${id}.json`);
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, "utf-8"));
}

export function list(): Session[] {
  ensureDir();
  return readdirSync(SESSIONS_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .flatMap((f) => {
      try {
        return [JSON.parse(readFileSync(join(SESSIONS_DIR, f), "utf-8"))];
      } catch {
        return [];
      }
    });
}

export function find(query: string): Session {
  const all = list();
  const exact = all.find((s) => s.id === query);
  if (exact) return exact;
  const prefix = all.filter((s) => s.id.startsWith(query));
  if (prefix.length === 1) return prefix[0];
  if (prefix.length > 1)
    throw new Error(
      `ambiguous prefix '${query}': ${prefix.map((s) => s.id).join(", ")}`,
    );
  throw new Error(`session not found: ${query}`);
}

export function remove(s: Session): void {
  try {
    unlinkSync(join(SESSIONS_DIR, `${s.id}.json`));
  } catch {}
  if (s.outputFile)
    try {
      unlinkSync(s.outputFile);
    } catch {}
}

export function writeOutput(sessionId: string, output: string): string {
  ensureDir();
  const p = join(SESSIONS_DIR, `${sessionId}.out`);
  writeFileSync(p, output);
  return p;
}

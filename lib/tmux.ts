export function tx(
  ...args: string[]
): { stdout: string; stderr: string; exitCode: number } {
  const proc = Bun.spawnSync(["tmux", ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    stdout: proc.stdout.toString(),
    stderr: proc.stderr.toString(),
    exitCode: proc.exitCode,
  };
}

export function txCheck(...args: string[]): string {
  const r = tx(...args);
  if (r.exitCode !== 0)
    throw new Error(`tmux ${args[0]} failed: ${r.stderr.trim()}`);
  return r.stdout;
}

export function txExists(name: string): boolean {
  return tx("has-session", "-t", name).exitCode === 0;
}

export function txCapture(session: string): string {
  const r = tx("capture-pane", "-pt", session, "-S", "-");
  return r.exitCode === 0 ? r.stdout : "";
}

export async function txSendPrompt(session: string, prompt: string): Promise<void> {
  txCheck("set-buffer", "-b", session, prompt);
  txCheck("paste-buffer", "-t", session, "-b", session);
  await Bun.sleep(800);
  txCheck("send-keys", "-t", session, "Enter");
}

export function txNewSession(name: string, cmd: string): void {
  txCheck(
    "new-session",
    "-d",
    "-s",
    name,
    "-x",
    "220",
    "-y",
    "50",
    "sh",
    "-c",
    cmd,
  );
}

export function txSendKeys(session: string, ...keys: string[]): void {
  txCheck("send-keys", "-t", session, ...keys);
}

export function txKill(name: string): void {
  tx("kill-session", "-t", name);
}

import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import * as session from "../lib/session";

let tmp: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "amux-test-session-"));
  process.env.AMUX_HOME = tmp;
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
  delete process.env.AMUX_HOME;
});

// -- createSession -----------------------------------------------------------

describe("createSession", () => {
  test("fills default fields", () => {
    const s = session.createSession({
      id: "t-1",
      agent: "claude",
      prompt: "hello",
      workdir: "/tmp",
      tmuxSession: "amux-t-1",
    });
    expect(s.status).toBe("starting");
    expect(s.pid).toBe(process.pid);
    expect(s.error).toBe("");
    expect(s.extraArgs).toEqual([]);
    expect(s.finished).toBe("");
    expect(s.created).toBeTruthy();
  });

  test("allows overriding defaults", () => {
    const s = session.createSession({
      id: "t-2",
      agent: "codex",
      prompt: "fix",
      workdir: "/w",
      tmuxSession: "amux-t-2",
      status: "running",
      extraArgs: ["--full-auto"],
    });
    expect(s.status).toBe("running");
    expect(s.extraArgs).toEqual(["--full-auto"]);
  });
});

// -- save / load roundtrip ---------------------------------------------------

describe("save and load", () => {
  test("roundtrips a session through filesystem", () => {
    const s = session.createSession({
      id: "rt-1",
      agent: "claude",
      prompt: "test prompt",
      workdir: "/proj",
      tmuxSession: "amux-rt-1",
    });
    session.save(s);
    const loaded = session.load("rt-1");
    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe("rt-1");
    expect(loaded!.prompt).toBe("test prompt");
    expect(loaded!.agent).toBe("claude");
  });

  test("creates sessions directory on first save", () => {
    const dir = join(tmp, "sessions");
    expect(existsSync(dir)).toBe(false);
    session.save(
      session.createSession({
        id: "mkdir-1",
        agent: "claude",
        prompt: "p",
        workdir: "/w",
        tmuxSession: "amux-mkdir-1",
      }),
    );
    expect(existsSync(dir)).toBe(true);
  });

  test("returns null for nonexistent session", () => {
    expect(session.load("nonexistent")).toBeNull();
  });
});

// -- list --------------------------------------------------------------------

describe("list", () => {
  test("returns empty array when no sessions", () => {
    expect(session.list()).toEqual([]);
  });

  test("lists saved sessions sorted by id", () => {
    for (const id of ["b-session", "a-session", "c-session"]) {
      session.save(
        session.createSession({
          id,
          agent: "claude",
          prompt: id,
          workdir: "/w",
          tmuxSession: `amux-${id}`,
        }),
      );
    }
    const ids = session.list().map((s) => s.id);
    expect(ids).toEqual(["a-session", "b-session", "c-session"]);
  });

  test("skips corrupt JSON files", () => {
    session.save(
      session.createSession({
        id: "good",
        agent: "claude",
        prompt: "p",
        workdir: "/w",
        tmuxSession: "amux-good",
      }),
    );
    const dir = join(tmp, "sessions");
    writeFileSync(join(dir, "bad.json"), "not json {{{");
    const all = session.list();
    expect(all).toHaveLength(1);
    expect(all[0].id).toBe("good");
  });
});

// -- find --------------------------------------------------------------------

describe("find", () => {
  beforeEach(() => {
    for (const id of [
      "claude-20260517-100000-1",
      "claude-20260517-110000-2",
      "codex-20260517-120000-3",
    ]) {
      session.save(
        session.createSession({
          id,
          agent: id.startsWith("codex") ? "codex" : "claude",
          prompt: "p",
          workdir: "/w",
          tmuxSession: `amux-${id}`,
        }),
      );
    }
  });

  test("finds by exact id", () => {
    const s = session.find("claude-20260517-100000-1");
    expect(s.id).toBe("claude-20260517-100000-1");
  });

  test("finds by unique prefix", () => {
    const s = session.find("codex-");
    expect(s.id).toBe("codex-20260517-120000-3");
  });

  test("throws on ambiguous prefix", () => {
    expect(() => session.find("claude-")).toThrow("ambiguous");
  });

  test("throws on no match", () => {
    expect(() => session.find("nonexistent")).toThrow("not found");
  });
});

// -- remove ------------------------------------------------------------------

describe("remove", () => {
  test("deletes session file and output file", () => {
    const s = session.createSession({
      id: "rm-1",
      agent: "claude",
      prompt: "p",
      workdir: "/w",
      tmuxSession: "amux-rm-1",
    });
    session.save(s);
    s.outputFile = session.writeOutput("rm-1", "some output");

    expect(existsSync(join(tmp, "sessions", "rm-1.json"))).toBe(true);
    expect(existsSync(s.outputFile)).toBe(true);

    session.remove(s);
    expect(existsSync(join(tmp, "sessions", "rm-1.json"))).toBe(false);
    expect(existsSync(s.outputFile)).toBe(false);
  });

  test("does not throw when files already gone", () => {
    const s = session.createSession({
      id: "rm-2",
      agent: "claude",
      prompt: "p",
      workdir: "/w",
      tmuxSession: "amux-rm-2",
    });
    expect(() => session.remove(s)).not.toThrow();
  });
});

// -- writeOutput -------------------------------------------------------------

describe("writeOutput", () => {
  test("writes output and returns path", () => {
    const p = session.writeOutput("out-1", "hello world");
    expect(existsSync(p)).toBe(true);
    expect(readFileSync(p, "utf-8")).toBe("hello world");
    expect(p).toEndWith("out-1.out");
  });
});

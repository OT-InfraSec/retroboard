import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { OkrServerMessage } from "@retroboard/protocol";
import type { OkrSnapshot } from "@retroboard/okr-domain";
import { createApp, type App } from "./server";
import { crazyIdeasRepo } from "./db/crazy-ideas-repo";
import { okrRepo } from "./db/okr-repo";
import { boardRepo } from "./db/repo";
import { testDb } from "./db/testing";
import type { Config } from "./config";
import type { Db } from "./db/db";

const AUTH = `Basic ${Buffer.from("x:pw").toString("base64")}`;
let app: App;
let db: Db;
let base: string;

beforeAll(async () => {
  db = await testDb();
  const config: Config = {
    port: 0,
    basicAuthPassword: "pw",
    githubToken: "t",
    githubRepo: "acme/planning",
    publicBaseUrl: "https://retro.example",
    databaseUrl: "",
    teams: ["Alpha"],
  };
  app = createApp({
    config,
    repo: boardRepo(db),
    okrRepo: okrRepo(db),
    crazyIdeasRepo: crazyIdeasRepo(db),
    github: { createIssue: async () => ({ number: 1, url: "u" }) },
    uiHandler: (_req, res) => void res.writeHead(200).end("ui"),
  });
  await new Promise<void>((r) => app.server.listen(0, r));
  base = `127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  app.close();
  await new Promise((r) => setTimeout(r, 200));
  await db.close();
});

class Client {
  cookie = "";
  ws!: WebSocket;
  msgs: OkrServerMessage[] = [];
  private waiters: (() => void)[] = [];

  async init(name?: string) {
    const res = await fetch(`http://${base}/`, { headers: { Authorization: AUTH } });
    this.cookie = (res.headers.getSetCookie() ?? []).map((c) => c.split(";")[0]).join("; ");
    if (name) await this.setName(name);
    return this;
  }
  async setName(name: string) {
    const put = await fetch(`http://${base}/api/me`, {
      method: "PUT",
      headers: { Authorization: AUTH, Cookie: this.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    this.cookie += "; " + (put.headers.getSetCookie() ?? []).map((c) => c.split(";")[0]).join("; ");
  }
  async open() {
    this.msgs = [];
    this.ws = new WebSocket(`ws://${base}/ws/okr`, {
      headers: { Authorization: AUTH, Cookie: this.cookie },
    });
    this.ws.on("message", (d) => {
      this.msgs.push(JSON.parse(d.toString()) as OkrServerMessage);
      this.waiters.splice(0).forEach((w) => w());
    });
    await new Promise((res, rej) => {
      this.ws.once("open", res);
      this.ws.once("error", rej);
    });
    await this.until(() => this.state !== undefined);
    return this;
  }
  send(msg: object, requestId = "r") {
    this.ws.send(JSON.stringify({ ...msg, requestId }));
  }
  /** Sends a command and resolves with its ok/error reply. */
  async call(msg: object) {
    const requestId = `q${Math.random()}`;
    this.send(msg, requestId);
    await this.until(() => this.msgs.some((m) => "requestId" in m && m.requestId === requestId));
    return this.msgs.find((m) => "requestId" in m && m.requestId === requestId)!;
  }
  async until(pred: () => boolean) {
    const deadline = Date.now() + 3000;
    while (!pred()) {
      if (Date.now() > deadline) throw new Error("timeout");
      await new Promise<void>((r) => {
        this.waiters.push(r);
        setTimeout(r, 50);
      });
    }
  }
  get state(): OkrSnapshot | undefined {
    return (
      this.msgs.findLast((m) => m.type === "okrState") as { snapshot: OkrSnapshot } | undefined
    )?.snapshot;
  }
}

const objective = (over: object = {}) => ({
  type: "saveObjective",
  code: "O1",
  title: "Grow",
  area: "",
  keyResults: [
    {
      title: "KR",
      ownerId: null,
      due: "2026-Q4",
      start: 0,
      target: 10,
      unit: "",
      interimTargets: [],
    },
  ],
  ...over,
});

describe("okr gateway", () => {
  it("requires auth and a session cookie, but no display name", async () => {
    const noAuth = new WebSocket(`ws://${base}/ws/okr`);
    await expect(new Promise((_, rej) => noAuth.once("error", rej))).rejects.toThrow(/401/);
    const noSession = new WebSocket(`ws://${base}/ws/okr`, { headers: { Authorization: AUTH } });
    await expect(new Promise((_, rej) => noSession.once("error", rej))).rejects.toThrow(/401/);
    const anon = await new Client().init();
    await anon.open();
    expect(anon.state?.planStart).toMatch(/^\d{4}-Q[1-4]$/);
    anon.ws.close();
  });

  it("broadcasts changes to every client and attaches the author server-side", async () => {
    const a = await (await new Client().init()).open();
    const b = await (await new Client().init("Bea")).open();
    const person = await a.call({ type: "savePerson", name: "Al", role: "" });
    expect(person.type).toBe("ok");
    await b.until(() => b.state!.people.some((p) => p.name === "Al"));

    const saved = await b.call(objective());
    expect(saved).toMatchObject({ type: "ok", version: 1 });
    const id = (saved as { id: string }).id;
    await a.until(() => a.state!.objectives.some((o) => o.id === id));
    const kr = a.state!.objectives.find((o) => o.id === id)!.keyResults[0]!;

    // A has no display name yet: check-ins are refused.
    const refused = await a.call({
      type: "postCheckIn",
      objectiveId: id,
      values: [],
      trafficLight: "green",
      comment: "",
    });
    expect(refused).toMatchObject({ type: "error", code: "nameRequired" });

    // A client cannot choose the author; B's session name is used.
    const ci = await b.call({
      type: "postCheckIn",
      objectiveId: id,
      values: [{ keyResultId: kr.id, value: 4 }],
      trafficLight: "red",
      comment: "slow",
      author: "Mallory",
    });
    expect(ci.type).toBe("ok");
    await a.until(() => a.state!.objectives.find((o) => o.id === id)!.checkIns.length === 1);
    const o = a.state!.objectives.find((x) => x.id === id)!;
    expect(o).toMatchObject({ trafficLight: "red", version: 1 });
    expect(o.checkIns[0]).toMatchObject({ author: "Bea", comment: "slow" });
    expect(o.keyResults[0]).toMatchObject({ current: 4 });

    // After A sets a name and reconnects, A can post too.
    await a.setName("Al");
    a.ws.close();
    await a.open();
    expect(
      (
        await a.call({
          type: "postCheckIn",
          objectiveId: id,
          values: [],
          trafficLight: "green",
          comment: "",
        })
      ).type,
    ).toBe("ok");
    a.ws.close();
    b.ws.close();
  });

  it("rejects stale edits with a conflict and resyncs the client", async () => {
    const a = await (await new Client().init()).open();
    const saved = (await a.call(objective({ title: "Conflict" }))) as { id: string };
    const edit = (version: number) =>
      a.call({ ...objective({ title: "Edited" }), id: saved.id, version });
    expect((await edit(1)).type).toBe("ok");
    expect(await edit(1)).toMatchObject({ type: "error", code: "conflict" });
    expect((await a.call({ ...objective(), id: saved.id })).type).toBe("error"); // missing version
    await a.until(() => a.state!.objectives.find((o) => o.id === saved.id)?.version === 2);
    a.ws.close();
  });

  it("validates messages and enforces the OKR size limit", async () => {
    const a = await (await new Client().init()).open();
    a.ws.send("not json");
    await a.until(() => a.msgs.some((m) => m.type === "error" && m.code === "badMessage"));
    expect(await a.call({ type: "nope" })).toMatchObject({ code: "badMessage" });
    expect(await a.call(objective({ title: "" }))).toMatchObject({ code: "invalid" });
    // Larger than the board limit (8 KB) but within the OKR limit (32 KB).
    const big = Array.from({ length: 30 }, (_, i) => ({
      title: "x".repeat(190) + i,
      ownerId: null,
      due: "2026-Q4",
      start: 0,
      target: 1,
      unit: "",
      interimTargets: [],
    }));
    const raw = JSON.stringify(objective({ title: "Big", keyResults: big }));
    expect(raw.length).toBeGreaterThan(8 * 1024);
    expect((await a.call(objective({ title: "Big", keyResults: big }))).type).toBe("ok");
    const closed = new Promise<number>((r) => a.ws.once("close", (c) => r(c)));
    a.ws.send(JSON.stringify({ pad: "x".repeat(33 * 1024) }));
    expect(await closed).toBe(1009);
  });

  it("rate limits bursts", async () => {
    const a = await (await new Client().init()).open();
    for (let i = 0; i < 40; i++) a.send({ type: "setPlanStart", planStart: "2026-Q4" }, `b${i}`);
    await a.until(() => a.msgs.some((m) => m.type === "error" && m.code === "rateLimited"));
    a.ws.close();
  });
});

import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { crazyIdeaHash, MAX_CRAZY_IDEA_TEXT_LENGTH } from "@retroboard/domain";
import type { CrazyIdea } from "@retroboard/domain";
import type { CrazyIdeasServerMessage } from "@retroboard/protocol";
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
const clients: Client[] = [];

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
  await new Promise<void>((resolve) => app.server.listen(0, resolve));
  base = `127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});

beforeEach(async () => {
  await db.query("DELETE FROM crazy_ideas");
});

afterEach(() => {
  for (const client of clients.splice(0)) client.close();
});

afterAll(async () => {
  app.close();
  await new Promise((resolve) => setTimeout(resolve, 200));
  await db.close();
});

async function addBoard(id: string) {
  await db.query(
    `INSERT INTO boards
       (id, team_id, name, template_id, owner_session_id, phase, read_only, created_at, last_change_at)
     VALUES ($1, 'Alpha', 'Retro', 'startStopContinue', 'owner', 'write', false, 0, 0)`,
    [id],
  );
}

class Client {
  cookie = "";
  ws!: WebSocket;
  messages: CrazyIdeasServerMessage[] = [];
  private waiters: (() => void)[] = [];

  async init(name?: string) {
    const response = await fetch(`http://${base}/`, { headers: { Authorization: AUTH } });
    this.cookie = (response.headers.getSetCookie() ?? [])
      .map((cookie) => cookie.split(";")[0])
      .join("; ");
    if (name) {
      const renamed = await fetch(`http://${base}/api/me`, {
        method: "PUT",
        headers: {
          Authorization: AUTH,
          Cookie: this.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name }),
      });
      this.cookie +=
        "; " +
        (renamed.headers.getSetCookie() ?? []).map((cookie) => cookie.split(";")[0]).join("; ");
    }
    return this;
  }

  async open(retroId?: string) {
    const query = retroId ? `?retroId=${encodeURIComponent(retroId)}` : "";
    this.ws = new WebSocket(`ws://${base}/ws/crazy-ideas${query}`, {
      headers: { Authorization: AUTH, Cookie: this.cookie },
    });
    this.ws.on("message", (data) => {
      this.messages.push(JSON.parse(data.toString()) as CrazyIdeasServerMessage);
      this.waiters.splice(0).forEach((resolve) => resolve());
    });
    await new Promise<void>((resolve, reject) => {
      this.ws.once("open", resolve);
      this.ws.once("error", reject);
    });
    await this.until(() => this.state !== undefined);
    clients.push(this);
    return this;
  }

  get state(): Extract<CrazyIdeasServerMessage, { type: "crazyIdeasState" }> | undefined {
    return this.messages.findLast((message) => message.type === "crazyIdeasState") as
      Extract<CrazyIdeasServerMessage, { type: "crazyIdeasState" }> | undefined;
  }

  async call(message: object) {
    const requestId = `q${Math.random()}`;
    this.ws.send(JSON.stringify({ ...message, requestId }));
    await this.until(() =>
      this.messages.some(
        (candidate) => "requestId" in candidate && candidate.requestId === requestId,
      ),
    );
    return this.messages.find(
      (candidate) => "requestId" in candidate && candidate.requestId === requestId,
    )!;
  }

  async until(predicate: () => boolean) {
    const deadline = Date.now() + 3000;
    while (!predicate()) {
      if (Date.now() > deadline) throw new Error("timeout waiting for socket message");
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
        setTimeout(resolve, 50);
      });
    }
  }

  close() {
    this.ws?.close();
  }
}

describe("crazy ideas WebSocket", () => {
  it("shares mutations and full state with every connected client", async () => {
    const ada = await (await new Client().init("Ada")).open();
    const grace = await (await new Client().init("Grace")).open();

    const created = await ada.call({ type: "create", ideaText: "A bold idea" });
    expect(created).toMatchObject({ type: "ok" });
    if (created.type !== "ok" || !created.id) throw new Error("create did not return an id");
    await grace.until(() => grace.state?.ideas.length === 1);
    expect(grace.state?.ideas[0]).toMatchObject({ author: "Ada", ideaText: "A bold idea" });

    expect((await grace.call({ type: "select", id: created.id })).type).toBe("ok");
    await ada.until(() => !!ada.state?.ideas[0]?.selection);
    const toInWork = { type: "update", id: created.id, status: "in work" };
    const base = { status: crazyIdeaHash("proposed") };
    expect((await ada.call({ ...toInWork, base })).type).toBe("ok");
    await grace.until(() => grace.state?.ideas[0]?.status === "in work");

    expect((await grace.call({ type: "archive", id: created.id })).type).toBe("ok");
    await ada.until(() => ada.state?.ideas[0]?.deletedAt !== null);
    expect((await ada.call({ type: "restore", id: created.id })).type).toBe("ok");
    await grace.until(() => grace.state?.ideas[0]?.deletedAt === null);
  });

  it("pushes every change live to the landing page and to several board pages", async () => {
    await addBoard("live-1");
    await addBoard("live-2");
    const landing = await (await new Client().init("Ada")).open();
    const first = await (await new Client().init("Grace")).open("live-1");
    const second = await (await new Client().init("Linus")).open("live-2");
    const everyoneSees = async (predicate: (idea: CrazyIdea) => boolean) => {
      for (const client of [landing, first, second])
        await client.until(() => !!client.state?.ideas[0] && predicate(client.state.ideas[0]));
    };

    const created = await first.call({ type: "create", ideaText: "Live idea" });
    if (created.type !== "ok" || !created.id) throw new Error("create did not return an id");
    const id = created.id;
    await everyoneSees((idea) => idea.ideaText === "Live idea");
    await second.call({ type: "select", id });
    await everyoneSees((idea) => idea.selection?.boardId === "live-2");
    await landing.call({
      type: "update",
      id,
      outcome: "Worked",
      base: { outcome: crazyIdeaHash("") },
    });
    await everyoneSees((idea) => idea.outcome === "Worked");
    await first.call({ type: "deselect", id });
    await everyoneSees((idea) => idea.selection === null);
    await second.call({ type: "archive", id });
    await everyoneSees((idea) => idea.deletedAt !== null);
    await landing.call({ type: "restore", id });
    await everyoneSees((idea) => idea.deletedAt === null);
  });

  it("rejects a stale patch and resyncs the sender", async () => {
    const ada = await (await new Client().init("Ada")).open();
    const created = await ada.call({ type: "create", ideaText: "Original" });
    if (created.type !== "ok" || !created.id) throw new Error("create did not return an id");
    const patch = (ideaText: string) => ({
      type: "update",
      id: created.id,
      ideaText,
      base: { ideaText: crazyIdeaHash("Original") },
    });
    expect((await ada.call(patch("First"))).type).toBe("ok");
    const states = ada.messages.filter((m) => m.type === "crazyIdeasState").length;
    expect(await ada.call(patch("Second"))).toMatchObject({ type: "error", code: "conflict" });
    await ada.until(() => ada.messages.filter((m) => m.type === "crazyIdeasState").length > states);
    expect(ada.state?.ideas[0]?.ideaText).toBe("First");
  });

  it("fits the largest allowed update into one message", async () => {
    const ada = await (await new Client().init("Ada")).open();
    const created = await ada.call({ type: "create", ideaText: "Small" });
    if (created.type !== "ok" || !created.id) throw new Error("create did not return an id");
    const long = "€".repeat(MAX_CRAZY_IDEA_TEXT_LENGTH);
    const result = await ada.call({
      type: "update",
      id: created.id,
      ideaText: long,
      outcome: long,
      notes: long,
      base: {
        ideaText: crazyIdeaHash("Small"),
        outcome: crazyIdeaHash(""),
        notes: crazyIdeaHash(""),
      },
    });
    expect(result.type).toBe("ok");
  });

  it("answers a rate-limited request by its id", async () => {
    const ada = await (await new Client().init("Ada")).open();
    const replies = await Promise.all(
      Array.from({ length: 30 }, () => ada.call({ type: "deselect", id: "unknown" })),
    );
    expect(replies.some((r) => r.type === "error" && r.code === "rateLimited")).toBe(true);
  });

  it("uses the socket retro context as selection provenance", async () => {
    await addBoard("retro-ws");
    const retro = await (await new Client().init("Ada")).open("retro-ws");
    const created = await retro.call({ type: "create", ideaText: "Retro idea" });
    if (created.type !== "ok" || !created.id) throw new Error("create did not return an id");
    expect((await retro.call({ type: "select", id: created.id })).type).toBe("ok");
    expect(retro.state?.ideas[0]?.selection?.boardId).toBe("retro-ws");
  });

  it("requires a name for creation and reports malformed messages", async () => {
    const anonymous = await (await new Client().init()).open();
    const result = await anonymous.call({ type: "create", ideaText: "No author" });
    expect(result).toMatchObject({ type: "error", code: "nameRequired" });

    const named = await (await new Client().init("Ada")).open();
    const invalid = await named.call({ type: "create", ideaText: "   " });
    expect(invalid).toMatchObject({ type: "error", code: "badMessage" });
  });
});

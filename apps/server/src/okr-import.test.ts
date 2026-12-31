import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OkrSnapshot } from "@retroboard/okr-domain";
import { createApp, type App } from "./server";
import { crazyIdeasRepo } from "./db/crazy-ideas-repo";
import { okrRepo, type OkrRepo } from "./db/okr-repo";
import { boardRepo } from "./db/repo";
import { testDb } from "./db/testing";
import type { Config } from "./config";
import type { Db } from "./db/db";

const AUTH = `Basic ${Buffer.from("x:pw").toString("base64")}`;
const PERSON = "11111111-1111-4111-8111-111111111111";
const OBJ = "22222222-2222-4222-8222-222222222222";
const KR = "33333333-3333-4333-8333-333333333333";
const CHECK = "44444444-4444-4444-8444-444444444444";

let app: App;
let db: Db;
let repo: OkrRepo;
let base: string;

beforeAll(async () => {
  db = await testDb();
  repo = okrRepo(db);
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
    okrRepo: repo,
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

const sample = (): OkrSnapshot => ({
  planStart: "2026-Q4",
  people: [{ id: PERSON, name: "Ada", role: "Lead" }],
  objectives: [
    {
      id: OBJ,
      code: "O1",
      title: "Ship it",
      area: "Core",
      trafficLight: "yellow",
      createdAt: "2026-12-01T09:00:00.000Z",
      version: 3,
      keyResults: [
        {
          id: KR,
          title: "Users",
          ownerId: PERSON,
          due: "2026-Q4",
          start: 0,
          target: 100,
          current: 40,
          unit: "users",
          interimTargets: [{ quarter: "2026-Q4", value: 50 }],
          valueEntries: [{ at: "2026-12-05T10:00:00.000Z", value: 40 }],
        },
      ],
      checkIns: [
        {
          id: CHECK,
          at: "2026-12-06T10:00:00.000Z",
          trafficLight: "yellow",
          comment: "Slow start",
          author: "Ada",
        },
      ],
    },
  ],
});

const post = (body: unknown) =>
  fetch(`http://${base}/api/okr/import`, {
    method: "POST",
    headers: { Authorization: AUTH, "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("okr import/export over HTTP", () => {
  it("imports a file and exports the same plan back", async () => {
    const file = { format: "retroboard-okr", version: 1, ...sample() };
    const res = await post(file);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ people: 1, objectives: 1 });

    const exp = await fetch(`http://${base}/api/okr/export`, { headers: { Authorization: AUTH } });
    expect(exp.status).toBe(200);
    expect(exp.headers.get("content-disposition")).toMatch(
      /^attachment; filename="retroboard-okr-/,
    );
    const out = (await exp.json()) as OkrSnapshot & { format: string; exportedAt: string };
    expect(out.format).toBe("retroboard-okr");
    expect(typeof out.exportedAt).toBe("string");
    expect({ planStart: out.planStart, people: out.people, objectives: out.objectives }).toEqual(
      sample(),
    );
  });

  it("replaces the previous plan completely", async () => {
    const file = { format: "retroboard-okr", version: 1, ...sample(), people: [], objectives: [] };
    expect((await post(file)).status).toBe(200);
    const s = await repo.snapshot();
    expect(s.people).toEqual([]);
    expect(s.objectives).toEqual([]);
    const counts = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM okr_check_ins");
    expect(counts.rows[0]!.n).toBe(0);
  });

  it("rejects files that are not Goals & Progress exports", async () => {
    const bad = await post({ hello: "world" });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/Not a valid Goals & Progress file/);

    const notJson = await post("{nope");
    expect(notJson.status).toBe(400);
  });

  it("rejects references to unknown owners and duplicate ids", async () => {
    const unknownOwner = {
      format: "retroboard-okr",
      version: 1,
      ...sample(),
      people: [],
    };
    const r1 = await post(unknownOwner);
    expect(r1.status).toBe(400);
    expect((await r1.json()).error).toMatch(/unknown owner/);

    const dup = {
      format: "retroboard-okr",
      version: 1,
      ...sample(),
      people: [
        { id: PERSON, name: "Ada", role: "" },
        { id: PERSON, name: "Bob", role: "" },
      ],
    };
    expect((await post(dup)).status).toBe(400);
  });

  it("rejects an invalid plan start", async () => {
    const r = await post({
      format: "retroboard-okr",
      version: 1,
      ...sample(),
      planStart: "1999-Q1",
    });
    expect(r.status).toBe(400);
  });
});

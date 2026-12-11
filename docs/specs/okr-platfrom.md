# Rebuild spec: "Goals & Progress" (OKR + 3-year roadmap tracker)

Rebuild the platform of `Goals & Progress.html`.
It is a shared team OKR tracker: objectives with key results (KRs), people who own KRs, check-ins with traffic-light status, and a 3-year roadmap with milestones. All data is shared by every viewer through the database and updates live via websockets.

UI language: English. 

---

## 1. Data model (artifact `db`)

Four collections plus one config doc. Every document ID is `crypto.randomUUID()` (fallback: `Date.now().toString(36) + Math.random().toString(36).slice(2)`).

### `team/{personId}`
| field | type | notes |
|---|---|---|
| `name` | string | required, max 80 |
| `role` | string | role, optional, max 80 |

### `okrs/{objectiveId}`
| field | type | notes |
|---|---|---|
| `no` | string | short code like "O7", optional, max 8 |
| `title` | string | required, max 200 |
| `area` | string | area, optional, max 60 |
| `trafficlight` | `"green" \| "yellow" \| "red"` | status; anything else is treated as `green` |
| `checkins` | array of `{d, ampel, text}` | `d` = `YYYY-MM-DD` local date; capped to last 60 |
| `created` | string | creation date and time `YYYY-MM-DDZHH:ii:ss`, set once |
| `krs` | array of KR objects | at least one |
| `owner`, `quater` | legacy | objective-level fallbacks for KR owner/due; read if present, **deleted on save** |

KR object (embedded in `krs`):
| field | type | notes |
|---|---|---|
| `id` | string | uid |
| `title` | string | max 200 |
| `owner` | string | person ID or `""` |
| `due` | string | due quarter `YYYY-Qn` |
| `start` | number | default 0 |
| `target` | number | target, required |
| `current` | number | current value; initialised to `start` |
| `unit` | string | unit, max 30 |
| `intermediate` | array of `{q: "YYYY-Qn", v: number}` | interim targets, sorted by quarter |
| `history` | array of `{d, v}` | value history, appended at check-in, capped to last 60 |

### `meilensteine/{milestoneId}`
| field | type | notes |
|---|---|---|
| `title` | string | required, max 140 |
| `description` | string | optional, max 400 |
| `timespan` | `"J1-Q1".."J1-Q4" \| "J2-H1" \| "J2-H2" \| "J3"` | roadmap column |
| `status` | `"open" \| "in progress" \| "achieved"` | Open / In progress / Achieved; unknown → `open` |

### `config/main` (single doc)
- `start`: `"YYYY-Qn"`, the first quarter of the plan. Default in state: `"2026-Q4"`.

### Text helper quirk (keep for compatibility)
- `tx(obj, f)` returns `obj[f] || ''`.
- `setTx(target, f, value)` sets `target[f]` and **deletes `target[f + '_en']`** (legacy translation field cleanup).
- When deciding whether a KR is "existing" in the edit dialog, check `k.titel || k.titel_en`.

---

## 2. Runtime / persistence behaviour

- State object: `{team, okrs, ms, config, mode: 'loading'|'local'|'live', readOnly, period, roadView}`.
- `init()`:
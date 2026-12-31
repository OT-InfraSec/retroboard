import type { Db } from "./db";

export const MIGRATIONS: { id: string; sql: string }[] = [
  {
    id: "001_init",
    sql: `
      CREATE TABLE boards (
        id text PRIMARY KEY,
        team_id text NOT NULL,
        name text NOT NULL,
        template_id text NOT NULL,
        owner_session_id text NOT NULL,
        phase text NOT NULL CHECK (phase IN ('write','group','discuss','done')),
        read_only boolean NOT NULL DEFAULT false,
        created_at bigint NOT NULL,
        last_change_at bigint NOT NULL,
        current_topic_id text,
        current_topic_started_at bigint,
        discussion_order jsonb NOT NULL DEFAULT '[]'
      );
      CREATE INDEX boards_created_idx ON boards (created_at DESC);

      CREATE TABLE columns (
        id text PRIMARY KEY,
        board_id text NOT NULL REFERENCES boards(id),
        position integer NOT NULL,
        name text NOT NULL
      );
      CREATE INDEX columns_board_idx ON columns (board_id, position);

      CREATE TABLE cards (
        id text PRIMARY KEY,
        board_id text NOT NULL REFERENCES boards(id),
        column_id text NOT NULL,
        text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 500),
        author_name text NOT NULL,
        author_session_id text NOT NULL,
        created_at bigint NOT NULL,
        group_id text,
        revealed boolean NOT NULL DEFAULT false
      );
      CREATE INDEX cards_board_idx ON cards (board_id, created_at);

      CREATE TABLE topic_stats (
        board_id text NOT NULL REFERENCES boards(id),
        topic_id text NOT NULL,
        time_ms bigint NOT NULL DEFAULT 0,
        discussed boolean NOT NULL DEFAULT false,
        PRIMARY KEY (board_id, topic_id)
      );

      CREATE TABLE issues (
        id text PRIMARY KEY,
        board_id text NOT NULL REFERENCES boards(id),
        topic_id text NOT NULL,
        number integer NOT NULL,
        url text NOT NULL,
        title text NOT NULL,
        seq bigserial
      );
      CREATE INDEX issues_board_idx ON issues (board_id, seq);

      CREATE TABLE participants (
        board_id text NOT NULL REFERENCES boards(id),
        session_id text NOT NULL,
        public_id text NOT NULL,
        name text NOT NULL,
        seq bigserial,
        PRIMARY KEY (board_id, session_id)
      );
    `,
  },
  {
    id: "002_okr",
    sql: `
      CREATE TABLE okr_people (
        id uuid PRIMARY KEY,
        name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
        role text NOT NULL DEFAULT '' CHECK (char_length(role) <= 80)
      );

      CREATE TABLE okr_objectives (
        id uuid PRIMARY KEY,
        code text NOT NULL DEFAULT '' CHECK (char_length(code) <= 8),
        title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
        area text NOT NULL DEFAULT '' CHECK (char_length(area) <= 60),
        traffic_light text NOT NULL DEFAULT 'green' CHECK (traffic_light IN ('green','yellow','red')),
        created_at timestamptz NOT NULL,
        version integer NOT NULL DEFAULT 1
      );

      CREATE TABLE okr_key_results (
        id uuid PRIMARY KEY,
        objective_id uuid NOT NULL REFERENCES okr_objectives(id) ON DELETE CASCADE,
        position integer NOT NULL,
        title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
        owner_id uuid REFERENCES okr_people(id) ON DELETE SET NULL,
        due text NOT NULL CHECK (due ~ '^[0-9]{4}-Q[1-4]$'),
        start_value numeric NOT NULL DEFAULT 0,
        target_value numeric NOT NULL,
        current_value numeric NOT NULL,
        unit text NOT NULL DEFAULT '' CHECK (char_length(unit) <= 30)
      );
      CREATE INDEX okr_key_results_objective_idx ON okr_key_results (objective_id, position);
      CREATE INDEX okr_key_results_owner_idx ON okr_key_results (owner_id);

      CREATE TABLE okr_interim_targets (
        key_result_id uuid NOT NULL REFERENCES okr_key_results(id) ON DELETE CASCADE,
        quarter text NOT NULL CHECK (quarter ~ '^[0-9]{4}-Q[1-4]$'),
        value numeric NOT NULL,
        PRIMARY KEY (key_result_id, quarter)
      );

      CREATE TABLE okr_check_ins (
        id uuid PRIMARY KEY,
        objective_id uuid NOT NULL REFERENCES okr_objectives(id) ON DELETE CASCADE,
        at timestamptz NOT NULL,
        traffic_light text NOT NULL CHECK (traffic_light IN ('green','yellow','red')),
        comment text NOT NULL DEFAULT '' CHECK (char_length(comment) <= 500),
        author text NOT NULL,
        seq bigserial
      );
      CREATE INDEX okr_check_ins_objective_idx ON okr_check_ins (objective_id, seq);

      CREATE TABLE okr_value_entries (
        id uuid PRIMARY KEY,
        key_result_id uuid NOT NULL REFERENCES okr_key_results(id) ON DELETE CASCADE,
        at timestamptz NOT NULL,
        value numeric NOT NULL,
        seq bigserial
      );
      CREATE INDEX okr_value_entries_kr_idx ON okr_value_entries (key_result_id, seq);

      CREATE TABLE okr_plan_config (
        singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
        plan_start text NOT NULL CHECK (plan_start ~ '^[0-9]{4}-Q[1-4]$')
      );
    `,
  },
  {
    id: "003_crazy_ideas",
    sql: `
      CREATE TABLE crazy_ideas (
        id uuid PRIMARY KEY,
        idea_text text NOT NULL CHECK (char_length(idea_text) BETWEEN 1 AND 2000),
        author text NOT NULL CHECK (char_length(author) BETWEEN 1 AND 100),
        submitted_at bigint NOT NULL,
        selected_at bigint,
        selected_in_retro text REFERENCES boards(id) ON DELETE SET NULL,
        status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','in work','done','abandoned')),
        outcome text NOT NULL DEFAULT '' CHECK (char_length(outcome) <= 2000),
        notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
        completed_at bigint,
        deleted_at bigint,
        CONSTRAINT crazy_ideas_selection_check CHECK (
          selected_at IS NOT NULL OR selected_in_retro IS NULL
        )
      );
      CREATE INDEX crazy_ideas_list_idx ON crazy_ideas (deleted_at, submitted_at DESC);
      CREATE INDEX crazy_ideas_selected_idx ON crazy_ideas (selected_at) WHERE selected_at IS NOT NULL;
      CREATE INDEX crazy_ideas_selected_retro_idx ON crazy_ideas (selected_in_retro)
        WHERE selected_in_retro IS NOT NULL;
    `,
  },
  {
    // Boards no longer belong to a team. The column stays so existing values are kept.
    id: "004_optional_board_team",
    sql: `ALTER TABLE boards ALTER COLUMN team_id DROP NOT NULL;`,
  },
];

export async function migrate(db: Db): Promise<void> {
  await db.query("CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY)");
  for (const m of MIGRATIONS) {
    await db.transaction(async (q) => {
      const done = await q.query("SELECT 1 FROM schema_migrations WHERE id = $1", [m.id]);
      if (done.rows.length) return;
      await q.query(m.sql);
      await q.query("INSERT INTO schema_migrations (id) VALUES ($1)", [m.id]);
    });
  }
}

// PDS LOOP 초기 스키마. 계약: contracts/pds-schema-v2.json
// 적용 대상: pds-dev, pds-test (pds-prod는 STEP 02-B에서 같은 파일을 그대로 적용)

/** @param {import('node-pg-migrate').MigrationBuilder} pgm */
export const up = (pgm) => {
  pgm.sql(`
    CREATE FUNCTION pds_touch_updated_at() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      NEW.updated_at := now();
      RETURN NEW;
    END $$;

    CREATE FUNCTION pds_reject_change() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
        USING ERRCODE = 'restrict_violation';
    END $$;

    CREATE TABLE plans (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      title             text NOT NULL CHECK (btrim(title) <> ''),
      start_date        date NOT NULL,
      end_date          date NOT NULL,
      priority          text NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
      success_criteria  text,
      estimated_minutes integer NOT NULL CHECK (estimated_minutes >= 0),
      current_version   integer NOT NULL DEFAULT 1 CHECK (current_version >= 1),
      source_review_id  uuid,
      status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT plans_period_check CHECK (end_date >= start_date)
    );

    CREATE TABLE plan_versions (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      plan_id       uuid NOT NULL REFERENCES plans (id),
      version_no    integer NOT NULL CHECK (version_no >= 1),
      snapshot      jsonb NOT NULL,
      change_reason text,
      created_at    timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT plan_versions_plan_version_key UNIQUE (plan_id, version_no)
    );

    CREATE TABLE tasks (
      id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      plan_id            uuid NOT NULL REFERENCES plans (id),
      title              text NOT NULL CHECK (btrim(title) <> ''),
      description        text,
      due_date           date,
      priority           text NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
      tags               text[] NOT NULL DEFAULT '{}',
      estimated_minutes  integer CHECK (estimated_minutes >= 0),
      status             text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'done')),
      completion_version integer NOT NULL DEFAULT 0 CHECK (completion_version >= 0),
      deleted_at         timestamptz,
      created_at         timestamptz NOT NULL DEFAULT now(),
      updated_at         timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX tasks_plan_active_idx ON tasks (plan_id) WHERE deleted_at IS NULL;

    CREATE TABLE execution_logs (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      task_id        uuid NOT NULL REFERENCES tasks (id),
      started_at     timestamptz NOT NULL,
      ended_at       timestamptz NOT NULL,
      actual_minutes integer NOT NULL CHECK (actual_minutes >= 0),
      blocker_reason text CHECK (blocker_reason IS NULL OR btrim(blocker_reason) <> ''),
      memo           text,
      created_at     timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT execution_logs_time_order_check CHECK (ended_at > started_at),
      -- 쉬는 시간을 빼고 기록할 수 있도록 상한만 강제한다: 0 ≤ actual_minutes ≤ 종료 − 시작(분, 내림)
      CONSTRAINT execution_logs_minutes_within_check
        CHECK (actual_minutes <= floor(extract(epoch FROM (ended_at - started_at)) / 60)::integer)
    );
    CREATE INDEX execution_logs_task_idx ON execution_logs (task_id);

    -- actual_minutes를 비워(NULL) 보내면 종료 − 시작(분, 내림)으로 채운다.
    -- BEFORE 트리거가 NOT NULL·CHECK 검사보다 먼저 실행된다.
    CREATE FUNCTION pds_fill_actual_minutes() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.actual_minutes IS NULL THEN
        NEW.actual_minutes := floor(extract(epoch FROM (NEW.ended_at - NEW.started_at)) / 60)::integer;
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER execution_logs_fill_actual_minutes BEFORE INSERT OR UPDATE ON execution_logs
      FOR EACH ROW EXECUTE FUNCTION pds_fill_actual_minutes();

    CREATE TABLE completion_records (
      id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      task_id            uuid NOT NULL REFERENCES tasks (id),
      completion_version integer NOT NULL CHECK (completion_version >= 1),
      completed_at       timestamptz NOT NULL DEFAULT now(),
      idempotency_key    text NOT NULL CHECK (btrim(idempotency_key) <> ''),
      cancelled_at       timestamptz,
      CONSTRAINT completion_records_idempotency_key_key UNIQUE (idempotency_key),
      CONSTRAINT completion_records_task_version_key UNIQUE (task_id, completion_version),
      CONSTRAINT completion_records_cancel_order_check CHECK (cancelled_at IS NULL OR cancelled_at >= completed_at)
    );

    CREATE TABLE reviews (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      plan_id         uuid NOT NULL REFERENCES plans (id),
      period_start    date NOT NULL,
      period_end      date NOT NULL,
      went_well       text,
      to_improve      text,
      gap_note        text,
      blocker_note    text,
      improvement     text,
      applied_plan_id uuid REFERENCES plans (id),
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT reviews_period_check CHECK (period_end >= period_start),
      CONSTRAINT reviews_applied_plan_check CHECK (applied_plan_id IS NULL OR applied_plan_id <> plan_id)
    );
    CREATE INDEX reviews_plan_idx ON reviews (plan_id);

    ALTER TABLE plans
      ADD CONSTRAINT plans_source_review_id_fkey FOREIGN KEY (source_review_id) REFERENCES reviews (id);

    CREATE TRIGGER plans_touch_updated_at BEFORE UPDATE ON plans
      FOR EACH ROW EXECUTE FUNCTION pds_touch_updated_at();
    CREATE TRIGGER tasks_touch_updated_at BEFORE UPDATE ON tasks
      FOR EACH ROW EXECUTE FUNCTION pds_touch_updated_at();
    CREATE TRIGGER reviews_touch_updated_at BEFORE UPDATE ON reviews
      FOR EACH ROW EXECUTE FUNCTION pds_touch_updated_at();

    CREATE TRIGGER plan_versions_append_only BEFORE UPDATE OR DELETE ON plan_versions
      FOR EACH ROW EXECUTE FUNCTION pds_reject_change();
    CREATE TRIGGER plan_versions_no_truncate BEFORE TRUNCATE ON plan_versions
      FOR EACH STATEMENT EXECUTE FUNCTION pds_reject_change();
  `);
};

/** @param {import('node-pg-migrate').MigrationBuilder} pgm */
export const down = (pgm) => {
  pgm.sql(`
    ALTER TABLE plans DROP CONSTRAINT plans_source_review_id_fkey;
    DROP TABLE reviews;
    DROP TABLE completion_records;
    DROP TABLE execution_logs;
    DROP TABLE tasks;
    DROP TABLE plan_versions;
    DROP TABLE plans;
    DROP FUNCTION pds_fill_actual_minutes();
    DROP FUNCTION pds_reject_change();
    DROP FUNCTION pds_touch_updated_at();
  `);
};

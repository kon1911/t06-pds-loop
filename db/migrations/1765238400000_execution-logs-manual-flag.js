// 실행 기록의 실제 소요 시간이 자동 계산인지 직접 입력인지 구분한다.
// 초기 마이그레이션(1765152000000)은 pds-dev·pds-test에 이미 적용됐으므로 수정하지 않고 이 파일로 변경한다.
// 계약: contracts/pds-schema-v2.json (execution_logs.actual_minutes_manual)

/** @param {import('node-pg-migrate').MigrationBuilder} pgm */
export const up = (pgm) => {
  pgm.sql(`
    ALTER TABLE execution_logs
      ADD COLUMN actual_minutes_manual boolean NOT NULL DEFAULT false;

    -- 기존 행: 저장된 값이 종료 − 시작과 다르면 직접 입력한 값으로 본다.
    -- (이 시점의 트리거는 NULL만 채우므로 이 UPDATE가 값을 바꾸지 않는다)
    UPDATE execution_logs
       SET actual_minutes_manual = true
     WHERE actual_minutes <> floor(extract(epoch FROM (ended_at - started_at)) / 60)::integer;

    -- 자동/직접 판정을 이 트리거 한 곳에서 한다.
    -- INSERT: 값을 보내면 직접 입력(manual = true), 비우면 종료 − 시작으로 계산(manual = false)
    -- UPDATE: NULL을 보내면 자동으로 되돌리고 다시 계산
    --         값을 바꿔 보내면 직접 입력으로 표시
    --         값을 그대로 두면 manual = false인 기록만 다시 계산(시각 수정, 자동 계산으로 되돌리기)
    --         manual = true인 기록은 값을 유지하고, 새 상한을 넘으면 CHECK가 거부한다
    CREATE OR REPLACE FUNCTION pds_fill_actual_minutes() RETURNS trigger
    LANGUAGE plpgsql AS $$
    DECLARE
      computed integer := floor(extract(epoch FROM (NEW.ended_at - NEW.started_at)) / 60)::integer;
    BEGIN
      IF TG_OP = 'INSERT' THEN
        IF NEW.actual_minutes IS NULL THEN
          NEW.actual_minutes := computed;
          NEW.actual_minutes_manual := false;
        ELSE
          NEW.actual_minutes_manual := true;
        END IF;
        RETURN NEW;
      END IF;

      IF NEW.actual_minutes IS NULL THEN
        NEW.actual_minutes := computed;
        NEW.actual_minutes_manual := false;
      ELSIF NEW.actual_minutes IS DISTINCT FROM OLD.actual_minutes THEN
        NEW.actual_minutes_manual := true;
      ELSIF NOT NEW.actual_minutes_manual THEN
        NEW.actual_minutes := computed;
      END IF;
      RETURN NEW;
    END $$;
  `);
};

/** @param {import('node-pg-migrate').MigrationBuilder} pgm */
export const down = (pgm) => {
  pgm.sql(`
    CREATE OR REPLACE FUNCTION pds_fill_actual_minutes() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.actual_minutes IS NULL THEN
        NEW.actual_minutes := floor(extract(epoch FROM (NEW.ended_at - NEW.started_at)) / 60)::integer;
      END IF;
      RETURN NEW;
    END $$;

    ALTER TABLE execution_logs DROP COLUMN actual_minutes_manual;
  `);
};

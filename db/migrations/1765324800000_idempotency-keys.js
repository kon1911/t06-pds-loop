// 완료·완료 취소 요청의 Idempotency-Key와 첫 응답을 저장한다.
// 같은 키를 다시 보내면 저장된 첫 응답을 그대로 돌려주고 상태를 바꾸지 않는다(C21·C22).
// 계약: contracts/pds-schema-v2.json (idempotency_keys)

/** @param {import('node-pg-migrate').MigrationBuilder} pgm */
export const up = (pgm) => {
  pgm.sql(`
    CREATE TABLE idempotency_keys (
      key        text PRIMARY KEY CHECK (btrim(key) <> ''),
      task_id    uuid NOT NULL REFERENCES tasks (id),
      action     text NOT NULL CHECK (action IN ('complete', 'uncomplete')),
      response   jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX idempotency_keys_task_idx ON idempotency_keys (task_id);
  `);
};

/** @param {import('node-pg-migrate').MigrationBuilder} pgm */
export const down = (pgm) => {
  pgm.sql(`DROP TABLE idempotency_keys;`);
};

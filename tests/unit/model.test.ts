import { expect, it } from "vitest";
import { day, minutes, summarize, type Task } from "../../apps/web/src/model";
import { previewRepository } from "../../apps/web/src/preview";
it("빈 기간의 지표는 모두 0이다", () =>
  expect(Object.values(summarize([]))).toEqual(Array(8).fill(0)));
it("각 열의 독립 합계 차이를 구하고 미입력과 0을 보존한다", async () => {
  const data = await previewRepository("sample").read();
  const base = data.tasks[0];
  const log = (actual: number | null) => ({ actual, note: "", cause: "" });
  const tasks: Task[] = [
    { ...base, estimate: 20, logs: [log(null)] },
    { ...base, estimate: null, logs: [log(20), log(30)] },
    { ...base, estimate: 10, logs: [log(0)] },
  ];
  expect(summarize(tasks)).toMatchObject({
    estimate: 30,
    actual: 50,
    diff: 20,
  });
  expect(tasks.map(minutes)).toEqual([null, 50, 0]);
});
it("미리보기 저장소는 서로 격리된다", async () => {
  const repo = previewRepository("sample");
  await repo.save({ plans: [], tasks: [] });
  expect((await repo.read()).plans).toHaveLength(0);
  expect(
    (await previewRepository("sample").read()).plans.length,
  ).toBeGreaterThan(0);
});
it("서울 자정, 삭제·완료 제외와 막힘 중복 제거", async () => {
  const base = (await previewRepository("sample").read()).tasks[0];
  expect(day(0, new Date("2026-12-06T15:00:00Z"))).toBe("2026-12-07");
  const t: Task = {
    ...base,
    status: "진행 중",
    due: "2026-12-06",
    logs: [
      { actual: 1, cause: "대기", note: "" },
      { actual: 2, cause: "대기", note: "" },
    ],
  };
  expect(
    summarize(
      [
        t,
        { ...t, status: "완료", logs: [] },
        { ...t, due: "2026-12-07", logs: [] },
        { ...t, deleted: true },
      ],
      "2026-12-07",
    ),
  ).toMatchObject({ total: 3, done: 1, late: 1, blocked: 1, actual: 3 });
});

import {
  day,
  type Data,
  type DiaryRepository,
  type Scenario,
  type Status,
} from "./model";
const titles = [
  "리서치 범위 정의",
  "사용자 여정 정리",
  "핵심 질문 도출",
  "인터뷰 가이드 작성",
  "응답 패턴 분석",
  "인사이트 분류",
  "개선안 스케치",
  "프로토타입 검토",
  "리서치 결과 요약",
  "다음 실험 설계",
  "공유 자료 구성",
  "피드백 반영",
];
const statuses: Status[] = [
  "완료",
  "완료",
  "완료",
  "완료",
  "완료",
  "완료",
  "완료",
  "진행 중",
  "진행 중",
  "지연",
  "막힘",
  "예정",
];
function sample(): Data {
  return {
    plans: [
      {
        id: "research",
        title: "제품 리서치 스프린트",
        goal: "사용자 경험을 분석하고 다음 실험의 방향을 정합니다.",
        improvement: "분석 작업에는 검토 시간을 별도로 배정하기",
        history: ["계획 초안 작성"],
      },
      {
        id: "share",
        title: "인사이트 공유 준비",
        goal: "리서치 결과를 팀과 공유할 자료로 정리합니다.",
        improvement: "자료 작성 전에 필요한 피드백을 먼저 요청하기",
        history: ["계획 초안 작성"],
      },
    ],
    tasks: titles.map((title, i) => ({
      id: "example-" + i,
      plan: i < 10 ? "research" : "share",
      title,
      day: day(-6 + Math.floor((i * 7) / 12)),
      status: statuses[i],
      estimate: [45, 30, 60, 45, 90, 60, 45, 60, 45, 30, 30, 45][i],
      due: i === 9 ? day(-1) : day(1),
      logs:
        i === 9 || i === 11
          ? []
          : [
              {
                actual: [40, 35, 75, 45, 100, 65, 50, 25, 15, null, 0, null][i],
                note: i < 7 ? "미리보기 실행 완료" : "",
                cause: i === 10 ? "검토 의견 대기" : "",
              },
            ],
    })),
  };
}
export function previewRepository(mode: Scenario): DiaryRepository {
  let data: Data = mode === "empty" ? { plans: [], tasks: [] } : sample();
  return {
    async read() {
      await new Promise((r) => setTimeout(r, mode === "loading" ? 2500 : 80));
      if (mode === "offline") throw Error();
      return structuredClone(data);
    },
    async save(next) {
      if (mode === "saveError") throw Error();
      data = structuredClone(next);
    },
  };
}

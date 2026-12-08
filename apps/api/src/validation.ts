// 여러 라우터가 함께 쓰는 입력 검증 스키마(zod). 오류 메시지는 화면에 그대로 보여 줄 수 있게 쓴다.
import { z } from "zod";

export const uuid = z.uuid({ message: "올바른 ID 형식이 아닙니다." });

/** 실제로 있는 달력 날짜만 받는다('YYYY-MM-DD'). 2026-02-30 같은 값은 거부한다. */
export const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: "날짜는 YYYY-MM-DD 형식이어야 합니다." })
  .refine(
    (v) => {
      const d = new Date(v + "T00:00:00Z");
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
    },
    { message: "존재하지 않는 날짜입니다." },
  );

export const priority = z.enum(["high", "medium", "low"], {
  message: "우선순위는 high, medium, low 중 하나여야 합니다.",
});

export const minutes = z
  .number({ message: "시간은 분 단위 정수여야 합니다." })
  .int({ message: "시간은 분 단위 정수여야 합니다." })
  .min(0, { message: "시간은 0분 이상이어야 합니다." })
  .max(100_000, { message: "시간이 너무 큽니다." });

export const requiredText = (label: string, max: number) =>
  z
    .string({ message: `${label}을(를) 입력하세요.` })
    .trim()
    .min(1, { message: `${label}을(를) 입력하세요.` })
    .max(max, { message: `${label}은(는) ${max}자 이하여야 합니다.` });

/** 비어 있으면 null로 저장하는 선택 입력. */
export const optionalText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .max(max, { message: `${label}은(는) ${max}자 이하여야 합니다.` })
    .transform((v) => (v === "" ? null : v))
    .nullable();

export const tags = z
  .array(
    z
      .string()
      .trim()
      .min(1, { message: "빈 태그는 넣을 수 없습니다." })
      .max(30, { message: "태그는 30자 이하여야 합니다." }),
  )
  .max(20, { message: "태그는 20개까지 넣을 수 있습니다." })
  .transform((list) => [...new Set(list)]);

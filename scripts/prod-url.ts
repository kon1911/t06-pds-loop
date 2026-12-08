// pds-prod direct 연결 문자열을 읽는다. 사용자가 PowerShell 창에서 임시 환경변수 PROD_DATABASE_URL로만 넣는다.
// .env에는 운영 값을 두지 않는다. 값은 어떤 경우에도 출력하지 않는다.
export function prodUrl(): string {
  const value = process.env.PROD_DATABASE_URL;
  if (!value) {
    console.error("환경변수 PROD_DATABASE_URL이 없습니다. 안내대로 이 창에서 먼저 입력하세요.");
    process.exit(2);
  }
  let host = "";
  try {
    host = new URL(value).hostname;
  } catch {
    console.error("PROD_DATABASE_URL 형식이 연결 문자열이 아닙니다(값은 출력하지 않음).");
    process.exit(2);
  }
  if (host.includes("-pooler")) {
    console.error("PROD_DATABASE_URL에 pooled 주소가 들어 있습니다. 마이그레이션은 direct 연결(주소에 -pooler 없음)을 씁니다.");
    process.exit(2);
  }
  // 실수로 개발·테스트 DB를 넣었는지 확인한다(이 창에 해당 변수가 있을 때만 비교).
  for (const key of ["DATABASE_URL", "DATABASE_URL_POOLED", "TEST_DATABASE_URL", "TEST_DATABASE_URL_POOLED"]) {
    try {
      if (process.env[key] && new URL(process.env[key]!).hostname.replace("-pooler", "") === host) {
        console.error(`PROD_DATABASE_URL이 ${key}와 같은 DB입니다. 운영(pds-prod) 문자열인지 확인하세요.`);
        process.exit(2);
      }
    } catch {
      /* 비교 불가 시 무시 */
    }
  }
  return value;
}

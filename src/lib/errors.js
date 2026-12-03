// 브라우저가 주는 영어 오류 문구를 화면에 그대로 보여주지 않게 한국어로 바꿈
// 예: fetch 가 실패하면 크롬은 "Failed to fetch", 사파리는 "Load failed", 파이어폭스는 "NetworkError when attempting to fetch resource."
// 사용: koError(e.message)
const HANGUL = /[가-힣]/;

export function koError(msg) {
  const m = String(msg || '').trim();
  if (!m) return '';
  if (HANGUL.test(m)) return m; // 이미 한국어 문구 (서버·앱이 만든 안내)
  if (/failed to fetch|networkerror|load failed|network request failed|err_internet|err_network/i.test(m)) return '인터넷 연결을 확인해 주세요';
  if (/timeout|timed out|aborted/i.test(m)) return '응답이 늦어요. 잠시 후 다시 시도해 주세요';
  if (/\b(429|too many)/i.test(m)) return '요청이 많아요. 잠시 후 다시 시도해 주세요';
  return '연결 중 오류가 생겼어요. 잠시 후 다시 시도해 주세요';
}

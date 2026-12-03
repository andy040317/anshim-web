// 백엔드(FastAPI) 서버 호출 도우미
// 사용: request('POST', '/auth/login', { body: { id, pw } }) → 서버가 준 JSON
// 실패하면 가짜 API 와 같은 모양 { status, code, message } 로 던짐 → 화면 코드는 그대로 e.message 를 보여주면 됨
import { API_URL, API_TIMEOUT_MS } from '../config';

const NETWORK_ERROR = { code: 'NETWORK', message: '서버에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요' };

export async function request(method, path, { body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  // 로그인은 서버가 내려준 HttpOnly 쿠키로 확인 → credentials: 'include' 로 요청마다 쿠키를 함께 보냄 (구현설계서 3.1 apiRequest)
  // 무료 서버는 잠들었다 깨는 데 1분쯤 걸려서 90초까지 기다림. 그래도 응답이 없으면 끊음
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), API_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(API_URL + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctrl.signal, credentials: 'include' });
  } catch (e) {
    clearTimeout(timer);
    if (e.name === 'AbortError') throw { status: '시간 초과', code: 'TIMEOUT', message: '서버가 90초 넘게 응답하지 않아요. 잠시 후 다시 시도해 주세요' };
    throw { status: '연결 실패', ...NETWORK_ERROR }; // 서버가 꺼져 있거나 인터넷이 끊김
  }
  clearTimeout(timer);
  if (res.status === 204) return null; // 성공했지만 돌려줄 내용 없음
  let data = null;
  try { data = await res.json(); } catch (e) { /* JSON 이 아닌 응답 */ }
  if (!res.ok) {
    // FastAPI 기본 입력 검증 실패(422)는 message 없이 detail 목록만 옴 → '입력값 확인 필요' (구현설계서 7.4)
    const fallback = res.status === 422 && data && Array.isArray(data.detail) ? '입력값을 확인해 주세요' : '서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요';
    throw { status: res.status, code: (data && data.code) || 'HTTP_' + res.status, message: (data && data.message) || fallback, data };
  }
  return data;
}

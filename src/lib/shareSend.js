// 위치공유 링크를 보호자에게 보내는 도우미 (구현설계서 1.5·7.5.11: 서버는 링크만 만들고, 사용자가 복사하거나 문자 앱으로 보냄)
// 문자는 앱이 자동으로 보내지 않고, 문자 앱에 내용만 채워서 엶 → 사용자가 확인 후 직접 전송
import { fmtClock } from './geo';

// 보호자에게 보낼 링크와 문구 (위치공유 시트·SOS 화면이 함께 씀)
//   link: 지금 사이트 주소 + /s/{토큰} → 보호자가 열면 로그인 없이 보호자 조회 화면 (main.jsx, GuardianLinkPage)
//   share: 서버가 준 공유 { token, type, expiresAt }, who: 사용자 이름
export function shareMessage(share, who) {
  const link = window.location.origin + '/s/' + share.token;
  const intro = share.type === 'sos'
    ? '[안심귀갓길] ' + who + '님이 긴급(SOS) 상황 위치를 공유했어요. 상황이 끝나면 링크가 닫혀요.'
    : '[안심귀갓길] ' + who + '님이 귀갓길 위치를 공유했어요. 도착하거나 ' + fmtClock(share.expiresAt) + '이 지나면 링크가 닫혀요.';
  return { link, intro, msg: intro + '\n' + link };
}

// 휴대폰인지 (문자 앱을 열 수 있는 기기). 아이패드는 PC처럼 보여서 터치 지원으로 한 번 더 확인
export function isPhone() {
  const ua = navigator.userAgent || '';
  return /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

// 문자 앱 주소 (sms:)
//   받는 사람이 한 명이면 번호까지 채우고, 여러 명이면 번호 없이 엶 (여러 번호 형식은 폰마다 달라서)
//   '?&body=' 는 안드로이드와 아이폰에서 모두 본문을 채우는 형식
export function smsHref(phones, body) {
  const to = phones.length === 1 ? phones[0] : '';
  return 'sms:' + to + '?&body=' + encodeURIComponent(body);
}

// 폰의 공유 창(카카오톡·문자 등 고르는 창)을 쓸 수 있는지
export function canWebShare() {
  return typeof navigator.share === 'function';
}

// 공유 창 열기. 사용자가 창을 닫으면(AbortError) 실패로 보지 않음 → 열렸으면 true
export async function webShare({ title, text, url }) {
  try {
    await navigator.share({ title, text, url });
    return true;
  } catch (e) {
    if (e && e.name === 'AbortError') return true;
    return false;
  }
}

// 이탈·도착 알림 (SIR-02): 알림 권한이 있으면 휴대폰(브라우저) 알림, 없으면 화면 안 메시지만
// 화면 안 메시지(이탈 배너, 도착 시트)는 권한과 상관없이 항상 나옴. 이 파일은 '휴대폰 알림'만 담당
// 안드로이드 Chrome 은 new Notification() 을 막아서 서비스 워커(public/sw.js)로 띄움. 서비스 워커가 없으면(개발 서버) 일반 방식
const PREF_KEY = 'anshim.notify'; // 내 정보 화면의 '이탈·도착 알림' 켜기/끄기 (이 기기에만 저장)

// 지금 알림 상태: 'unsupported'(브라우저가 지원 안 함) | 'default'(아직 안 물어봄) | 'granted'(허용) | 'denied'(차단)
export function notifyState() {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

// 이탈·도착 알림을 받을지 (기본: 켬). 저장소가 막힌 브라우저면 기본값
export function notifyPref() {
  try { return localStorage.getItem(PREF_KEY) !== 'off'; } catch (e) { return true; }
}
export function setNotifyPref(on) {
  try { localStorage.setItem(PREF_KEY, on ? 'on' : 'off'); } catch (e) { /* 저장 못 해도 이번 실행 동안은 화면 상태로 동작 */ }
}

// 알림 권한 묻기 (버튼을 누른 순간에만 물을 수 있음) → 결과 상태
export async function askNotify() {
  if (notifyState() === 'unsupported') return 'unsupported';
  try { return await Notification.requestPermission(); } catch (e) { return notifyState(); }
}

// 알림 띄우기. 권한이 없거나 꺼 두었으면 아무것도 안 함 → 띄웠으면 true
//   tag: 같은 tag 알림은 새 것으로 바뀜 (이탈 알림이 여러 개 쌓이지 않게)
export async function showNotify(title, body, tag) {
  if (notifyState() !== 'granted' || !notifyPref()) return false;
  const opts = { body, tag, renotify: true, icon: '/icons/icon-192.png', badge: '/icons/favicon-48.png', lang: 'ko' };
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg) { await reg.showNotification(title, opts); return true; }
    new Notification(title, opts); // eslint-disable-line no-new
    return true;
  } catch (e) {
    return false; // 알림을 못 띄워도 화면 안 메시지는 그대로 있음
  }
}

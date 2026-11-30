// PWA(홈 화면 설치) 도우미
// 서비스 워커(public/sw.js)를 등록함. 배포 빌드(npm run build)에서만 등록하고 개발 서버(npm run dev)에서는 하지 않음
//   → 개발 중에 저장해 둔 옛 화면이 보이는 혼란을 막기 위해
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(e => console.warn('서비스 워커 등록 실패', e));
  });
}

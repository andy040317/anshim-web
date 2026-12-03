// 내 위치 방향 표시용: 폰이 바라보는 방향(나침반)을 받아서 알려줌
// 사용
//   requestHeadingPermission()  : 아이폰은 버튼을 누를 때 한 번 허락을 받아야 함 ("현재 위치" 버튼, "안내 시작"에서 부름)
//   const stop = subscribeHeading(deg => ...)  : 방향(0~360, 북쪽 0·동쪽 90)을 받을 때마다 부름. deg = null 이면 방향 모름
// 기기별 방향 읽는 법
//   아이폰(Safari)  : deviceorientation 이벤트의 webkitCompassHeading (허락 필요: DeviceOrientationEvent.requestPermission)
//   안드로이드(크롬): deviceorientationabsolute 이벤트, 방향 = 360 - alpha
//   PC             : 나침반이 없어 이벤트가 오지 않음 → 방향 없이 점만 표시
// 주의: 요즘 크롬에도 requestPermission 함수가 있어서, '함수가 있으면 아이폰'으로 판단하면 안 됨
//   → 어느 이벤트를 받을지는 deviceorientationabsolute 지원 여부로 정하고, 허락은 함수가 있으면 버튼을 누를 때 받음
// 흔들림 보정: 방향을 바로 쓰지 않고 이전 값과 섞어서(지수 평균) 부드럽게 바뀌게 함

const SMOOTH = 0.25;   // 새 값 반영 비율 (작을수록 부드럽지만 느리게 따라감)
const MIN_STEP = 2;    // 이보다 작게 바뀌면 알리지 않음 (도)

const listeners = new Set();
let attached = false;   // 브라우저 이벤트를 붙였는지
let granted = false;    // 허락을 받았는지 (허락이 필요 없는 기기도 true 로 둠)
let smooth = null;      // 보정한 방향 { s: sin 평균, c: cos 평균 }
let lastSent = null;    // 마지막으로 알린 방향 (도)

// 허락 함수가 있는 브라우저인지 (아이폰 Safari, 요즘 크롬)
const needsPermission = () => typeof DeviceOrientationEvent !== 'undefined'
  && typeof DeviceOrientationEvent.requestPermission === 'function';

// 화면을 가로로 돌렸을 때 보정 (세로 0, 가로 90 또는 270)
const screenAngle = () => {
  if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
  return typeof window.orientation === 'number' ? window.orientation : 0;
};

// 방향 하나 받음 → 흔들림 보정 → 많이 바뀌었으면 알림
//   각도는 359도 다음이 0도라서 그냥 평균 내면 틀림 → sin·cos 로 바꿔 평균 낸 뒤 다시 각도로
function feed(raw) {
  const r = (((raw + screenAngle()) % 360) + 360) % 360 * Math.PI / 180;
  if (!smooth) smooth = { s: Math.sin(r), c: Math.cos(r) };
  else smooth = { s: smooth.s + (Math.sin(r) - smooth.s) * SMOOTH, c: smooth.c + (Math.cos(r) - smooth.c) * SMOOTH };
  const deg = ((Math.atan2(smooth.s, smooth.c) * 180 / Math.PI) + 360) % 360;
  if (lastSent !== null) {
    const diff = Math.abs(((deg - lastSent + 540) % 360) - 180);
    if (diff < MIN_STEP) return;
  }
  lastSent = deg;
  listeners.forEach(fn => fn(deg));
}

// 안드로이드 크롬: 북쪽 기준 방향 이벤트
function onAbsolute(e) {
  if (typeof e.alpha === 'number') feed(360 - e.alpha);
}
// 아이폰: webkitCompassHeading(북쪽 기준 나침반 방향). 그 밖의 브라우저: '북쪽 기준'(absolute)인 이벤트만 씀
function onPlain(e) {
  if (typeof e.webkitCompassHeading === 'number') feed(e.webkitCompassHeading);
  else if (e.absolute && typeof e.alpha === 'number') feed(360 - e.alpha);
}

function attach() {
  if (attached || typeof window === 'undefined') return;
  if ('ondeviceorientationabsolute' in window) window.addEventListener('deviceorientationabsolute', onAbsolute);
  else window.addEventListener('deviceorientation', onPlain); // 아이폰은 허락 전에는 이벤트가 오지 않음
  attached = true;
}

function detach() {
  if (!attached) return;
  window.removeEventListener('deviceorientationabsolute', onAbsolute);
  window.removeEventListener('deviceorientation', onPlain);
  attached = false;
  smooth = null;
  lastSent = null;
}

// 방향 사용 허락 받기 (반드시 사용자가 버튼을 누른 순간에 불러야 아이폰에서 창이 뜸). 허락 함수가 없는 기기는 할 일 없음
export function requestHeadingPermission() {
  if (!needsPermission() || granted) return Promise.resolve(true);
  return DeviceOrientationEvent.requestPermission()
    .then(state => {
      granted = state === 'granted';
      // 허락 직후 이벤트를 다시 붙임 (허락 전에 붙인 것이 이벤트를 못 받는 브라우저 대비)
      if (granted && listeners.size) { detach(); attach(); }
      return granted;
    })
    .catch(() => false); // 거절하거나 오류 → 방향 없이 점만 표시
}

// 방향 받기 시작. 돌려준 함수를 부르면 멈춤 (받는 곳이 하나도 없으면 브라우저 이벤트도 뗌)
export function subscribeHeading(fn) {
  listeners.add(fn);
  attach();
  if (lastSent !== null) fn(lastSent);
  return () => {
    listeners.delete(fn);
    if (!listeners.size) detach();
  };
}

// 화면 모드 (밝은 화면 / 어두운 화면)
// 저장 값(pref): 'system'(시스템 설정 따르기, 처음 값) | 'light' | 'dark' → 이 기기(브라우저)에 기억
// 실제 모드: pref 가 'system' 이면 폰·PC 설정(prefers-color-scheme)을 따름
// 적용: <html data-theme="light|dark"> → styles.css 의 :root[data-theme="light"] 색 세트가 켜짐
const KEY = 'anshim-theme';
const THEME_COLOR = { dark: '#0A101C', light: '#F2F4F6' }; // 폰 위쪽 상태 표시줄 색 (index.html theme-color)

export function getThemePref() {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch (e) {
    return 'system'; // 저장소를 못 쓰는 환경(사생활 보호 모드 등)
  }
}

// 시스템 설정이 밝은 화면인지
const systemLight = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;

export function effectiveTheme(pref = getThemePref()) {
  if (pref === 'light' || pref === 'dark') return pref;
  return systemLight() ? 'light' : 'dark';
}

// html 에 모드 붙이기 + 상태 표시줄 색 맞추기
export function applyTheme(pref = getThemePref()) {
  const t = effectiveTheme(pref);
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLOR[t]);
  return t;
}

// 선택 기억하고 바로 적용
export function setThemePref(pref) {
  try {
    if (pref === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch (e) { /* 기억은 못 해도 이번에는 적용 */ }
  return applyTheme(pref);
}

// 시스템 설정이 바뀌면 알려줌 ('시스템 설정 따르기'일 때 화면도 같이 바꾸기 위해). 돌려준 함수를 부르면 그만 받음
export function onSystemThemeChange(fn) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  const h = () => fn();
  if (mq.addEventListener) mq.addEventListener('change', h); else mq.addListener(h);
  return () => { if (mq.removeEventListener) mq.removeEventListener('change', h); else mq.removeListener(h); };
}

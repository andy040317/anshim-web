// 앱 로고 (로그인 화면 맨 위) = 홈 화면 앱 아이콘과 같은 그림
//   남색 둥근 사각형 + 파란 방패 윤곽. 색·크기 비율은 scripts/make_icons.py 와 같음 (방패 모양은 Icon.jsx 의 shield)
//   PNG 대신 SVG 로 그려서 어떤 크기에서도 선명함
//   색은 styles.css 의 --logo-bg(바탕)·--logo-fg(방패 선): 어두운 화면 = 앱 아이콘 색, 밝은 화면 = 밝은 색
const SCALE = 0.72;   // 24칸 격자의 72% 크기로 가운데에 (아이콘과 같음)
const OFF = (24 * (1 - SCALE)) / 2;

export default function Logo({ size = 72 }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 24 24" role="img" aria-label="안심귀갓길 로고">
      <rect className="logo-bg" width="24" height="24" rx="5.28" />
      <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" transform={'translate(' + OFF + ' ' + OFF + ') scale(' + SCALE + ')'}
        className="logo-fg" fill="none" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

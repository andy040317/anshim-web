// 화면별 구조 정보: 오른쪽 "구조" 패널에 표시 (구조설계서 작성용)
// ids = 요구사항 ID, comp = 화면 컴포넌트, parts = 안에 들어가는 부품, apis = 호출하는 API
// API 한 줄 = [방식, 경로, 설명, 상태]. 경로는 backend 서버(backend/README.md 4장)와 같아요.
//   상태 'ok'   = 서버 연결: 서버 주소(VITE_API_URL)가 있으면 진짜 서버가 처리
//   상태 'next' = 연결 예정: 아직 브라우저가 public/data 파일로 계산하거나, 화면을 서버에 연결하기 전
//   EXT(외부 서비스)는 상태 없음
export const META = {
  login: { group: '인증', title: '로그인', ids: ['UC-01', 'FR-01'], comp: 'LoginScreen', parts: ['Field', 'PasswordField', 'PrimaryButton'],
    apis: [['POST', '/auth/login', '아이디·비밀번호 확인 후 로그인 토큰 발급', 'ok']] },
  signup: { group: '인증', title: '회원가입', ids: ['UC-01', 'FR-01'], comp: 'SignupScreen', parts: ['Field', 'IdCheckButton', 'PasswordField', 'EmailCodeField', 'AgreeCheckbox', 'TermsSheet'],
    apis: [['GET', '/auth/check-id', '아이디 중복 확인', 'ok'], ['POST', '/auth/email-code', '이메일 인증번호 받기 (6자리, 10분)', 'ok'], ['POST', '/auth/email-verify', '인증번호 확인', 'ok'], ['POST', '/auth/signup', '회원가입 (인증한 이메일만, 비밀번호는 해시로 저장)', 'ok']] },
  findAccount: { group: '인증', title: '아이디·비밀번호 찾기', ids: ['UC-01', '추가 기능'], comp: 'FindAccountScreen', parts: ['FindTabs', 'Field', 'PrimaryButton'],
    apis: [['POST', '/auth/find-id', '이메일로 아이디 보내기 (지금은 화면만 있음: 가입 때 이메일을 받게 되면 연결)', 'next'],
      ['POST', '/auth/reset-password', '이메일 인증번호 확인 후 새 비밀번호 저장 (지금은 화면만 있음)', 'next']] },
  consent: { group: '시작', title: '위치 동의', ids: ['FR-02', 'UIR-US-01'], comp: 'ConsentScreen', parts: ['PurposeList', 'ConsentButtons'],
    apis: [['PUT', '/users/me/consents', '위치 수집 동의 여부 저장', 'ok'], ['EXT', 'Geolocation API', '브라우저에서 현재 위치 받기']] },
  main: { group: '경로', title: '메인 지도', ids: ['UIR-US-01', 'OR-02', 'UIR-US-04'], comp: 'MainScreen',
    parts: ['KakaoMap', 'SearchPill', 'DragSheet', 'LayerToggle', 'SosButton', 'TabBar'],
    apis: [['EXT', '카카오맵 JavaScript SDK', '지도 표시'], ['GET', '/facilities', '지도 범위 안 CCTV·비상벨·보안등·지구대·파출소·119안전센터·편의점 (서버 주소가 없으면 public/data 파일)', 'ok']] },
  pickSheet: { group: '경로', title: '지도에서 위치 고르기', ids: ['UC-02', 'OR-02'], comp: 'PickSheet', parts: ['AddressLine', 'PickButtons'],
    apis: [['EXT', '카카오 좌표→주소 변환', '누른 지점의 주소 표시']] },
  search: { group: '경로', title: '장소 검색', ids: ['UC-02', 'FR-03', 'OR-02'], comp: 'SearchScreen', parts: ['SearchInput', 'PlaceList'],
    apis: [['EXT', '카카오 장소검색', '대구 안에서 키워드로 장소 찾기']] },
  routes: { group: '경로', title: '경로 비교', ids: ['UC-02', 'FR-04', 'FR-05', 'FR-06', 'UIR-US-02'], comp: 'RouteCompareScreen',
    parts: ['KakaoMap', 'RouteBubble', 'RouteCardStrip', 'RiskInfoSheet', 'ShareOption'],
    apis: [['POST', '/routes', '출발·도착·출발 시각 → 최단 경로·안전 경로와 사유 (서버가 OSRM·위험도 계산, 3초 목표)', 'ok'], ['EXT', 'OSRM 도보 경로', '후보 경로 (서버가 부름. 서버 주소가 없으면 브라우저가 공개 서버 호출)']] },
  guide: { group: '경로', title: '안내 중', ids: ['UC-03·04', 'FR-07', 'FR-08', 'SIR-02'], comp: 'GuideScreen',
    parts: ['KakaoMap', 'TurnCard', 'GuideModeChip', 'GpsBanner', 'DeviationBanner', 'ShareStatus', 'SosButton'],
    apis: [['EXT', 'Geolocation watchPosition', '실제 위치 안내: 폰 위치를 경로에 맞춰 진행·이탈·도착 판단'], ['POST', '/routes', '경로 이탈이 확정되면 자동 재탐색 (처음 고른 경로 종류 유지)', 'ok'], ['POST', '/shares/{id}/locations', '위치공유 중 현재 위치 전송 (5초 주기)', 'ok']] },
  guardians: { group: '보호자', title: '보호자 관리', ids: ['UC-05', 'FR-09', 'UIR-US-03'], comp: 'GuardianScreen', parts: ['GuardianList', 'ReceiveCheckbox', 'PickBanner', 'GuardianForm'],
    apis: [['GET', '/guardians', '내 보호자 목록 (위치 받기 체크 포함)', 'ok'], ['POST', '/guardians', '보호자 등록 (위치 받기 체크된 상태로 시작)', 'ok'], ['PUT', '/guardians/{id}', '보호자 수정 · 위치 받기 체크 바꾸기', 'ok'], ['DELETE', '/guardians/{id}', '보호자 삭제', 'ok']] },
  shareSheet: { group: '보호자', title: '위치공유 시작', ids: ['UC-05', 'FR-10'], comp: 'ShareSheet', parts: ['ReceiverRow', 'ShareLink', 'CopyButton'],
    apis: [['POST', '/shares', '공유 링크 생성 (추측하기 어려운 토큰)', 'ok'], ['DELETE', '/shares/{id}', '공유 종료 · 링크 즉시 무효화', 'ok']] },
  guardianView: { group: '보호자', title: '보호자 조회', ids: ['UC-06·07', 'FR-11', 'UIR-GR-01', 'SIR-03'], comp: 'GuardianViewScreen',
    parts: ['KakaoMap', 'LastReceived', 'LinkStatus'],
    apis: [['GET', '/shares/{token}', '공유 상태·최근 위치 조회 (로그인 없음, 5초 주기). 진짜 링크 /s/{token} 은 GuardianLinkPage 가 서버에서 받아 표시, 이 시연 화면은 앱 안의 공유 정보를 보여 줌', 'ok']] },
  sos: { group: '긴급', title: 'SOS', ids: ['UC-08', 'FR-12', 'UIR-US-04'], comp: 'SosFlow', parts: ['CancelCountdown', 'SosMap', 'ShelterList', 'ShelterRoute', 'AlarmIndicator', 'ReportDraft'],
    apis: [['POST', '/sos', 'SOS 시작 · 위치 받기를 체크한 보호자에게 긴급 공유', 'ok'], ['POST', '/sos/{id}/share', '받을 보호자가 없었을 때 SOS 화면에서 고른 보호자에게 긴급 공유', 'ok'], ['GET', '/facilities/shelters', '가까운 대피 후보 3곳 (편의점·지구대·119·비상벨)', 'ok'], ['POST', '/routes', '고른 대피 후보까지 도보 길 (최단 경로)', 'ok'], ['EXT', '카카오맵 길찾기 링크', '카카오맵(앱)에서 도보 길찾기'], ['EXT', 'Geolocation watchPosition', '실제 GPS일 때 실시간 위치'], ['POST', '/sos/{id}/end', '상황 종료', 'ok']] },
  myinfo: { group: '기타', title: '내 정보', ids: ['FR-02', 'SIR-02', 'SR-02'], comp: 'MyInfoScreen', parts: ['ProfileHeader', 'PermissionRow', 'NotificationRow', 'PasswordSheet', 'LogoutButton'],
    apis: [['PUT', '/users/me/consents', '위치 동의 변경 (철회하면 진행 중인 공유도 종료)', 'ok'], ['PUT', '/users/me/password', '비밀번호 변경 (다른 기기 로그인은 끊김)', 'ok'], ['POST', '/auth/logout', '로그아웃', 'ok'],
      ['EXT', 'Notification API', '이탈·도착 알림 켜기 (권한이 없으면 화면 안 메시지로 안내)'],
      ['DELETE', '/users/me', '회원 탈퇴: 비밀번호 확인 후 계정·보호자·공유·SOS 기록 삭제 (SOS 중이면 막음)', 'ok']] },
  privacy: { group: '기타', title: '개인정보 관리', ids: ['FR-02', 'SR-01', 'SR-02'], comp: 'PrivacyScreen', parts: ['ProfileRows', 'AvatarSheet', 'EmailSheet', 'RecordList', 'TermsSheet', 'WithdrawSheet'],
    apis: [['PATCH', '/users/me', '이름·닉네임·이메일 수정 (이메일은 새 주소 인증 후)', 'ok'], ['PUT', '/users/me/avatar', '프로필 사진 저장 (512×512)', 'ok'], ['DELETE', '/users/me/avatar', '프로필 사진 삭제', 'ok'],
      ['GET', '/users/me/records', '위치공유·SOS 기록', 'ok'], ['DELETE', '/users/me/records', '끝난 기록 삭제', 'ok'], ['DELETE', '/users/me', '회원 탈퇴', 'ok']] },
  places: { group: '기타', title: '저장한 장소', ids: ['UC-02', 'FR-03'], comp: 'PlacesScreen', parts: ['PlaceList', 'RenameField', 'OrderButtons'],
    apis: [['GET', '/favorites', '집·즐겨찾기 목록', 'ok'], ['POST', '/favorites', '집·즐겨찾기 저장 (지도 위치 시트의 ☆)', 'ok'], ['PATCH', '/favorites/{id}', '이름 수정', 'ok'], ['DELETE', '/favorites/{id}', '삭제', 'ok'], ['PUT', '/favorites/order', '즐겨찾기 순서', 'ok']] },
};

// 상태 표시 글자
export const API_STATUS = { ok: '서버 연결', next: '연결 예정' };

export const GROUPS = [
  ['인증', ['login', 'signup', 'findAccount']],
  ['시작', ['consent']],
  ['경로', ['main', 'pickSheet', 'search', 'routes', 'guide']],
  ['보호자', ['guardians', 'shareSheet', 'guardianView']],
  ['긴급', ['sos']],
  ['기타', ['myinfo', 'privacy', 'places']],
];

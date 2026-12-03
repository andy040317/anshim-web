// 내 정보 (FR-02, SIR-02): 프로필(사진·닉네임), 개인정보 관리·저장한 장소로 가기, 위치 동의 변경, 이탈·도착 알림 켜기, 비밀번호 변경, 로그아웃
// 회원 탈퇴는 개인정보 관리 화면(PrivacyScreen)으로 옮김
// 화면 모드: 오른쪽 위 해·달 버튼으로 밝은/어두운 화면 전환 (누르면 그 선택을 기억). '화면 모드' 목록에 '시스템 설정 따르기'
import { useState } from 'react';
import { useApp } from '../AppContext';
import { TopBar, TabBar, Switch, Avatar } from '../components/ui';
import Icon from '../components/Icon';
import PasswordSheet from './PasswordSheet';
import { notifyState, notifyPref, setNotifyPref, askNotify, showNotify } from '../lib/notify';

export default function MyInfoScreen() {
  const app = useApp();
  const [perm, setPerm] = useState(notifyState);  // 브라우저 알림 권한: unsupported | default | granted | denied
  const [pref, setPref] = useState(notifyPref);   // 이 기기에서 이탈·도착 알림을 받을지
  const [pwOpen, setPwOpen] = useState(false);     // 비밀번호 변경 창 열림
  const [confirm, setConfirm] = useState(null);    // 확인 창: 'consent'(동의 끄기) / 'logout'
  const denied = app.consent === false;

  // 서버 저장 + 철회 때 안내·공유 중단은 App.jsx 의 changeConsent 가 처리 (FR-07)
  const toggleConsent = () => {
    const next = denied; // 지금 거부 상태면 동의로, 아니면 철회로
    setConfirm(null);
    app.changeConsent(next)
      .then(() => app.showToast(next ? '위치 사용에 동의했어요' : '위치 동의를 철회했어요 · 위치 추적과 공유를 멈췄어요'))
      .catch(e => app.showToast(e.message));
  };

  // 이탈·도착 알림 켜기/끄기 (SIR-02). 처음 켤 때 브라우저에 알림 권한을 물어봄
  //   권한이 없거나 지원하지 않는 브라우저는 화면 안 메시지(이탈 배너·도착 안내)로만 안내
  const notifOn = perm === 'granted' && pref;
  const toggleNotif = async next => {
    if (!next) { setNotifyPref(false); setPref(false); return; }
    const p = perm === 'granted' ? 'granted' : await askNotify();
    setPerm(p);
    if (p !== 'granted') { app.showToast('알림이 꺼져 있어요 · 이탈·도착 안내는 화면 배너로 보여줘요'); return; }
    setNotifyPref(true); setPref(true);
    showNotify('안심귀갓길', '이탈·도착 알림을 켰어요', 'test'); // 알림이 실제로 뜨는지 바로 확인
  };
  const notifHint = {
    unsupported: '알림이 꺼져 있어요 · 이탈·도착 안내는 화면 배너로 보여줘요 (이 브라우저는 알림을 지원하지 않아요. 아이폰은 홈 화면에 추가하면 쓸 수 있어요)',
    denied: '알림이 꺼져 있어요 · 이탈·도착 안내는 화면 배너로 보여줘요 (브라우저의 사이트 설정에서 허용할 수 있어요)',
    default: '켜면 브라우저가 알림 허용 여부를 물어봐요',
    granted: notifOn ? '경로를 벗어나거나 목적지에 도착하면 휴대폰으로 알려줘요' : '알림이 꺼져 있어요 · 이탈·도착 안내는 화면 배너로 보여줘요',
  }[perm];

  return (
    <div className="screen">
      {/* 해·달 버튼: 지금이 어두운 화면이면 해(밝은 화면으로), 밝은 화면이면 달(어두운 화면으로) */}
      <TopBar title="내 정보" right={
        <button className="icon-btn" aria-label={app.theme === 'dark' ? '밝은 화면으로' : '어두운 화면으로'}
          onClick={() => app.chooseTheme(app.theme === 'dark' ? 'light' : 'dark')}>
          <Icon name={app.theme === 'dark' ? 'sun' : 'moon'} size={22} />
        </button>
      } />
      <div className="scroll pad">
        <div className="stack">
          {/* 프로필: 사진(없으면 기본 사람 그림) + 앱 안 이름(닉네임, 없으면 실명). 누르면 개인정보 관리 */}
          <button className="profile profile-btn" onClick={() => app.go('privacy')}>
            <Avatar user={app.me} size={56} />
            <span className="grow"><b>{app.displayName || '사용자'}</b><small className="mono">{app.me ? app.me.id : ''}</small></span>
            <Icon name="chevron-right" size={20} />
          </button>
          <section className="set-group" aria-label="내 정보와 장소">
            <button className="set-row set-link" onClick={() => app.go('privacy')}>
              <Icon name="lock" size={20} /><span className="grow"><b>개인정보 관리</b><small>내 정보 수정, 위치공유·SOS 기록, 약관, 회원 탈퇴</small></span><Icon name="chevron-right" size={18} />
            </button>
            <button className="set-row set-link" onClick={() => app.go('places')}>
              <Icon name="star" size={20} /><span className="grow"><b>저장한 장소</b><small>{app.home ? '집 · ' : ''}즐겨찾기 {app.favs.length}곳</small></span><Icon name="chevron-right" size={18} />
            </button>
          </section>
          <section className="set-group" aria-label="권한과 알림">
            <h2 className="sec-label">권한과 알림</h2>
            <div className="set-row">
              <div className="grow"><b>위치 정보 사용</b><small>{denied ? '동의하지 않았어요 · 출발지를 직접 골라요' : '동의했어요 · 안내·공유가 끝나면 위치를 지워요'}</small></div>
              <button className="btn btn-ghost btn-sm" onClick={denied ? toggleConsent : () => setConfirm('consent')}>{denied ? '동의하기' : '동의 철회'}</button>
            </div>
            {/* 동의를 끄기 전 확인 (구현설계서 7.5.14) */}
            {confirm === 'consent' && (
              <div className="set-row" role="alertdialog" aria-label="위치 동의 끄기 확인">
                <div className="grow"><b>동의를 끄면 진행 중인 위치공유가 끝나요</b></div>
                <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>취소</button>
                <button className="btn btn-danger btn-sm" onClick={toggleConsent}>끄기</button>
              </div>
            )}
            <Switch checked={notifOn} onChange={toggleNotif} label="이탈·도착 알림" hint={notifHint}
              disabled={perm === 'unsupported' || perm === 'denied'} />
          </section>
          <section className="set-group" aria-label="화면 모드">
            <h2 className="sec-label">화면 모드</h2>
            <div role="radiogroup" aria-label="화면 모드">
              {[['system', '시스템 설정 따르기', '폰 설정에 맞춰 바뀌어요'], ['light', '밝은 화면', ''], ['dark', '어두운 화면', '']].map(([k, label, hint]) => (
                <button key={k} className="set-row set-link theme-opt" role="radio" aria-checked={app.themePref === k ? 'true' : 'false'} onClick={() => app.chooseTheme(k)}>
                  <span className="grow"><b>{label}</b>{hint && <small>{hint}</small>}</span>
                  {app.themePref === k && <Icon name="check" size={20} />}
                </button>
              ))}
            </div>
          </section>
          <section className="set-group" aria-label="계정">
            <h2 className="sec-label">계정</h2>
            <div className="set-row">
              <div className="grow"><b>비밀번호</b><small>바꾸면 다른 기기는 로그아웃돼요</small></div>
              <button className="btn btn-ghost btn-sm" onClick={() => setPwOpen(true)}>비밀번호 변경</button>
            </div>
          </section>
          <section className="set-group" aria-label="서비스 정보">
            <h2 className="sec-label">서비스 정보</h2>
            <div className="set-row"><div className="grow"><b>서비스 지역</b><small>대구광역시 전체 (군위군 포함)</small></div></div>
            <div className="set-row"><div className="grow"><b>위험도 안내</b><small>경로끼리 비교하기 위한 상대 지표예요 · 실제 안전을 보장하지 않아요</small></div></div>
            {/* 지금 반영된 데이터: public/data/risk/ (구간 위험도) + public/data/*.json (안전시설 위치) 기준 */}
            <div className="set-row"><div className="grow"><b>지금 반영된 데이터</b><small>위험도: 범죄주의구간·시간대별 유동인구·CCTV·안전비상벨·보안등·유흥주점·길 종류 · 안전시설: 지구대·파출소·119안전센터·편의점 (대구 기준)</small></div></div>
          </section>
          {confirm === 'logout' ? (
            <div className="set-row" role="alertdialog" aria-label="로그아웃 확인">
              <div className="grow"><b>로그아웃할까요?</b></div>
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>취소</button>
              <button className="btn btn-primary btn-sm" onClick={app.logout}>로그아웃</button>
            </div>
          ) : <button className="btn btn-ghost" onClick={() => setConfirm('logout')}><Icon name="logout" size={18} />로그아웃</button>}
        </div>
      </div>
      <TabBar current="myinfo" />
      {pwOpen && <PasswordSheet onClose={() => setPwOpen(false)} />}
    </div>
  );
}

// 위치공유 시작 시트 (FR-10, 구현설계서 7.5.11): 받는 사람 확인 → 동의 → 링크 생성 → 문자 앱·공유 창·복사로 보내기
// 받는 사람은 이 창에서 고르지 않음: 보호자 화면에서 위치 받기를 체크한 보호자 (app.receivers). 바꾸려면 보호자 화면으로
// 공유 중에 다시 열면 새로 만들지 않고 지금 링크를 다시 보여줌 (보내기 전에 시트를 닫았을 때)
import { useState } from 'react';
import { useApp } from '../AppContext';
import { formatPhone } from '../lib/phone';
import { Sheet } from '../components/ui';
import Icon from '../components/Icon';
import SendLinkButtons from '../components/SendLinkButtons';
import { SHARE_EXPIRE_MIN, USE_SERVER } from '../config';
import { shareMessage } from '../lib/shareSend';

export default function ShareSheet() {
  const app = useApp();
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null); // { message, code }
  const [made, setMade] = useState(null);
  const close = () => app.setSheet(null);

  // 보호자 화면으로 가서 받는 사람 고르기 → [완료]를 누르면 이 창이 열린 상태로 돌아옴 (안내 중일 때)
  const pickFrom = () => app.openGuardianPick(app.guide ? 'guide' : app.screen);
  const picked = app.receivers.map(g => g.id);
  const current = app.share && app.share.status === 'active' && app.share.token ? app.share : null;

  if (!picked.length && !made && !current) return (
    <Sheet label="위치공유" onClose={close}>
      <div className="sheet-hero"><span className="big-ic accent"><Icon name="users" size={26} /></span>
        <h2>{app.guardians.length ? '위치를 받을 보호자 없음' : '등록된 보호자 없음'}</h2>
        <p className="muted">위치를 받을 보호자를 골라 주세요</p></div>
      <button className="btn btn-primary" onClick={pickFrom}>보호자 고르기</button>
      <button className="btn btn-ghost" onClick={close}>닫기</button>
    </Sheet>
  );

  const create = () => {
    if (!picked.length) { setErr({ message: '공유할 보호자를 1명 이상 골라 주세요' }); return; }
    if (!agree) { setErr({ message: '위치공유에 동의해야 링크를 만들 수 있어요' }); return; }
    setBusy(true);
    setErr(null);
    app.createShare(picked, 'normal').then(s => setMade(s)).catch(e => setErr({ message: e.message, code: e.code })).finally(() => setBusy(false));
  };

  // 보여줄 공유: 방금 만든 것, 없으면 진행 중인 공유 (토큰을 아는 경우만)
  const shown = made || current;
  if (shown) {
    // 보호자 링크와 보낼 문구 (lib/shareSend.js shareMessage)
    const send = shareMessage(shown, app.me ? app.me.name : '사용자');
    const targets = app.guardians.filter(g => shown.guardianIds.includes(g.id));
    const names = targets.map(g => g.name).join(', ');
    return (
      <Sheet label="위치공유 링크" onClose={close}>
        <div className="sheet-hero"><span className="big-ic good"><Icon name="link" size={26} /></span><h2>{made ? '공유 링크를 만들었어요' : '공유 중인 링크'}</h2><p className="muted">보호자에게 링크를 보내 주세요{names ? ' · ' + names : ''}</p></div>
        {/* 위치를 아직 못 받았어도 공유는 시작함. 보호자 화면은 위치를 받을 때까지 '아직 위치를 받지 못함' (구현설계서 7.5.11) */}
        {!app.currentPos && <p className="note-box">위치를 받으면 보호자 화면에 보여줘요</p>}
        {/* 문자로 보내기(큰 버튼) · 카카오톡 등 다른 앱 · 복사 + 보낼 내용 미리보기 (components/SendLinkButtons.jsx) */}
        <SendLinkButtons send={send} phones={targets.map(g => g.phone)} title="안심귀갓길 위치공유" />
        <ul className="dot-list small muted">
          <li>보낸 뒤 이 앱으로 돌아와야 위치가 계속 전송돼요 (앱이 화면에 떠 있을 때만 5초마다 보내요)</li>
          <li>문자를 실제로 보냈는지는 앱이 알 수 없어 ‘보냄’으로 표시하지 않아요</li>
        </ul>
        <div className="btn-row">
          {/* 서버 모드: 진짜 보호자 링크를 새 탭으로 엶. 서버 없는 시연: 앱 안의 보호자 시점 화면 */}
          <button className="btn btn-ghost" onClick={() => {
            if (USE_SERVER) { window.open(send.link, '_blank', 'noopener'); return; }
            close(); app.setViewAs('guardian');
          }}><Icon name="eye" size={16} />보호자 화면 보기</button>
          <button className="btn btn-primary" onClick={close}>확인</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet label="위치공유 시작" onClose={close}>
      <h2>보호자에게 위치 공유</h2>
      <p className="muted small">받는 사람은 로그인 없이 링크로 내 위치와 이동 경로를 볼 수 있어요</p>
      {/* 받는 사람: 보호자 화면에서 체크한 보호자. 여기서는 고르지 않고 보여주기만 함 */}
      <div className="recv-row">
        <span className="share-ic"><Icon name="users" size={18} /></span>
        <div className="grow"><b>받는 사람: {app.receivers.map(g => g.name).join(', ')}</b>
          <small className="mono">{app.receivers.map(g => formatPhone(g.phone)).join(', ')}</small></div>
        <button type="button" className="link-btn small" onClick={pickFrom}>보호자 화면에서 변경</button>
      </div>
      <ul className="dot-list small muted">
        <li>보호자에게 보이는 정보: 현재 위치·목적지·경로·수신 시각이에요</li>
        <li>도착하거나 직접 끝내면 링크가 바로 닫혀요</li>
        <li>{SHARE_EXPIRE_MIN}분이 지나면 자동으로 만료돼요</li>
        <li>공유가 끝난 위치 정보는 지워요</li>
        <li>링크를 받은 사람은 누구나 위치를 볼 수 있으니 보호자에게만 보내 주세요</li>
      </ul>
      <label className="check" htmlFor="share-agree">
        <input id="share-agree" type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />
        <span>위 내용 확인 및 위치공유 동의</span>
      </label>
      {err && <p className="form-error" role="alert"><Icon name="alert" size={16} />{err.message}</p>}
      {/* 위치 동의를 안 했으면 서버가 403 CONSENT_REQUIRED → 내 정보에서 동의 (구현설계서 7.5.11) */}
      {err && err.code === 'CONSENT_REQUIRED' && <button className="btn btn-secondary" onClick={() => { close(); app.go('myinfo'); }}>내 정보로</button>}
      <button className="btn btn-primary" disabled={busy} onClick={create}>{busy ? '링크를 만드는 중…' : '공유 링크 만들기'}</button>
    </Sheet>
  );
}

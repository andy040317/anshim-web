// 위치공유 시작 시트 (FR-10): 보호자 고르기 → 동의 → 링크 생성 → 문자 내용 확인
import { useState } from 'react';
import { useApp } from '../AppContext';
import { formatPhone } from '../lib/phone';
import { Sheet, CopyButton } from '../components/ui';
import Icon from '../components/Icon';
import { fmtClock } from '../lib/geo';
import { SHARE_EXPIRE_MIN, USE_SERVER } from '../config';

export default function ShareSheet() {
  const app = useApp();
  const [picked, setPicked] = useState(() => app.guardians.map(g => g.id));
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [made, setMade] = useState(null);
  const close = () => app.setSheet(null);

  if (!app.guardians.length) return (
    <Sheet label="위치공유" onClose={close}>
      <div className="sheet-hero"><span className="big-ic accent"><Icon name="users" size={26} /></span><h2>등록된 보호자 없음</h2><p className="muted">보호자를 먼저 등록하면 위치공유 링크 발송 가능</p></div>
      <button className="btn btn-primary" onClick={() => { close(); app.go('guardians'); }}>보호자 등록하러 가기</button>
      <button className="btn btn-ghost" onClick={close}>닫기</button>
    </Sheet>
  );

  const create = () => {
    if (!picked.length) { setErr('공유할 보호자 한 명 이상 선택 필요'); return; }
    if (!agree) { setErr('위치공유 동의 후 링크 생성 가능'); return; }
    setBusy(true);
    setErr('');
    app.createShare(picked, 'normal').then(s => setMade(s)).catch(e => setErr(e.message)).finally(() => setBusy(false));
  };

  if (made) {
    // 보호자 링크: 지금 사이트 주소 + /s/{토큰} → 보호자가 열면 로그인 없이 보호자 조회 화면 (main.jsx, GuardianLinkPage)
    const link = window.location.origin + '/s/' + made.token;
    const names = app.guardians.filter(g => made.guardianIds.includes(g.id)).map(g => g.name).join(', ');
    const msg = '[안심귀갓길] ' + (app.me ? app.me.name : '사용자') + '님이 귀갓길 위치를 공유했어요. 도착하거나 ' + fmtClock(made.expiresAt) + '이 지나면 링크가 닫혀요.\n' + link;
    return (
      <Sheet label="위치공유 링크" onClose={close}>
        <div className="sheet-hero"><span className="big-ic good"><Icon name="link" size={26} /></span><h2>공유 링크 생성 완료</h2><p className="muted">{names}에게 보낼 문자 내용 · 확인 후 직접 보내기</p></div>
        <div className="field"><label htmlFor="share-msg">문자 내용</label><textarea id="share-msg" className="input msg" rows={4} readOnly value={msg} /></div>
        <div className="btn-row">
          <CopyButton text={msg} label="내용 복사" />
          <button className="btn btn-secondary btn-sm" onClick={() => app.showToast('실제 앱에서는 문자 앱이 열림 · 시연에서는 열지 않음')}><Icon name="message" size={16} />문자 앱 열기</button>
        </div>
        <p className="small muted">문자 실제 발송 여부는 앱이 알 수 없어 ‘보냄’으로 표시하지 않음</p>
        <div className="btn-row">
          {/* 서버 모드: 진짜 보호자 링크를 새 탭으로 엶. 서버 없는 시연: 앱 안의 보호자 시점 화면 */}
          <button className="btn btn-ghost" onClick={() => {
            if (USE_SERVER) { window.open(link, '_blank', 'noopener'); return; }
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
      <p className="muted small">고른 보호자는 로그인 없이 링크로 내 위치와 이동 경로 조회 가능</p>
      <fieldset className="pick-list">
        <legend className="small muted">공유할 보호자</legend>
        {app.guardians.map(g => (
          <label key={g.id} className="pick" htmlFor={'pick-' + g.id}>
            <input id={'pick-' + g.id} type="checkbox" checked={picked.includes(g.id)}
              onChange={e => setPicked(p => (e.target.checked ? [...p, g.id] : p.filter(x => x !== g.id)))} />
            <span className="grow"><b>{g.name}</b><small className="mono">{formatPhone(g.phone)}</small></span>
          </label>
        ))}
      </fieldset>
      <ul className="dot-list small muted">
        <li>도착하거나 직접 종료하면 링크 바로 닫힘</li>
        <li>{SHARE_EXPIRE_MIN}분이 지나면 자동 만료</li>
        <li>공유가 끝난 위치 정보는 삭제</li>
        <li>링크를 받은 사람은 누구나 위치를 볼 수 있으니 보호자에게만 전달</li>
      </ul>
      <label className="check" htmlFor="share-agree">
        <input id="share-agree" type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />
        <span>위 내용 확인 및 위치공유 동의</span>
      </label>
      {err && <p className="form-error" role="alert"><Icon name="alert" size={16} />{err}</p>}
      <button className="btn btn-primary" disabled={busy} onClick={create}>{busy ? '링크를 만드는 중…' : '공유 링크 만들기'}</button>
    </Sheet>
  );
}

// 회원 탈퇴 확인 창: 내 정보 화면의 '회원 탈퇴'를 누르면 열림
//   - 지워지는 것 안내 → 비밀번호 다시 입력 → '탈퇴하기'
//   - SOS 가 진행 중이라 막히면(SOS_ACTIVE) 여기서 바로 상황을 종료할 수 있게 버튼을 보여 줌
import { useState } from 'react';
import { useApp } from '../AppContext';
import { PasswordField, Sheet, SlowHint } from '../components/ui';
import Icon from '../components/Icon';

export default function WithdrawSheet({ onClose }) {
  const app = useApp();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null); // { message, sosId? }

  const submit = e => {
    e.preventDefault();
    if (!pw) { setErr({ message: '비밀번호를 입력해 주세요.' }); return; }
    setBusy(true); setErr(null);
    // 성공하면 App 이 로그인 화면으로 보내고 이 창도 함께 사라짐
    app.deleteAccount(pw).catch(x => {
      setErr({ message: x.message, sosId: x.code === 'SOS_ACTIVE' ? (x.data && x.data.sosId) || true : null });
      setBusy(false);
    });
  };

  // 탈퇴를 막고 있는 SOS 종료 → 끝나면 다시 '탈퇴하기'를 누르면 됨
  const endSos = () => {
    setBusy(true);
    app.endSosForWithdraw(err.sosId)
      .then(() => setErr({ message: '상황을 종료했어요. 다시 탈퇴하기를 눌러 주세요.' }))
      .catch(x => setErr({ message: x.message, sosId: err.sosId }))
      .finally(() => setBusy(false));
  };

  return (
    <Sheet label="회원 탈퇴" onClose={busy ? undefined : onClose}>
      <h2>회원 탈퇴</h2>
      <p className="muted small">탈퇴하면 아래 정보가 바로 지워지고 되돌릴 수 없어요.</p>
      <ul className="withdraw-list">
        <li>계정 (아이디·이름·비밀번호)</li>
        <li>등록한 보호자 목록</li>
        <li>진행 중인 위치공유 · 보호자에게 보낸 링크도 바로 끊겨요</li>
        <li>SOS 기록</li>
      </ul>
      <form className="stack" onSubmit={submit} noValidate>
        <PasswordField id="wd-pw" label="본인 확인을 위해 비밀번호를 입력해 주세요" value={pw} onChange={setPw} autoComplete="current-password" />
        {err && (
          <p className="form-error" role="alert"><Icon name="alert" size={16} />{err.message}</p>
        )}
        {err && err.sosId && (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={endSos}>SOS 상황 종료하기</button>
        )}
        <div className="btn-row">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>취소</button>
          <button type="submit" className="btn btn-danger" disabled={busy}>{busy ? '처리하는 중…' : '탈퇴하기'}</button>
        </div>
        <SlowHint active={busy} />
      </form>
    </Sheet>
  );
}

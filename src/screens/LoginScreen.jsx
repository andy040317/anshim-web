// 로그인 화면 (UC-01 / FR-01)
import { useState } from 'react';
import { useApp } from '../AppContext';
import { Field, PasswordField, SlowHint } from '../components/ui';
import Icon from '../components/Icon';

export default function LoginScreen() {
  const app = useApp();
  const [id, setId] = useState(app.prefillId || '');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = e => {
    e.preventDefault();
    if (!id.trim() || !pw) { setErr('아이디와 비밀번호를 입력해 주세요.'); return; }
    setBusy(true);
    setErr('');
    app.login(id.trim(), pw).catch(er => { setErr(er.message); setBusy(false); });
  };

  return (
    <div className="screen">
      {/* login-scroll + login-body: 내용 전체를 화면 세로 가운데에 둠 (화면이 작으면 위에서부터 스크롤) */}
      <div className="scroll pad login-scroll">
        <div className="login-body">
          {/* 앱 이름 + 부제 (가운데 정렬) */}
          <div className="brand">
            <h1 className="brand-name">안심귀갓길</h1>
            <p className="brand-sub">유동인구·범죄안전데이터 기반 도보 안심귀갓길 서비스</p>
          </div>
          <form className="stack" onSubmit={submit} noValidate>
            <Field id="login-id" label="아이디" value={id} onChange={setId} autoComplete="username" />
            <PasswordField id="login-pw" label="비밀번호" value={pw} onChange={setPw} autoComplete="current-password" />
            {err && <p className="form-error" role="alert"><Icon name="alert" size={16} />{err}</p>}
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? '확인하는 중…' : '로그인'}</button>
            <SlowHint active={busy} />
            {/* 두 줄을 div 로 묶어서 줄 사이가 너무 벌어지지 않게 함 */}
            <div>
              {/* 아이디·비밀번호 찾기 (뼈대만: FindAccountScreen) */}
              <p className="center muted">
                <button type="button" className="link-btn" onClick={() => app.openFind('id')}>아이디 찾기</button>
                <span aria-hidden="true"> · </span>
                <button type="button" className="link-btn" onClick={() => app.openFind('pw')}>비밀번호 찾기</button>
              </p>
              <p className="center muted">처음이신가요?<button type="button" className="link-btn" onClick={() => app.go('signup')}>회원가입</button></p>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

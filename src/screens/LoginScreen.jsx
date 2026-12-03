// 로그인 화면 (UC-01 / FR-01). 문구는 구현설계서 7.5.1
import { useState } from 'react';
import { useApp } from '../AppContext';
import { Field, PasswordField, SlowHint } from '../components/ui';
import Logo from '../components/Logo';
import Icon from '../components/Icon';

export default function LoginScreen() {
  const app = useApp();
  const [id, setId] = useState(app.prefillId || '');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [errs, setErrs] = useState({}); // 칸마다 오류 문구 { id, pw }
  const [busy, setBusy] = useState(false);

  const submit = e => {
    e.preventDefault();
    const er = {};
    if (!id.trim()) er.id = '아이디를 입력해 주세요';
    if (!pw) er.pw = '비밀번호를 입력해 주세요';
    setErrs(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    setErr('');
    app.login(id.trim(), pw).catch(er => { setErr(er.message); setBusy(false); });
  };

  return (
    <div className="screen plain">
      {/* login-scroll + login-body: 내용 전체를 화면 세로 가운데에 둠 (화면이 작으면 위에서부터 스크롤) */}
      <div className="scroll pad login-scroll">
        <div className="login-body">
          {/* 앱 이름 + 부제 (가운데 정렬) */}
          <div className="brand">
            <Logo />
            <h1 className="brand-name">안심귀갓길</h1>
            <p className="brand-sub">유동인구·범죄안전데이터 기반 도보 안심귀갓길 서비스</p>
          </div>
          <form className="stack" onSubmit={submit} noValidate>
            <Field id="login-id" label="아이디" value={id} onChange={v => { setId(v); setErrs(e => ({ ...e, id: undefined })); }} autoComplete="username"
              maxLength={50} msg={errs.id} msgKind="err" />
            <PasswordField id="login-pw" label="비밀번호" value={pw} onChange={v => { setPw(v); setErrs(e => ({ ...e, pw: undefined })); }} autoComplete="current-password"
              msg={errs.pw} msgKind="err" />
            {err && <p className="form-error" role="alert"><Icon name="alert" size={16} />{err}</p>}
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? '확인하는 중…' : '로그인'}</button>
            <SlowHint active={busy} />
            {/* 두 줄을 div 로 묶어서 줄 사이가 너무 벌어지지 않게 함 */}
            <div>
              {/* 아이디·비밀번호 찾기 (뼈대만: FindAccountScreen) */}
              <p className="center muted">
                <button type="button" className="link-btn" onClick={() => app.openFind('id')}>아이디 찾기</button>
                <span aria-hidden="true"> · </span>
                <button type="button" className="link-btn" onClick={() => app.openFind('pw')}>비밀번호 재설정</button>
              </p>
              <p className="center muted">처음이라면<button type="button" className="link-btn" onClick={() => app.go('signup')}>회원가입</button></p>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

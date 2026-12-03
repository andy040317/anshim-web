// 비밀번호 변경 창: 내 정보 화면의 '비밀번호 변경'을 누르면 열림 (로그인한 상태에서)
//   현재 비밀번호 → 새 비밀번호 → 새 비밀번호 확인 → '변경하기'
//   바꾸면 지금 기기는 로그인이 유지되고, 다른 기기의 로그인은 끊김 (서버 PUT /users/me/password)
import { useState } from 'react';
import { useApp } from '../AppContext';
import { PasswordField, Sheet, SlowHint } from '../components/ui';
import Icon from '../components/Icon';

const PW_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,200}$/; // 회원가입과 같은 규칙: 8자 이상, 영문·숫자 포함

export default function PasswordSheet({ onClose }) {
  const app = useApp();
  const [f, setF] = useState({ cur: '', pw: '', pw2: '' });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const set = k => v => { setF(x => ({ ...x, [k]: v })); setErrs(x => ({ ...x, [k]: '', form: '' })); };

  // 입력값 검사 (회원가입 화면과 같은 문구)
  const check = () => {
    const er = {};
    if (!f.cur) er.cur = '비밀번호를 입력해 주세요';
    if (!PW_RULE.test(f.pw)) er.pw = '비밀번호는 8자 이상, 영문과 숫자를 넣어 주세요';
    else if (f.pw === f.cur) er.pw = '현재 비밀번호와 다른 비밀번호를 입력해 주세요';
    if (f.pw2 !== f.pw) er.pw2 = '비밀번호가 서로 달라요';
    setErrs(er);
    return Object.keys(er).length === 0;
  };

  const submit = e => {
    e.preventDefault();
    if (!check()) return;
    setBusy(true);
    app.changePassword(f.cur, f.pw)
      .then(() => { app.showToast('비밀번호를 바꿨어요 · 다른 기기는 로그아웃돼요'); onClose(); })
      .catch(x => {
        if (x.code === 'FORBIDDEN') setErrs({ cur: x.message });              // 현재 비밀번호가 틀림
        else if (x.code === 'INVALID_INPUT') setErrs({ pw: x.message });      // 새 비밀번호 규칙
        else setErrs({ form: x.message });
        setBusy(false);
      });
  };

  return (
    <Sheet label="비밀번호 변경" onClose={busy ? undefined : onClose}>
      <h2>비밀번호 변경</h2>
      <p className="muted small">바꾸면 이 기기는 그대로 로그인되고, 다른 기기는 로그아웃돼요</p>
      <form className="stack" onSubmit={submit} noValidate>
        <PasswordField id="pc-cur" label="현재 비밀번호" value={f.cur} onChange={set('cur')} autoComplete="current-password"
          msg={errs.cur} msgKind="err" />
        <PasswordField id="pc-new" label="새 비밀번호" value={f.pw} onChange={set('pw')} autoComplete="new-password"
          msg={errs.pw || '8자 이상, 영문과 숫자를 넣어 주세요'} msgKind={errs.pw ? 'err' : ''} />
        <PasswordField id="pc-new2" label="새 비밀번호 확인" value={f.pw2} onChange={set('pw2')} autoComplete="new-password"
          msg={errs.pw2} msgKind="err" />
        {errs.form && <p className="form-error" role="alert"><Icon name="alert" size={16} />{errs.form}</p>}
        <div className="btn-row">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>취소</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !f.cur || !f.pw || !f.pw2}>{busy ? '바꾸는 중…' : '변경하기'}</button>
        </div>
        <SlowHint active={busy} />
      </form>
    </Sheet>
  );
}

// 회원가입 화면 (UC-01 / FR-01): 아이디 중복 확인, 비밀번호 규칙(보기 버튼), 이메일, 필수 동의(약관 보기)
// 입력 규칙과 문구는 구현설계서 7.5.2 / 서버(backend/app/schemas.py)와 같음
import { useState } from 'react';
import { useApp } from '../AppContext';
import { Field, PasswordField, SlowHint, TopBar } from '../components/ui';
import Icon from '../components/Icon';
import TermsSheet from './TermsSheet';

export default function SignupScreen() {
  const app = useApp();
  const [f, setF] = useState({ name: '', id: '', pw: '', pw2: '', email: '', agree: false });
  const [idState, setIdState] = useState(null); // null | 'checking' | 'ok' | 'taken'
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [terms, setTerms] = useState(null); // 열어 본 약관: 'service' | 'privacy' | null(닫힘)

  // 아이디를 고치면 중복 확인을 다시 해야 함
  const set = (k, v) => { setF(p => ({ ...p, [k]: v })); if (k === 'id') setIdState(null); };

  const checkId = () => {
    if (!/^[a-z0-9]{4,20}$/.test(f.id)) { setErrs(p => ({ ...p, id: '아이디는 영문 소문자·숫자 4~20자' })); return; }
    setErrs(p => ({ ...p, id: undefined }));
    setIdState('checking');
    app.checkId(f.id)
      .then(r => setIdState(r.available ? 'ok' : 'taken'))
      .catch(er => { setIdState(null); setFormErr(er.message); });
  };

  const submit = e => {
    e.preventDefault();
    const er = {};
    const email = f.email.trim();
    if (!f.name.trim() || f.name.trim().length > 20) er.name = '이름 입력 필요 (20자 이내)';
    if (idState !== 'ok') er.id = idState === 'taken' ? '이미 사용 중인 아이디' : '아이디 중복 확인 필요';
    if (!/^(?=.*[A-Za-z])(?=.*\d).{8,200}$/.test(f.pw)) er.pw = '비밀번호는 8자 이상, 영문과 숫자 포함';
    if (!f.pw2 || f.pw2 !== f.pw) er.pw2 = '비밀번호가 서로 다름';
    if (email.length > 100 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) er.email = '이메일 형식이 아님';
    if (!f.agree) er.agree = '필수 약관 동의 필요';
    setErrs(er);
    setFormErr('');
    if (Object.keys(er).length) return;
    setBusy(true);
    app.signup({ id: f.id, pw: f.pw, name: f.name.trim(), email }).catch(x => {
      setBusy(false);
      // 동시에 같은 아이디로 가입 → 중복 확인을 다시 받게 함. 이메일 중복은 이메일 칸 아래에 표시
      if (x.code === 'ID_DUPLICATED') { setIdState(null); setErrs(p => ({ ...p, id: x.message })); return; }
      if (x.code === 'EMAIL_DUPLICATED') { setErrs(p => ({ ...p, email: x.message })); return; }
      setFormErr(x.message);
    });
  };

  const idMsg = errs.id || (idState === 'checking' ? '확인하는 중…' : idState === 'ok' ? '사용 가능한 아이디'
    : idState === 'taken' ? '이미 사용 중인 아이디' : '영문 소문자·숫자 4~20자');
  const idKind = errs.id || idState === 'taken' ? 'err' : idState === 'ok' ? 'ok' : '';

  return (
    <div className="screen">
      <TopBar title="회원가입" onBack={() => app.go('login')} />
      <div className="scroll pad">
        <form className="stack" onSubmit={submit} noValidate>
          <Field id="su-name" label="이름" value={f.name} onChange={v => set('name', v)} autoComplete="name" msg={errs.name} msgKind="err" />
          <Field id="su-id" label="아이디" value={f.id} onChange={v => set('id', v.toLowerCase())} autoComplete="username" msg={idMsg} msgKind={idKind}
            right={<button type="button" className="btn btn-secondary btn-sm" onClick={checkId} disabled={!f.id || idState === 'checking'}>중복 확인</button>} />
          <PasswordField id="su-pw" label="비밀번호" value={f.pw} onChange={v => set('pw', v)} autoComplete="new-password"
            msg={errs.pw || '8자 이상, 영문과 숫자 포함'} msgKind={errs.pw ? 'err' : ''} />
          <PasswordField id="su-pw2" label="비밀번호 확인" value={f.pw2} onChange={v => set('pw2', v)} autoComplete="new-password" msg={errs.pw2} msgKind="err" />
          <Field id="su-email" label="이메일" type="email" inputMode="email" autoComplete="email" placeholder="name@example.com"
            value={f.email} onChange={v => set('email', v)} msg={errs.email || '아이디·비밀번호 찾기에 사용'} msgKind={errs.email ? 'err' : ''} />
          <div>
            <label className="check" htmlFor="su-agree">
              <input id="su-agree" type="checkbox" checked={f.agree} onChange={e => set('agree', e.target.checked)} />
              <span>(필수) 서비스 이용약관 및 개인정보 수집·이용 동의
                {errs.agree && <span className="field-msg err" style={{ display: 'block' }}>{errs.agree}</span>}</span>
            </label>
            {/* 약관 보기 버튼은 label 밖에 둠: 눌러도 체크박스가 바뀌지 않게 */}
            <div className="terms-links">
              <button type="button" className="link-btn" onClick={() => setTerms('service')}>서비스 이용약관 보기</button>
              <button type="button" className="link-btn" onClick={() => setTerms('privacy')}>개인정보 수집·이용 보기</button>
            </div>
          </div>
          {formErr && <p className="form-error" role="alert"><Icon name="alert" size={16} />{formErr}</p>}
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? '가입하는 중…' : '가입하기'}</button>
          <SlowHint active={busy || idState === 'checking'} />
        </form>
      </div>
      {terms && <TermsSheet kind={terms} onClose={() => setTerms(null)} />}
    </div>
  );
}

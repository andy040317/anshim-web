// 회원가입 화면 (UC-01 / FR-01): 아이디 중복 확인, 비밀번호 규칙(보기 버튼), 이메일 인증번호, 필수 동의(약관 보기)
// 입력 규칙과 문구는 구현설계서 7.5.2 / 서버(backend/app/schemas)와 같음
// 이메일 인증 (설계 결정): '인증번호 받기' → 메일로 온 6자리 입력 → '확인' → 인증돼야 가입 가능 (10분 유효, 60초 뒤 다시 받기)
import { useEffect, useState } from 'react';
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
  // 이메일 인증 상태: step = null(아직) | 'sending' | 'sent'(번호 입력 대기) | 'verifying' | 'verified'
  //   until = 번호 만료 시각, resendAt = 다시 받기 가능 시각 (밀리초), msg·kind = 인증번호 칸 아래 문구
  const [mail, setMail] = useState({ step: null, until: 0, resendAt: 0, msg: '', kind: '' });
  const [code, setCode] = useState('');
  const [now, setNow] = useState(Date.now());
  const waiting = mail.step === 'sent' || mail.step === 'verifying';
  useEffect(() => { // 번호를 기다리는 동안만 1초마다 남은 시간을 다시 그림
    if (!waiting) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [waiting]);

  // 아이디를 고치면 중복 확인을, 이메일을 고치면 인증을 다시 해야 함
  const set = (k, v) => {
    setF(p => ({ ...p, [k]: v }));
    if (k === 'id') setIdState(null);
    if (k === 'email') { setMail({ step: null, until: 0, resendAt: 0, msg: '', kind: '' }); setCode(''); }
  };
  const emailOk = e => e.length <= 100 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

  // 인증번호 받기 (다시 받기도 같음)
  const sendCode = () => {
    const email = f.email.trim();
    if (!emailOk(email)) { setErrs(p => ({ ...p, email: '이메일 형식이 아니에요' })); return; }
    setErrs(p => ({ ...p, email: undefined }));
    setMail(m => ({ ...m, step: 'sending', msg: '' }));
    app.sendEmailCode(email)
      .then(r => {
        const t = Date.now();
        setMail({ step: 'sent', until: t + r.expiresIn * 1000, resendAt: t + r.resendIn * 1000, msg: '', kind: '' });
        setCode(''); setNow(t);
        // 메일 대신 번호가 온 경우: 서버 없는 시연(가짜 API) 또는 개발용 서버 설정
        app.showToast(r.devCode ? '시연용 인증번호 ' + r.devCode + ' (실제 서비스는 메일로 보냄)' : r.message);
      })
      .catch(x => {
        setMail(m => ({ ...m, step: m.until > Date.now() ? 'sent' : null }));
        if (x.code === 'EMAIL_DUPLICATED') setErrs(p => ({ ...p, email: x.message }));
        else setMail(m => ({ ...m, msg: x.message, kind: 'err' }));
      });
  };

  // 받은 번호 확인
  const verifyCode = () => {
    if (!/^\d{6}$/.test(code)) { setMail(m => ({ ...m, msg: '인증번호 6자리를 입력해 주세요', kind: 'err' })); return; }
    setMail(m => ({ ...m, step: 'verifying', msg: '' }));
    app.verifyEmailCode(f.email.trim(), code)
      .then(() => setMail(m => ({ ...m, step: 'verified', msg: '', kind: '' })))
      .catch(x => setMail(m => ({ ...m, step: x.code === 'CODE_EXPIRED' ? null : 'sent', msg: x.message, kind: 'err' })));
  };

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
    if (!f.name.trim() || f.name.trim().length > 20) er.name = '이름을 입력해 주세요 (20자 이내)';
    if (idState !== 'ok') er.id = idState === 'taken' ? '이미 사용 중인 아이디예요' : '아이디 중복 확인이 필요해요';
    if (!/^(?=.*[A-Za-z])(?=.*\d).{8,200}$/.test(f.pw)) er.pw = '비밀번호는 8자 이상, 영문과 숫자를 넣어 주세요';
    if (!f.pw2 || f.pw2 !== f.pw) er.pw2 = '비밀번호가 서로 달라요';
    if (!emailOk(email)) er.email = '이메일 형식이 아니에요';
    else if (mail.step !== 'verified') er.email = '이메일 인증이 필요해요';
    if (!f.agree) er.agree = '필수 약관에 동의해 주세요';
    setErrs(er);
    setFormErr('');
    if (Object.keys(er).length) return;
    setBusy(true);
    app.signup({ id: f.id, pw: f.pw, name: f.name.trim(), email }).catch(x => {
      setBusy(false);
      // 동시에 같은 아이디로 가입 → 중복 확인을 다시 받게 함. 이메일 중복은 이메일 칸 아래에 표시
      if (x.code === 'ID_DUPLICATED') { setIdState(null); setErrs(p => ({ ...p, id: x.message })); return; }
      if (x.code === 'EMAIL_DUPLICATED') { setErrs(p => ({ ...p, email: x.message })); return; }
      // 인증한 지 30분이 지나는 등 서버에서 인증이 확인되지 않음 → 다시 인증 받게 함
      if (x.code === 'EMAIL_NOT_VERIFIED') { setMail({ step: null, until: 0, resendAt: 0, msg: '', kind: '' }); setErrs(p => ({ ...p, email: x.message })); return; }
      setFormErr(x.message);
    });
  };

  const idMsg = errs.id || (idState === 'checking' ? '확인하는 중…' : idState === 'ok' ? '쓸 수 있는 아이디예요'
    : idState === 'taken' ? '이미 사용 중인 아이디예요' : '영문 소문자·숫자 4~20자로 입력해 주세요');
  const idKind = errs.id || idState === 'taken' ? 'err' : idState === 'ok' ? 'ok' : '';

  // 이메일 칸 문구·버튼
  const verified = mail.step === 'verified';
  const left = Math.max(0, Math.ceil((mail.until - now) / 1000));     // 번호 남은 시간(초)
  const resendLeft = Math.max(0, Math.ceil((mail.resendAt - now) / 1000));
  const expired = waiting && left === 0;
  const emailMsg = errs.email || (verified ? '이메일 인증을 마쳤어요' : '아이디·비밀번호 찾기에 써요 · 인증번호를 받아 확인해 주세요');
  const emailKind = errs.email ? 'err' : verified ? 'ok' : '';
  const sendLabel = mail.step === 'sending' ? '보내는 중…' : verified ? '인증 완료' : mail.step ? (resendLeft > 0 ? '다시 받기 ' + resendLeft + '초' : '다시 받기') : '인증번호 받기';
  const codeMsg = mail.msg || (expired ? '인증번호가 만료됐어요. 다시 받아 주세요'
    : '남은 시간 ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + ' · 메일함(스팸함 포함)을 확인해 주세요');
  const codeKind = mail.msg ? mail.kind : expired ? 'err' : '';

  return (
    <div className="screen plain">
      <TopBar title="회원가입" onBack={() => app.go('login')} />
      <div className="scroll pad">
        <form className="stack" onSubmit={submit} noValidate>
          <Field id="su-name" label="이름" value={f.name} onChange={v => set('name', v)} autoComplete="name" msg={errs.name} msgKind="err" />
          <Field id="su-id" label="아이디" value={f.id} onChange={v => set('id', v.toLowerCase())} autoComplete="username" msg={idMsg} msgKind={idKind}
            right={<button type="button" className="btn btn-secondary btn-sm" onClick={checkId} disabled={!f.id || idState === 'checking'}>중복 확인</button>} />
          <PasswordField id="su-pw" label="비밀번호" value={f.pw} onChange={v => set('pw', v)} autoComplete="new-password"
            msg={errs.pw || '8자 이상, 영문과 숫자를 넣어 주세요'} msgKind={errs.pw ? 'err' : ''} />
          <PasswordField id="su-pw2" label="비밀번호 확인" value={f.pw2} onChange={v => set('pw2', v)} autoComplete="new-password" msg={errs.pw2} msgKind="err" />
          <Field id="su-email" label="이메일" type="email" inputMode="email" autoComplete="email" placeholder="name@example.com"
            value={f.email} onChange={v => set('email', v)} msg={emailMsg} msgKind={emailKind}
            right={<button type="button" className="btn btn-secondary btn-sm" onClick={sendCode}
              disabled={!f.email.trim() || verified || mail.step === 'sending' || (mail.step && resendLeft > 0)}>{sendLabel}</button>} />
          {/* 인증번호 칸: 번호를 보낸 뒤 인증이 끝날 때까지 보임 */}
          {(waiting || (mail.step === null && mail.msg)) && (
            <Field id="su-code" label="인증번호 6자리" inputMode="numeric" autoComplete="one-time-code" value={code}
              onChange={v => { setCode(v.replace(/\D/g, '').slice(0, 6)); setMail(m => ({ ...m, msg: '' })); }}
              msg={codeMsg} msgKind={codeKind}
              right={<button type="button" className="btn btn-secondary btn-sm" onClick={verifyCode}
                disabled={!waiting || expired || code.length !== 6 || mail.step === 'verifying'}>{mail.step === 'verifying' ? '확인 중…' : '확인'}</button>} />
          )}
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
          <SlowHint active={busy || idState === 'checking' || mail.step === 'sending' || mail.step === 'verifying'} />
        </form>
      </div>
      {terms && <TermsSheet kind={terms} onClose={() => setTerms(null)} />}
    </div>
  );
}

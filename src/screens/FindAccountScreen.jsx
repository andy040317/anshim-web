// 아이디·비밀번호 찾기 (SCR-03, 구현설계서 7.5.3·4.4.4)
//   아이디 찾기: 가입한 이메일로 아이디를 보냄 (POST /auth/find-id)
//   비밀번호 찾기: 아이디·이메일이 맞으면 임시 비밀번호를 메일로 보냄 (POST /auth/reset-password)
//   계정이 있는지 화면 문구로 드러나지 않도록, 결과 문구는 계정 유무와 관계없이 같음
import { useState } from 'react';
import { useApp } from '../AppContext';
import { Field, SlowHint, TopBar } from '../components/ui';
import Icon from '../components/Icon';

const TABS = [['id', '아이디 찾기'], ['pw', '비밀번호 재설정']];
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function FindAccountScreen() {
  const app = useApp();
  const [tab, setTab] = useState(app.findTab);           // 로그인 화면에서 누른 쪽 탭으로 시작
  const [f, setF] = useState({ id: '', email: '' });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');                  // 요청 성공 문구 (서버가 준 같은 안내)
  const [formErr, setFormErr] = useState('');
  // 탭을 바꾸면 입력값과 오류 문구 초기화
  const changeTab = t => { setTab(t); setF({ id: '', email: '' }); setErrs({}); setDone(''); setFormErr(''); };

  const submit = e => {
    e.preventDefault();
    const email = f.email.trim();
    const er = {};
    if (tab === 'pw' && !f.id.trim()) er.id = '아이디를 입력해 주세요';
    if (!email) er.email = '가입할 때 쓴 이메일을 입력해 주세요';
    else if (!EMAIL_RE.test(email)) er.email = '이메일 형식이 아니에요';
    setErrs(er);
    setFormErr('');
    if (Object.keys(er).length) return;
    setBusy(true);
    (tab === 'id' ? app.findId(email) : app.resetPassword(f.id.trim(), email))
      .then(r => setDone(r.message))
      .catch(x => setFormErr(x.message))
      .finally(() => setBusy(false));
  };

  return (
    <div className="screen plain">
      <TopBar title="아이디·비밀번호 찾기" onBack={() => app.go('login')} />
      <div className="scroll pad">
        <div className="stack">
          {/* 시연 도구의 버튼 묶음과 같은 모양(seg). aria-pressed: 지금 고른 탭 표시 */}
          <div className="seg" role="group" aria-label="찾을 항목">
            {TABS.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={tab === k ? 'true' : 'false'} onClick={() => changeTab(k)}>{label}</button>
            ))}
          </div>
          {done ? (
            <div className="stack">
              <p className="note-box row" role="status" style={{ alignItems: 'flex-start' }}>
                <Icon name="info" size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{done}</span>
              </p>
              <button className="btn btn-primary" type="button" onClick={() => app.go('login')}>로그인으로</button>
            </div>
          ) : (
            <form className="stack" onSubmit={submit} noValidate>
              <p className="muted small">
                {tab === 'id' ? '가입할 때 등록한 이메일로 아이디를 보내 드려요' : '아이디와 이메일이 맞으면 이메일로 임시 비밀번호를 보내 드려요'}
              </p>
              {tab === 'pw' && (
                <Field id="find-id" label="아이디" value={f.id} onChange={v => setF(p => ({ ...p, id: v.toLowerCase() }))}
                  autoComplete="username" msg={errs.id} msgKind="err" />
              )}
              <Field id="find-email" label="이메일" type="email" inputMode="email" autoComplete="email" placeholder="name@example.com"
                value={f.email} onChange={v => setF(p => ({ ...p, email: v }))} msg={errs.email} msgKind="err" />
              {formErr && <p className="form-error" role="alert"><Icon name="alert" size={16} />{formErr}</p>}
              <button className="btn btn-primary" type="submit" disabled={busy}>
                {busy ? '보내는 중…' : tab === 'id' ? '아이디 찾기' : '임시 비밀번호 받기'}
              </button>
              <SlowHint active={busy} />
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

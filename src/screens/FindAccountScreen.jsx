// 아이디·비밀번호 찾기 (뼈대): 화면 구성만 있고 실제로 찾지는 않음
// 지금은 가입할 때 이메일을 받지 않아서 본인 확인을 할 수 없음
// → 나중에 이메일 인증을 넣으면 아래 submit 에서 서버(POST /auth/find-id, /auth/reset-password)를 부르면 됨
import { useState } from 'react';
import { useApp } from '../AppContext';
import { Field, TopBar } from '../components/ui';
import Icon from '../components/Icon';

const TABS = [['id', '아이디 찾기'], ['pw', '비밀번호 찾기']];

export default function FindAccountScreen() {
  const app = useApp();
  const [tab, setTab] = useState(app.findTab);           // 로그인 화면에서 누른 쪽 탭으로 시작
  const [f, setF] = useState({ id: '', email: '' });
  const [notice, setNotice] = useState(false);           // '준비 중' 안내를 보여 줄지
  const changeTab = t => { setTab(t); setNotice(false); };
  const submit = e => { e.preventDefault(); setNotice(true); }; // 서버에 보내지 않고 안내만

  return (
    <div className="screen">
      <TopBar title="아이디·비밀번호 찾기" onBack={() => app.go('login')} />
      <div className="scroll pad">
        <div className="stack">
          {/* 시연 도구의 버튼 묶음과 같은 모양(seg). aria-pressed: 지금 고른 탭 표시 */}
          <div className="seg" role="group" aria-label="찾을 항목">
            {TABS.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={tab === k ? 'true' : 'false'} onClick={() => changeTab(k)}>{label}</button>
            ))}
          </div>
          <form className="stack" onSubmit={submit} noValidate>
            <p className="muted small">
              {tab === 'id' ? '가입할 때 등록한 이메일로 아이디를 보내 드려요.' : '아이디와 이메일을 확인하고, 이메일로 받은 인증번호로 새 비밀번호를 정해요.'}
            </p>
            {tab === 'pw' && (
              <Field id="find-id" label="아이디" value={f.id} onChange={v => setF(p => ({ ...p, id: v.toLowerCase() }))} autoComplete="username" />
            )}
            <Field id="find-email" label="이메일" type="email" inputMode="email" autoComplete="email" placeholder="example@email.com"
              value={f.email} onChange={v => setF(p => ({ ...p, email: v }))} />
            {notice && (
              <p className="note-box row" role="status" style={{ alignItems: 'flex-start' }}>
                <Icon name="info" size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>준비 중인 기능이에요. 지금은 가입할 때 이메일을 받지 않아서 찾을 수 없어요.</span>
              </p>
            )}
            <button className="btn btn-primary" type="submit">{tab === 'id' ? '아이디 찾기' : '인증번호 받기'}</button>
          </form>
        </div>
      </div>
    </div>
  );
}

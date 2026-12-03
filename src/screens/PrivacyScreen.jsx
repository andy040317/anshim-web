// 개인정보 관리 (설계 결정): 내 정보 보기·수정(사진·이름·닉네임·이메일), 위치 동의 상태, 위치공유·SOS 기록 보기·삭제,
// 저장한 장소, 약관 다시 보기, 회원 탈퇴 (내 정보 화면에서 옮겨 옴)
// 닉네임은 앱 안에 보이는 이름, 실명은 보호자 문자와 112 신고 문안에 씀
import { useEffect, useState } from 'react';
import { useApp } from '../AppContext';
import { TopBar, Sheet, Field, Avatar } from '../components/ui';
import Icon from '../components/Icon';
import AvatarSheet from './AvatarSheet';
import TermsSheet from './TermsSheet';
import WithdrawSheet from './WithdrawSheet';
import { fmtClock } from '../lib/geo';

// 기록 시각: '12월 3일 21:05'
const fmtDate = ms => { const d = new Date(ms); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + fmtClock(ms); };
// 위치공유 기록의 상태 → 글자
function shareState(s) {
  if (s.status === 'active') return '진행 중';
  if (s.status === 'expired') return '시간이 지나 만료';
  return { arrived: '도착해 종료', sos: s.type === 'sos' ? '상황 종료' : 'SOS로 바뀌어 종료', user: '직접 종료' }[s.reason] || '종료';
}

// 이름·닉네임 한 칸 고치기 창
function EditSheet({ field, onClose }) {
  const app = useApp();
  const isNick = field === 'nickname';
  const [v, setV] = useState((app.me && app.me[field]) || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = e => {
    e.preventDefault();
    const t = v.trim();
    if (!isNick && !t) { setErr('이름을 입력해 주세요'); return; }
    setBusy(true); setErr('');
    app.updateProfile({ [field]: t })
      .then(() => { app.showToast(isNick ? (t ? '닉네임을 바꿨어요' : '닉네임을 지웠어요') : '이름을 바꿨어요'); onClose(); })
      .catch(x => setErr(x.message))
      .finally(() => setBusy(false));
  };
  return (
    <Sheet label={isNick ? '닉네임 변경' : '이름 변경'} onClose={busy ? undefined : onClose}>
      <form className="stack" onSubmit={save} noValidate>
        <h2>{isNick ? '닉네임 변경' : '이름 변경'}</h2>
        <Field id={'edit-' + field} label={isNick ? '닉네임 (비우면 실명이 보여요)' : '이름 (실명)'} value={v} onChange={setV} maxLength={20}
          msg={err || (isNick ? '앱 안에 보이는 이름이에요' : '보호자 문자와 112 신고 문안에 쓰여요')} msgKind={err ? 'err' : ''} />
        <div className="btn-row">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>취소</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? '저장하는 중…' : '저장'}</button>
        </div>
      </form>
    </Sheet>
  );
}

// 이메일 바꾸기 창: 새 주소로 인증번호 받기 → 확인 → 저장 (가입 때와 같은 인증, 서버가 확인)
function EmailSheet({ onClose }) {
  const app = useApp();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState('email'); // email → code → verified
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = (p, next) => { setBusy(true); setErr(''); return p.then(next).catch(x => setErr(x.message)).finally(() => setBusy(false)); };
  const send = () => {
    const e = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { setErr('이메일 형식이 아니에요'); return; }
    if (app.me && e === app.me.email) { setErr('지금 쓰는 이메일이에요'); return; }
    run(app.sendEmailCode(e), r => { setStep('code'); app.showToast(r && r.devCode ? '시연용 인증번호 ' + r.devCode + ' (실제 서비스는 메일로 보냄)' : '인증번호를 보냈어요. 메일함을 확인해 주세요'); });
  };
  const verify = () => run(app.verifyEmailCode(email.trim().toLowerCase(), code.trim()), () => setStep('verified'));
  const save = () => run(app.updateProfile({ email: email.trim().toLowerCase() }), () => { app.showToast('이메일을 바꿨어요'); onClose(); });
  return (
    <Sheet label="이메일 변경" onClose={busy ? undefined : onClose}>
      <h2>이메일 변경</h2>
      <p className="small muted">아이디·비밀번호 찾기 메일을 받을 주소예요. 새 주소로 인증번호를 확인해야 바뀌어요</p>
      <Field id="new-email" label="새 이메일" type="email" inputMode="email" value={email} onChange={v => { setEmail(v); setStep('email'); }}
        placeholder="name@example.com" right={<button type="button" className="btn btn-secondary btn-sm" disabled={busy || !email.trim()} onClick={send}>{step === 'email' ? '인증번호 받기' : '다시 받기'}</button>} />
      {step !== 'email' && (
        <Field id="new-email-code" label="인증번호 6자리" inputMode="numeric" value={code} onChange={setCode} maxLength={6}
          msg={step === 'verified' ? '인증을 마쳤어요' : ''} msgKind="ok"
          right={<button type="button" className="btn btn-secondary btn-sm" disabled={busy || code.trim().length !== 6 || step === 'verified'} onClick={verify}>확인</button>} />
      )}
      {err && <p className="form-error" role="alert"><Icon name="alert" size={16} />{err}</p>}
      <div className="btn-row">
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>취소</button>
        <button type="button" className="btn btn-primary" disabled={busy || step !== 'verified'} onClick={save}>저장</button>
      </div>
    </Sheet>
  );
}

export default function PrivacyScreen() {
  const app = useApp();
  const me = app.me || {};
  const denied = app.consent === false;
  const [open, setOpen] = useState(null);  // 열린 창: 'avatar' | 'name' | 'nickname' | 'email' | 'terms-service' | 'terms-privacy' | 'withdraw'
  const [confirm, setConfirm] = useState(null); // 'consent' | 'records' | 'avatar'
  const [rec, setRec] = useState({ status: 'loading', shares: [], sos: [] });

  const loadRec = () => {
    setRec(r => ({ ...r, status: 'loading' }));
    app.loadRecords().then(r => setRec({ status: 'done', ...r })).catch(() => setRec({ status: 'error', shares: [], sos: [] }));
  };
  useEffect(loadRec, []);
  const delRec = () => {
    setConfirm(null);
    app.deleteRecords()
      .then(() => { app.showToast('끝난 기록을 지웠어요'); loadRec(); })
      .catch(e => app.showToast(e.message));
  };
  const delAvatar = () => {
    setConfirm(null);
    app.setAvatar(null).then(() => app.showToast('프로필 사진을 지웠어요')).catch(e => app.showToast(e.message));
  };
  // 위치 동의 (내 정보 화면과 같은 동작: 철회하면 진행 중인 위치공유도 종료)
  const toggleConsent = () => {
    const next = denied;
    setConfirm(null);
    app.changeConsent(next)
      .then(() => app.showToast(next ? '위치 사용에 동의했어요' : '위치 동의를 철회했어요 · 위치 추적과 공유를 멈췄어요'))
      .catch(e => app.showToast(e.message));
  };
  // 위치공유와 SOS 기록을 시각순으로 한 목록에
  const items = [
    ...rec.shares.map(s => ({ key: 's' + s.id, at: s.startedAt, icon: s.type === 'sos' ? 'alert' : 'link', title: s.type === 'sos' ? '긴급 위치공유' : '위치공유',
      sub: fmtDate(s.startedAt) + ' · 보호자 ' + s.guardianCount + '명 · ' + shareState(s) })),
    ...rec.sos.map(e => ({ key: 'o' + e.id, at: e.startedAt, icon: 'shield', title: 'SOS',
      sub: fmtDate(e.startedAt) + ' · ' + (e.endedAt ? fmtClock(e.endedAt) + ' 종료' : '진행 중') + ' · ' + (e.shareStatus === 'shared' ? '보호자에게 공유' : '공유 안 함') })),
  ].sort((a, b) => b.at - a.at);

  return (
    <div className="screen">
      <TopBar title="개인정보 관리" onBack={() => app.go('myinfo')} />
      <div className="scroll pad">
        <div className="stack">
          <section className="set-group" aria-label="내 정보">
            <h2 className="sec-label">내 정보</h2>
            <div className="set-row">
              <Avatar user={me} size={56} />
              <div className="grow"><b>프로필 사진</b><small>{me.avatar ? '지도의 내 위치에도 보여요 · 지우면 기본 그림으로 보여요' : '등록하면 지도의 내 위치에도 보여요'}</small></div>
              <span className="avatar-btns">
                <button className="btn btn-ghost btn-sm" onClick={() => setOpen('avatar')}>{me.avatar ? '변경' : '사진 등록'}</button>
                {me.avatar && <button className="link-btn small danger-link" onClick={() => setConfirm('avatar')}>삭제</button>}
              </span>
            </div>
            {confirm === 'avatar' && (
              <div className="set-row" role="alertdialog" aria-label="사진 삭제 확인">
                <div className="grow"><b>프로필 사진을 지울까요?</b></div>
                <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>취소</button>
                <button className="btn btn-danger btn-sm" onClick={delAvatar}>삭제</button>
              </div>
            )}
            <div className="set-row">
              <div className="grow"><b>이름</b><small>{me.name} · 보호자 문자와 112 신고 문안에 쓰여요</small></div>
              <button className="btn btn-ghost btn-sm" onClick={() => setOpen('name')}>변경</button>
            </div>
            <div className="set-row">
              <div className="grow"><b>닉네임</b><small>{me.nickname ? me.nickname + ' · 앱 안에 보이는 이름' : '없음 · 앱 안에는 실명이 보여요'}</small></div>
              <button className="btn btn-ghost btn-sm" onClick={() => setOpen('nickname')}>{me.nickname ? '변경' : '등록'}</button>
            </div>
            <div className="set-row">
              <div className="grow"><b>이메일</b><small>{me.email || '없음'}</small></div>
              <button className="btn btn-ghost btn-sm" onClick={() => setOpen('email')}>변경</button>
            </div>
            <div className="set-row"><div className="grow"><b>아이디</b><small className="mono">{me.id}</small></div></div>
          </section>

          <section className="set-group" aria-label="위치 동의">
            <h2 className="sec-label">위치 동의</h2>
            <div className="set-row">
              <div className="grow"><b>위치 정보 사용</b><small>{denied ? '동의하지 않았어요 · 출발지를 직접 골라요' : app.consent ? '동의했어요 · 안내·공유가 끝나면 위치를 지워요' : '아직 고르지 않았어요'}</small></div>
              <button className="btn btn-ghost btn-sm" onClick={denied ? toggleConsent : () => setConfirm('consent')}>{denied ? '동의하기' : '동의 철회'}</button>
            </div>
            {confirm === 'consent' && (
              <div className="set-row" role="alertdialog" aria-label="위치 동의 끄기 확인">
                <div className="grow"><b>동의를 끄면 진행 중인 위치공유가 끝나요</b></div>
                <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>취소</button>
                <button className="btn btn-danger btn-sm" onClick={toggleConsent}>끄기</button>
              </div>
            )}
          </section>

          <section className="set-group" aria-label="위치공유·SOS 기록">
            <h2 className="sec-label">위치공유·SOS 기록</h2>
            {rec.status === 'loading' && <p className="set-row small muted">불러오는 중…</p>}
            {rec.status === 'error' && (
              <div className="set-row"><div className="grow small st-err">기록을 불러오지 못했어요</div><button className="btn btn-ghost btn-sm" onClick={loadRec}>다시 시도</button></div>
            )}
            {rec.status === 'done' && !items.length && <p className="set-row small muted">기록 없음 · 위치공유는 끝난 지 7일, SOS는 30일 뒤 자동으로 지워져요</p>}
            {items.slice(0, 30).map(it => (
              <div key={it.key} className="set-row">
                <Icon name={it.icon} size={18} /><div className="grow"><b>{it.title}</b><small>{it.sub}</small></div>
              </div>
            ))}
            {items.length > 0 && (confirm === 'records' ? (
              <div className="set-row" role="alertdialog" aria-label="기록 삭제 확인">
                <div className="grow"><b>끝난 기록을 모두 지울까요?</b><small>진행 중인 위치공유·SOS는 그대로예요</small></div>
                <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>취소</button>
                <button className="btn btn-danger btn-sm" onClick={delRec}>삭제</button>
              </div>
            ) : (
              <div className="set-row"><div className="grow small muted">위치공유는 끝난 지 7일, SOS는 30일 뒤 자동으로 지워져요</div>
                <button className="btn btn-ghost btn-sm" onClick={() => setConfirm('records')}>기록 삭제</button></div>
            ))}
          </section>

          <section className="set-group" aria-label="저장한 장소와 약관">
            <button className="set-row set-link" onClick={() => app.go('places')}>
              <Icon name="star" size={20} /><span className="grow"><b>저장한 장소</b><small>{app.home ? '집 · ' : ''}즐겨찾기 {app.favs.length}곳</small></span><Icon name="chevron-right" size={18} />
            </button>
            <button className="set-row set-link" onClick={() => setOpen('terms-service')}>
              <Icon name="info" size={20} /><span className="grow"><b>서비스 이용약관</b></span><Icon name="chevron-right" size={18} />
            </button>
            <button className="set-row set-link" onClick={() => setOpen('terms-privacy')}>
              <Icon name="info" size={20} /><span className="grow"><b>개인정보 수집·이용</b></span><Icon name="chevron-right" size={18} />
            </button>
          </section>

          {/* 회원 탈퇴: 실수로 누르지 않게 작은 글씨로. 누르면 확인 창(WithdrawSheet) */}
          <p className="center">
            <button type="button" className="link-btn danger-link" onClick={() => setOpen('withdraw')}>회원 탈퇴</button>
          </p>
        </div>
      </div>
      {open === 'avatar' && <AvatarSheet onClose={() => setOpen(null)} />}
      {(open === 'name' || open === 'nickname') && <EditSheet field={open} onClose={() => setOpen(null)} />}
      {open === 'email' && <EmailSheet onClose={() => setOpen(null)} />}
      {open === 'terms-service' && <TermsSheet kind="service" onClose={() => setOpen(null)} />}
      {open === 'terms-privacy' && <TermsSheet kind="privacy" onClose={() => setOpen(null)} />}
      {open === 'withdraw' && <WithdrawSheet onClose={() => setOpen(null)} />}
    </div>
  );
}

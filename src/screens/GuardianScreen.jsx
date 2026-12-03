// 보호자 관리 (UC-05 / FR-09): 등록·수정·삭제, 연락처 형식 검사, 이용 목적 동의. 문구는 구현설계서 7.5.10
// 위치 받기 체크: 보호자마다 체크 상자. 체크한 보호자만 일반 위치공유·SOS 긴급 공유를 받음 (서버에 저장, 다른 기기에서도 같음)
//   체크된 보호자가 없을 때 공유를 켜면 이 화면으로 옴(app.guardianPick) → 위쪽 안내와 [완료] → 원래 화면으로
import { useEffect, useState } from 'react';
import { useApp } from '../AppContext';
import { formatPhone } from '../lib/phone'; // 숫자만 입력해도 010-1234-5678 모양으로 바꿔줌
import { Field, TopBar, TabBar } from '../components/ui';
import Icon from '../components/Icon';

export default function GuardianScreen() {
  const app = useApp();
  const [form, setForm] = useState(null); // null 이면 목록, 아니면 등록·수정 폼
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(null);
  const [loadErr, setLoadErr] = useState(false);

  // 화면을 열 때 보호자 목록을 새로 받음 (진짜 서버면 서버에서). 실패하면 마지막으로 받은 목록을 보여 줌
  const reload = () => { setLoadErr(false); app.loadGuardians().catch(() => setLoadErr(true)); };
  useEffect(reload, []);

  // 새 보호자는 위치 받기가 체크된 상태로 시작 (등록 창에서 풀 수 있음)
  const openNew = () => { setForm({ name: '', phone: '', agree: false, receive: true }); setErrs({}); };
  const openEdit = g => { setForm({ ...g, phone: formatPhone(g.phone), agree: true, receive: g.receive !== false }); setErrs({}); };
  // 체크 상자를 누르면 바로 서버에 저장 (실패하면 알림, 목록은 그대로)
  const toggleReceive = (g, on) => app.setGuardianReceive(g, on).catch(x => app.showToast(x.message));
  const picking = !!app.guardianPick;
  const noReceiver = app.guardians.length > 0 && app.receivers.length === 0;
  const save = e => {
    e.preventDefault();
    const er = {};
    if (!form.name.trim() || form.name.trim().length > 20) er.name = '보호자 이름을 입력해 주세요 (20자 이내)';
    if (!/^01[016789]\d{7,8}$/.test(form.phone.replace(/\D/g, ''))) er.phone = '휴대전화 번호 형식이 아니에요 (예: 010-1234-5678)';
    if (!form.agree) er.agree = '보호자 동의 확인이 필요해요';
    setErrs(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    const data = { id: form.id, name: form.name.trim(), phone: form.phone, receive: form.receive };
    (form.id ? app.updateGuardian(data) : app.addGuardian(data))
      .then(() => { app.showToast(form.id ? '보호자 정보를 바꿨어요' : '보호자를 등록했어요'); setForm(null); })
      .catch(x => {
        // 수정하려던 보호자가 이미 없음(404) → 목록으로 돌아가 새로 고침
        if (x.status === 404) { app.showToast(x.message); setForm(null); reload(); return; }
        setErrs(x.code === 'GUARDIAN_DUPLICATED' ? { phone: x.message } : { form: x.message });
      })
      .finally(() => setBusy(false));
  };
  const del = g => app.removeGuardian(g.id)
    .then(() => { app.showToast(g.name + '님을 보호자에서 삭제했어요'); setConfirmDel(null); })
    .catch(x => { app.showToast(x.message); setConfirmDel(null); if (x.status === 404) reload(); });

  return (
    <div className="screen">
      <TopBar
        title={form ? (form.id ? '보호자 정보 수정' : '보호자 등록') : '보호자 관리'}
        sub="보호자 연락처는 위치공유와 SOS 알림에만 써요"
        onBack={form ? () => setForm(null) : null}
        right={!form && app.guardians.length > 0 && <button className="btn btn-primary btn-sm" onClick={openNew}><Icon name="plus" size={16} />등록</button>}
      />
      <div className="scroll pad">
        {form ? (
          <form className="stack" onSubmit={save} noValidate>
            <Field id="g-name" label="부를 이름" value={form.name} onChange={v => setForm(f => ({ ...f, name: v }))} placeholder="예: 친구" msg={errs.name} msgKind="err" />
            <Field id="g-phone" label="휴대폰 번호" type="tel" inputMode="numeric" autoComplete="tel" value={form.phone}
              onChange={v => setForm(f => ({ ...f, phone: formatPhone(v) }))} placeholder="010-0000-0000" msg={errs.phone} msgKind="err" />
            <label className="check" htmlFor="g-agree">
              <input id="g-agree" type="checkbox" checked={form.agree} onChange={e => setForm(f => ({ ...f, agree: e.target.checked }))} />
              <span>보호자에게 위치공유·SOS 연락 목적을 알리고 동의를 받았어요
                {errs.agree && <span className="field-msg err" style={{ display: 'block' }}>{errs.agree}</span>}</span>
            </label>
            <label className="check" htmlFor="g-receive">
              <input id="g-receive" type="checkbox" checked={form.receive} onChange={e => setForm(f => ({ ...f, receive: e.target.checked }))} />
              <span>위치 받기<span className="field-msg" style={{ display: 'block' }}>체크한 보호자만 위치공유와 SOS 때 위치를 받아요</span></span>
            </label>
            {errs.form && <p className="form-error" role="alert"><Icon name="alert" size={16} />{errs.form}</p>}
            <div className="btn-row">
              <button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>취소</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? '저장하는 중…' : '저장'}</button>
            </div>
          </form>
        ) : (
          <div className="stack">
            {/* 받을 보호자 고르기 (경로 비교·안내 중에 공유를 켰는데 체크된 보호자가 없을 때) */}
            {picking && (
              <div className="pick-banner" role="status">
                <b className="grow">위치를 받을 보호자를 골라 주세요</b>
                <button className="btn btn-primary btn-sm" onClick={app.finishGuardianPick}>완료</button>
              </div>
            )}
            {noReceiver && (
              <p className="banner banner-amber" role="status"><Icon name="alert" size={20} />
                <span className="grow"><b>SOS 때 위치를 받을 보호자가 없어요</b><small>위치를 받을 보호자를 체크해 주세요</small></span></p>
            )}
            {loadErr && (
              <div className="row" style={{ gap: 8, justifyContent: 'space-between' }}>
                <p className="form-error" role="alert"><Icon name="alert" size={16} />보호자 목록을 불러오지 못했어요</p>
                <button className="btn btn-secondary btn-sm" onClick={reload}>다시 시도</button>
              </div>
            )}
            {app.guardians.length === 0 ? (
              <div className="empty stack" style={{ alignItems: 'center' }}>
                <span>등록된 보호자가 없어요. 보호자를 등록하면 위치공유와 SOS 알림을 쓸 수 있어요</span>
                <button className="btn btn-primary btn-sm" onClick={openNew}><Icon name="plus" size={16} />보호자 등록</button>
              </div>
            ) : (
              <ul className="g-list">
                {app.guardians.map(g => (
                  <li key={g.id} className="g-item">
                    {/* 위치 받기 체크 상자 (누르기 쉽게 44px 영역) */}
                    <label className="g-check" htmlFor={'recv-' + g.id}>
                      <input id={'recv-' + g.id} type="checkbox" checked={g.receive !== false} onChange={e => toggleReceive(g, e.target.checked)}
                        aria-label={g.name + ' 위치 받기'} />
                    </label>
                    <span className="g-avatar" aria-hidden="true">{g.name.slice(0, 1)}</span>
                    <div className="grow"><b>{g.name}</b>
                      {confirmDel === g.id ? <small>{g.name} 보호자를 삭제할까요? 위치공유·SOS 대상에서 빠져요</small> : <small className="mono">{formatPhone(g.phone)}</small>}</div>
                    {confirmDel === g.id ? (
                      <>
                        <button className="btn btn-danger btn-sm" onClick={() => del(g)}>삭제</button>
                        <button className="btn btn-ghost btn-sm" onClick={() => setConfirmDel(null)}>취소</button>
                      </>
                    ) : (
                      <>
                        <button className="icon-btn" aria-label={g.name + ' 정보 수정'} onClick={() => openEdit(g)}><Icon name="edit" size={18} /></button>
                        <button className="icon-btn" aria-label={g.name + ' 삭제'} onClick={() => setConfirmDel(g.id)}><Icon name="trash" size={18} /></button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <div className="note-box">
              <b style={{ color: 'var(--text)' }}>보호자 정보 사용 범위</b>
              <ul className="dot-list">
                <li>체크한 보호자만 위치를 받아요 (일반 위치공유·SOS 모두)</li>
                <li>안내 중 위치공유 링크를 문자로 보낼 때</li>
                <li>SOS를 실행했을 때 긴급 위치공유</li>
                <li>내가 등록한 보호자 정보만 보고 고칠 수 있어요</li>
              </ul>
            </div>
          </div>
        )}
      </div>
      {/* 받을 보호자를 고르는 중에는 [완료]로만 돌아가게 아래 탭을 숨김 */}
      {!form && !picking && <TabBar current="guardians" />}
    </div>
  );
}

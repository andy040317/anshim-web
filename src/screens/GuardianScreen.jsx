// 보호자 관리 (UC-05 / FR-09): 등록·수정·삭제, 연락처 형식 검사, 이용 목적 동의. 문구는 구현설계서 7.5.10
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

  const openNew = () => { setForm({ name: '', phone: '', agree: false }); setErrs({}); };
  const openEdit = g => { setForm({ ...g, phone: formatPhone(g.phone), agree: true }); setErrs({}); };
  const save = e => {
    e.preventDefault();
    const er = {};
    if (!form.name.trim() || form.name.trim().length > 20) er.name = '보호자 이름 입력 필요 (20자 이내)';
    if (!/^01[016789]\d{7,8}$/.test(form.phone.replace(/\D/g, ''))) er.phone = '휴대전화 번호 형식이 아님 (예: 010-1234-5678)';
    if (!form.agree) er.agree = '보호자 동의 확인 필요';
    setErrs(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    const data = { id: form.id, name: form.name.trim(), phone: form.phone };
    (form.id ? app.updateGuardian(data) : app.addGuardian(data))
      .then(() => { app.showToast(form.id ? '보호자 정보 수정 완료' : '보호자 등록 완료'); setForm(null); })
      .catch(x => {
        // 수정하려던 보호자가 이미 없음(404) → 목록으로 돌아가 새로 고침
        if (x.status === 404) { app.showToast(x.message); setForm(null); reload(); return; }
        setErrs(x.code === 'GUARDIAN_DUPLICATED' ? { phone: x.message } : { form: x.message });
      })
      .finally(() => setBusy(false));
  };
  const del = g => app.removeGuardian(g.id)
    .then(() => { app.showToast(g.name + '님 보호자 삭제 완료'); setConfirmDel(null); })
    .catch(x => { app.showToast(x.message); setConfirmDel(null); if (x.status === 404) reload(); });

  return (
    <div className="screen">
      <TopBar
        title={form ? (form.id ? '보호자 정보 수정' : '보호자 등록') : '보호자 관리'}
        sub="보호자 연락처는 위치공유와 SOS 알림에만 사용"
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
              <span>보호자에게 위치공유·SOS 연락 목적을 알리고 동의를 받음
                {errs.agree && <span className="field-msg err" style={{ display: 'block' }}>{errs.agree}</span>}</span>
            </label>
            {errs.form && <p className="form-error" role="alert"><Icon name="alert" size={16} />{errs.form}</p>}
            <div className="btn-row">
              <button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>취소</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? '저장하는 중…' : '저장'}</button>
            </div>
          </form>
        ) : (
          <div className="stack">
            {loadErr && (
              <div className="row" style={{ gap: 8, justifyContent: 'space-between' }}>
                <p className="form-error" role="alert"><Icon name="alert" size={16} />보호자 목록을 불러오지 못함</p>
                <button className="btn btn-secondary btn-sm" onClick={reload}>다시 시도</button>
              </div>
            )}
            {app.guardians.length === 0 ? (
              <div className="empty stack" style={{ alignItems: 'center' }}>
                <span>등록된 보호자 없음. 보호자를 등록하면 위치공유와 SOS 알림 가능</span>
                <button className="btn btn-primary btn-sm" onClick={openNew}><Icon name="plus" size={16} />보호자 등록</button>
              </div>
            ) : (
              <ul className="g-list">
                {app.guardians.map(g => (
                  <li key={g.id} className="g-item">
                    <span className="g-avatar" aria-hidden="true">{g.name.slice(0, 1)}</span>
                    <div className="grow"><b>{g.name}</b>
                      {confirmDel === g.id ? <small>{g.name} 보호자 삭제? 이후 위치공유·SOS 대상에서 빠짐</small> : <small className="mono">{formatPhone(g.phone)}</small>}</div>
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
                <li>안내 중 위치공유 링크를 문자로 보낼 때</li>
                <li>SOS를 실행했을 때 긴급 위치공유</li>
                <li>내가 등록한 보호자 정보만 조회·수정 가능</li>
              </ul>
            </div>
          </div>
        )}
      </div>
      {!form && <TabBar current="guardians" />}
    </div>
  );
}

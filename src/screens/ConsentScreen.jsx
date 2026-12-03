// 위치 동의 화면 (FR-02): 목적 안내 → 동의 / 거부(출발지 직접 입력). 문구는 구현설계서 7.5.4
import { useState } from 'react';
import { useApp } from '../AppContext';
import Icon from '../components/Icon';

const PURPOSES = [
  ['map', '경로 안내 중 현재 위치 표시'],
  ['users', '보호자 위치공유'],
  ['alert', 'SOS 때 위치 확인'],
];

export default function ConsentScreen() {
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const decide = ok => { setBusy(true); app.decideConsent(ok).catch(() => setBusy(false)); };
  return (
    <div className="screen plain">
      <div className="scroll pad">
        <div className="stack" style={{ gap: 22 }}>
          <div className="brand-mark"><Icon name="pin" size={26} /></div>
          <div className="stack" style={{ gap: 8 }}>
            <h1 style={{ fontSize: 24, fontWeight: 700 }}>위치 정보 사용 동의</h1>
            <p className="muted">{app.me ? app.me.name + '님의 ' : ''}현재 위치는 아래 목적에만 써요</p>
          </div>
          <ul className="consent-list">
            {PURPOSES.map(([ic, t]) => (
              <li key={t} className="consent-item"><span className="ic"><Icon name={ic} size={18} /></span><span style={{ paddingTop: 7 }}>{t}</span></li>
            ))}
          </ul>
          <ul className="dot-list small muted">
            <li>공유가 끝나면 위치를 지워요</li>
            <li>거부해도 출발지를 직접 입력해 경로를 볼 수 있어요</li>
          </ul>
          <div className="stack" style={{ gap: 10 }}>
            <button className="btn btn-primary" disabled={busy} onClick={() => decide(true)}>동의</button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => decide(false)}>거부</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// 약관 보기 시트: 회원가입 화면에서 '서비스 이용약관 보기', '개인정보 수집·이용 보기'를 누르면 열림
// 약관 글은 src/lib/terms.js 에서 고쳐요 (지금은 뼈대만 있음)
import { Sheet } from '../components/ui';
import { TERMS } from '../lib/terms';

export default function TermsSheet({ kind, onClose }) {
  const t = TERMS[kind];
  return (
    <Sheet label={t.title} onClose={onClose}>
      <h2>{t.title}</h2>
      {t.version && <p className="terms-meta">{t.version}</p>}
      {t.sections.map(s => (
        <section key={s.title} className="terms-sec">
          <h3>{s.title}</h3>
          <p className={s.body ? '' : 'todo'}>{s.body || '내용을 준비하고 있어요'}</p>
        </section>
      ))}
      <button type="button" className="btn btn-primary" onClick={onClose}>확인</button>
    </Sheet>
  );
}

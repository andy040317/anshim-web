// 보호자에게 위치 링크 보내기 버튼 묶음 (위치공유 시트 SCR-11, SOS 화면 SCR-13 이 함께 씀, 구현설계서 7.5.11·7.5.13)
// 버튼 셋이 모두 '보호자에게 링크 보내기'라서, 가장 많이 쓸 방법 하나만 크게 두고 나머지는 작게 둠
//   폰: '문자로 보내기'(큰 버튼) + '카카오톡 등 다른 앱'·'복사'(작은 버튼)
//   PC: 문자 앱이 없어서 '보낼 내용 복사'가 큰 버튼. '다른 앱'은 브라우저가 공유 창을 지원할 때만 보임
//   복사는 안내 문구와 링크를 함께 복사 (링크만 받으면 보호자가 무슨 링크인지 모를 수 있어서)
import { useApp } from '../AppContext';
import Icon from './Icon';
import { isPhone, smsHref, canWebShare, webShare } from '../lib/shareSend';

// send: shareMessage() 결과 { link, intro, msg }
// phones: 문자 앱에 채울 보호자 번호 (1명이면 번호까지 채우고, 여러 명이면 번호 없이 엶 → lib/shareSend.js smsHref)
// title: 공유 창 제목
// sos: SOS 화면(어두운 빨간 화면)에 맞는 버튼 색
export default function SendLinkButtons({ send, phones, title, sos = false }) {
  const app = useApp();
  const phone = isPhone();

  // 문자로 보내기: 문자 앱에 내용만 채워서 엶. 전송은 사용자가 직접 (앱은 실제 발송 여부를 알 수 없음)
  const openSms = () => { window.location.href = smsHref(phones, send.msg); };
  // 카카오톡 등 다른 앱: 폰의 공유 창. 사용자가 창을 닫은 건 실패로 보지 않음
  const openShare = () => webShare({ title, text: send.intro, url: send.link })
    .then(ok => { if (!ok) app.showToast('공유 창을 열 수 없어요. 복사해서 보내 주세요'); });
  // 복사: 안내 문구 + 링크. 클립보드가 막혀 있으면 아래 미리보기를 길게 눌러 복사하도록 안내
  const copy = () => {
    const fail = () => app.showToast('복사하지 못했어요. 아래 내용을 길게 눌러 직접 복사해 주세요');
    try { navigator.clipboard.writeText(send.msg).then(() => app.showToast('링크와 안내 문구를 복사했어요'), fail); } catch (e) { fail(); }
  };

  // 큰 버튼 1개 + 작은 버튼 (SOS 화면은 SOS 전용 색)
  const big = 'btn ' + (sos ? 'btn-light' : 'btn-primary');
  const small = 'btn btn-sm ' + (sos ? 'btn-line' : 'btn-secondary');
  return (
    <div className="send-link">
      {phone
        ? <button type="button" className={big} onClick={openSms}><Icon name="message" size={18} />문자로 보내기</button>
        : <button type="button" className={big} onClick={copy}><Icon name="copy" size={18} />보낼 내용 복사</button>}
      {(canWebShare() || phone) && (
        <div className="btn-row">
          {canWebShare() && <button type="button" className={small} onClick={openShare}><Icon name="users" size={16} />카카오톡 등 다른 앱</button>}
          {phone && <button type="button" className={small} onClick={copy}><Icon name="copy" size={16} />복사</button>}
        </div>
      )}
      {/* 보낼 내용 미리보기 (링크 포함). 복사가 안 될 때 길게 눌러 직접 복사할 수 있게 글자 선택 허용 */}
      <div className="send-preview">
        <span className="small muted">보낼 내용</span>
        <p className={sos ? 'sos' : ''}>{send.msg}</p>
      </div>
    </div>
  );
}

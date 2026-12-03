// 프로필 사진 바꾸기 (설계 결정): 사진 고르기 → 원형 틀 안에서 끌어 옮기고 두 손가락으로 확대·축소 → 저장
// 자르기 화면은 react-easy-crop 라이브러리 (원형 틀은 고정, 사진이 움직임)
// 저장할 때 틀 안 부분을 512×512 JPEG 로 만들어 서버(DB)에 보냄 → 화면에서 선명하게 보임
import { useCallback, useRef, useState } from 'react';
import Cropper from 'react-easy-crop';
import { useApp } from '../AppContext';
import { Sheet } from '../components/ui';
import Icon from '../components/Icon';

const OUT_SIZE = 512;            // 저장 크기 (가로·세로 px)
const MAX_BYTES = 280_000;       // 서버 한도(300KB)보다 조금 작게
const MAX_FILE = 20 * 1024 * 1024; // 고를 수 있는 사진 파일 크기 (20MB)

// 사진 파일 → 화면에 띄울 수 있는 주소 (브라우저 안에서만 쓰는 임시 주소)
const fileUrl = f => URL.createObjectURL(f);

// 틀 안 부분(area, 원본 사진 px 기준)을 512×512 JPEG data URL 로. 너무 크면 화질을 낮춰 다시
function cropToDataUrl(src, area) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = OUT_SIZE;
      canvas.height = OUT_SIZE;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#FFFFFF'; // 투명한 PNG 를 JPEG 로 바꿀 때 검게 되지 않게
      ctx.fillRect(0, 0, OUT_SIZE, OUT_SIZE);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, area.x, area.y, area.width, area.height, 0, 0, OUT_SIZE, OUT_SIZE);
      for (const q of [0.86, 0.75, 0.6, 0.45]) {
        const url = canvas.toDataURL('image/jpeg', q);
        if (url.length * 0.75 <= MAX_BYTES) { resolve(url); return; } // base64 는 원래 크기의 약 4/3
      }
      reject({ message: '사진이 너무 커요. 다른 사진을 골라 주세요' });
    };
    img.onerror = () => reject({ message: '사진을 열 수 없어요. 다른 사진을 골라 주세요' });
    img.src = src;
  });
}

export default function AvatarSheet({ onClose }) {
  const app = useApp();
  const inputRef = useRef(null);
  const [src, setSrc] = useState(null);           // 고른 사진
  const [crop, setCrop] = useState({ x: 0, y: 0 }); // 사진 위치
  const [zoom, setZoom] = useState(1);            // 확대 배율 (1~4)
  const [area, setArea] = useState(null);         // 틀 안 부분 (원본 px)
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const pickFile = e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = ''; // 같은 사진을 다시 골라도 동작하게
    if (!f) return;
    if (!/^image\//.test(f.type)) { setErr('사진 파일을 골라 주세요'); return; }
    if (f.size > MAX_FILE) { setErr('20MB 이하 사진을 골라 주세요'); return; }
    setErr(''); setZoom(1); setCrop({ x: 0, y: 0 });
    setSrc(fileUrl(f));
  };
  const onCropComplete = useCallback((_, px) => setArea(px), []);
  const save = () => {
    if (!src || !area) return;
    setBusy(true); setErr('');
    cropToDataUrl(src, area)
      .then(url => app.setAvatar(url))
      .then(() => { app.showToast('프로필 사진을 저장했어요'); onClose(); })
      .catch(e => setErr(e.message))
      .finally(() => setBusy(false));
  };

  return (
    <Sheet label="프로필 사진" onClose={busy ? undefined : onClose}>
      <h2>프로필 사진</h2>
      <input ref={inputRef} type="file" accept="image/*" className="sr-only" onChange={pickFile} />
      {src ? (
        <>
          {/* 원형 틀은 고정. 사진을 끌어 옮기고, 두 손가락(또는 아래 막대)으로 확대·축소 */}
          <div className="crop-box">
            <Cropper image={src} crop={crop} zoom={zoom} minZoom={1} maxZoom={4} aspect={1} cropShape="round" showGrid={false}
              onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={onCropComplete} />
          </div>
          <label className="zoom-row" htmlFor="avatar-zoom">
            <Icon name="search" size={16} /><span className="sr-only">확대</span>
            <input id="avatar-zoom" type="range" min={1} max={4} step={0.01} value={zoom} onChange={e => setZoom(Number(e.target.value))} />
          </label>
          <p className="small muted center">사진을 끌어 옮기고 두 손가락으로 확대·축소해 틀에 맞춰 주세요</p>
        </>
      ) : (
        <button type="button" className="crop-empty" onClick={() => inputRef.current.click()}>
          <Icon name="camera" size={32} /><span>사진 고르기</span>
        </button>
      )}
      {err && <p className="form-error" role="alert"><Icon name="alert" size={16} />{err}</p>}
      <div className="btn-row">
        {src && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => inputRef.current.click()}>다른 사진</button>}
        <button type="button" className="btn btn-primary" disabled={!src || !area || busy} onClick={save}>{busy ? '저장하는 중…' : '저장'}</button>
      </div>
      <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>닫기</button>
    </Sheet>
  );
}

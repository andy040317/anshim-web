// 지도에서 누른 지점(또는 저장한 장소·검색 결과)을 출발지/도착지로 고르는 위치 시트 (카카오 좌표→주소 변환 사용)
// 지도에는 그 자리에 빨간 깃발이 꽂히고(MainScreen 의 pick), 시트를 닫으면 깃발도 사라짐
// 시트가 떠 있어도 지도를 다시 누를 수 있음 (dim={false}) → 깃발이 그곳으로 옮겨지고 주소도 새로 찾음
// ☆ 버튼: "집으로 저장" 또는 "즐겨찾기에 저장"(이름 붙이기). 이미 저장한 장소면 ★ 와 "수정"(이름 바꾸기)
import { useEffect, useState } from 'react';
import { useApp } from '../AppContext';
import { Sheet, Field } from '../components/ui';
import Icon from '../components/Icon';
import { loadKakaoMap } from '../lib/loadKakaoMap';
import { inDaegu } from '../lib/geo';

// 같은 좌표인지 (저장한 장소인지 찾을 때)
const samePos = (a, b) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;

// 지도에 찍히는 표시와 같은 모양: 출발 = 흰 테두리 파란 점, 도착 = 빨간 핀
const StartMark = () => <span className="pg-mk-start" aria-hidden="true" />;
const DestMark = () => (
  <svg className="pg-mk-dest" width="14" height="19" viewBox="-2 -2 34 44" aria-hidden="true">
    <path d="M15 0C6.7 0 0 6.6 0 14.8 0 25.6 15 40 15 40S30 25.6 30 14.8C30 6.6 23.3 0 15 0z" fill="#E5383B" stroke="#FFFFFF" strokeWidth="3" />
    <circle cx="15" cy="14.5" r="5.5" fill="#FFFFFF" />
  </svg>
);

export default function PickSheet() {
  const app = useApp();
  const p = app.pickPoint;
  const given = p && p.place && p.place.addr ? p.place : null; // 저장한 장소·검색 결과처럼 이름·주소를 이미 아는 경우
  const [addr, setAddr] = useState(null); // null = 찾는 중, '' = 주소 없음
  const [mode, setMode] = useState(null); // ☆ 메뉴: null | 'menu'(집·즐겨찾기 고르기) | 'fav'(즐겨찾기 이름) | 'rename'(이름 바꾸기)
  const [nameIn, setNameIn] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!p) return;
    setMode(null); setErr('');
    if (given) { setAddr(given.addr); return; } // 주소를 이미 알면 다시 찾지 않음
    let alive = true;
    setAddr(null);
    loadKakaoMap()
      .then(kakao => {
        const geocoder = new kakao.maps.services.Geocoder();
        // 주의: 카카오 주소 변환은 (경도, 위도) 순서
        geocoder.coord2Address(p.lng, p.lat, (res, status) => {
          if (!alive) return;
          if (status === kakao.maps.services.Status.OK && res[0]) {
            const r = res[0];
            setAddr((r.road_address && r.road_address.address_name) || r.address.address_name);
            app.pushLog('EXT', '카카오 좌표→주소 변환', 200, '누른 지점 주소');
          } else setAddr('');
        });
      })
      .catch(() => { if (alive) setAddr(''); });
    return () => { alive = false; };
  }, [p && p.lat, p && p.lng]);

  if (!p) return null;
  const close = () => app.setSheet(null);
  const inside = inDaegu(p);
  const coord = p.lat.toFixed(5) + ', ' + p.lng.toFixed(5);
  const saved = app.places.find(x => samePos(x, p)) || null; // 이미 저장한 장소인지
  const title = saved ? saved.name : given ? given.name : addr;
  const place = { lat: p.lat, lng: p.lng, name: title || '지도에서 고른 위치', addr: addr || coord };

  // 저장: 집은 이름 '집'으로 바로, 즐겨찾기는 이름을 붙여서
  const save = (kind, name) => {
    setBusy(true); setErr('');
    app.savePlace({ kind, name, addr: place.addr, lat: p.lat, lng: p.lng })
      .then(() => { setMode(null); app.showToast(kind === 'home' ? '집으로 저장했어요' : '즐겨찾기에 저장했어요'); })
      .catch(e => setErr(e.message))
      .finally(() => setBusy(false));
  };
  const rename = () => {
    setBusy(true); setErr('');
    app.renamePlace(saved.id, nameIn.trim())
      .then(() => { setMode(null); app.showToast('이름을 바꿨어요'); })
      .catch(e => setErr(e.message))
      .finally(() => setBusy(false));
  };
  const nameOk = nameIn.trim().length >= 1 && nameIn.trim().length <= 30;

  return (
    <Sheet label="지도에서 고른 위치" onClose={close} dim={false}>
      <div className="pick-head">
        <span className={'big-ic ' + (saved ? (saved.kind === 'home' ? 'home' : 'fav') : 'danger')}>
          <Icon name={saved ? (saved.kind === 'home' ? 'home' : 'star') : 'flag'} size={24} />
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          {/* 주소가 없으면 좌표로 표시 (좌표로 선택은 가능, 구현설계서 7.5.6) */}
          <h2>{title === null ? '주소를 찾는 중…' : title || '주소 없음 · 위도 ' + p.lat.toFixed(5) + ', 경도 ' + p.lng.toFixed(5)}</h2>
          {(saved || given) ? <p className="small muted">{place.addr}</p> : addr && <p className="small muted mono">{coord}</p>}
        </div>
        {saved ? (
          <button className="btn btn-ghost btn-sm" onClick={() => { setNameIn(saved.name); setMode(mode === 'rename' ? null : 'rename'); }}>수정</button>
        ) : (
          <button className="icon-btn star-btn" aria-label="장소 저장" aria-expanded={mode ? 'true' : 'false'} disabled={!inside}
            onClick={() => setMode(mode ? null : 'menu')}><Icon name="star" size={24} /></button>
        )}
      </div>
      {mode === 'menu' && (
        <div className="btn-row">
          <button className="btn btn-secondary" disabled={busy} onClick={() => save('home', '집')}><Icon name="home" size={18} />{app.home ? '집 위치 바꾸기' : '집으로 저장'}</button>
          <button className="btn btn-secondary" disabled={busy || app.favs.length >= 30}
            onClick={() => { setNameIn((given && given.name) || addr || ''); setMode('fav'); }}><Icon name="star" size={18} />즐겨찾기에 저장</button>
        </div>
      )}
      {(mode === 'fav' || mode === 'rename') && (
        <form className="stack" onSubmit={e => { e.preventDefault(); if (nameOk) (mode === 'fav' ? save('fav', nameIn) : rename()); }}>
          <Field id="place-name" label={mode === 'fav' ? '즐겨찾기 이름' : '장소 이름'} value={nameIn} onChange={setNameIn} maxLength={30} placeholder="예: 회사, 학교" />
          <div className="btn-row">
            <button type="button" className="btn btn-ghost" onClick={() => setMode(null)}>취소</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !nameOk}>{busy ? '저장하는 중…' : '저장'}</button>
          </div>
        </form>
      )}
      {mode === 'menu' && app.favs.length >= 30 && <p className="small muted">즐겨찾기는 30곳까지 저장할 수 있어요</p>}
      {err && <p className="form-error" role="alert"><Icon name="alert" size={16} />{err}</p>}
      {!inside && <p className="form-error" role="alert"><Icon name="alert" size={16} />서비스 지역(대구) 밖이에요. 대구 안에서 골라 주세요</p>}
      {/* 출발지로·도착지로: 두 버튼을 같은 무게로, 지도 표시와 같은 색(출발 파랑·도착 빨강)으로 구분 */}
      <div className="pick-go">
        <button className="pg-btn pg-start" disabled={!inside} onClick={() => app.choosePlace('start', place)}><StartMark />출발지로</button>
        <button className="pg-btn pg-dest" disabled={!inside} onClick={() => app.choosePlace('dest', place)}><DestMark />도착지로</button>
      </div>
      <button className="btn btn-ghost" onClick={close}>닫기</button>
    </Sheet>
  );
}

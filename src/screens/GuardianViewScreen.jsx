// 보호자 조회 화면 시연용 (UIR-GR-01 / FR-11): 앱 안에서 보호자 시점을 미리 보는 화면 (서버 없는 시연·구조 패널)
// 진짜 보호자 링크(/s/{token})는 GuardianLinkPage 가 서버에서 받아 그림
// 정상 / 수신 지연 / 만료·종료(차단) 상태를 구분해서 보여줌
// 지도를 크게 두고 정보는 올렸다 내렸다 하는 시트(DragSheet)에 넣음. 손으로 지도를 옮기면 따라가기를 멈추고 "현재 위치로" 버튼
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../AppContext';
import Icon from '../components/Icon';
import KakaoMap from '../components/KakaoMap';
import { SosAlert, DragSheet, RecenterButton } from '../components/ui';
import { pointAlong, fmtClock, fmtDist } from '../lib/geo';
import { COLORS, WALK_MPS, SHARE_DELAY_SEC } from '../config';

export default function GuardianViewScreen() {
  const app = useApp();
  const s = app.share;
  const active = !!s && s.status === 'active';
  const name = app.me ? app.me.name : '사용자';
  const g = app.guide;
  const pos = active ? s.last.pos : null;
  // 진짜 보호자 링크(GuardianLinkPage)와 같게: 공유가 SOS 로 바뀌면 화면 전체 경고 창을 한 번 띄움
  const sosNow = active && s.type === 'sos';
  const [sosAlert, setSosAlert] = useState(false);
  const [paused, setPaused] = useState(false); // 손으로 지도를 옮겨 따라가기를 멈춤
  useEffect(() => { if (sosNow) setSosAlert(true); }, [sosNow]);
  const view = useMemo(() => {
    const pts = [pos, g && !g.arrived ? g.dest : null].filter(Boolean);
    return pts.length ? { type: pts.length > 1 ? 'fit' : 'center', pts, p: pts[0], level: 4, pad: { top: 40, bottom: 200, left: 40, right: 40 }, key: 'gv' } : null;
  }, [active]);

  // 보호자 화면은 5초마다 서버에 최신 위치를 물어봄
  useEffect(() => {
    app.call('GET', '/shares/{token}', () => true, { delay: 150, note: active ? '보호자 화면 열기' : '닫힌 링크 → 차단' }).catch(() => {});
    if (!active) return;
    const t = setInterval(() => app.call('GET', '/shares/{token}', () => true, { delay: 150, note: '보호자 화면 갱신 (5초 주기)' }).catch(() => {}), 5000);
    return () => clearInterval(t);
  }, [active]);

  const banner = (
    <div className="gv-banner">
      <span>보호자 시점 · 문자로 받은 링크를 연 화면</span>
      <button onClick={() => app.setViewAs('user')}>사용자 화면으로</button>
    </div>
  );

  if (!active) {
    // 서버 410 응답의 상태·종료 사유와 같은 문구 (구현설계서 7.5.12)
    const why = !s ? '잘못된 링크예요. 링크 주소를 확인해 주세요'
      : s.status === 'expired' ? '공유 시간(60분)이 지나 링크가 만료됐어요'
      : s.reason === 'arrived' ? '목적지에 도착해 공유가 끝났어요'
      : s.reason === 'sos' ? (s.type === 'sos' ? '긴급 상황이 끝나 공유도 끝났어요' : '긴급(SOS) 공유로 바뀌어 이 링크는 닫혔어요')
      : '사용자가 공유를 끝냈어요';
    return (
      <div className="screen">
        {banner}
        <div className="state-msg" style={{ flex: 1, justifyContent: 'center' }}>
          <span className="big-ic amber"><Icon name="lock" size={26} /></span>
          <b>{s && s.status === 'expired' ? '만료된 링크' : '닫힌 링크'}</b>
          <span>{why}</span>
        </div>
      </div>
    );
  }

  const now = app.clock();
  const lagSec = Math.max(0, Math.round((now - s.last.at) / 1000));
  const delayed = lagSec > SHARE_DELAY_SEC; // 마지막 수신 후 30초 넘게 소식이 없으면 지연 (구현설계서 7.5.12)
  let ahead = null, remain = null;
  if (g && !g.arrived) {
    const p = pointAlong(g.route.pts, g.d);
    ahead = [{ lat: p.lat, lng: p.lng }, ...g.route.pts.slice(p.seg + 1)];
    remain = g.total - g.d;
  }

  return (
    <div className="screen">
      {banner}
      {s.type === 'sos' && <div className="gl-sos" role="alert"><Icon name="alert" size={18} />긴급(SOS) 상황 공유 중</div>}
      <div className="gv-head">
        <div><h1>{name}님의 위치</h1><p>{g && !g.arrived ? g.dest.name + '(으)로 이동 중' : '현재 위치'}</p></div>
        {s.type === 'sos' ? <span className="chip chip-danger">긴급 SOS</span> : <span className="chip chip-accent">귀가 중</span>}
      </div>
      <div className="map-area">
        {/* layers: 메인 화면 시트에서 켜 둔 시설 종류를 그대로 따라감 (기본 6종 전부: 사용자 화면과 같게)
            C에서 보호자 링크 페이지를 따로 만들면 사용자 설정을 알 수 없으니 기본 6종을 보여 줄 예정 */}
        <KakaoMap view={view} routes={ahead ? [{ pts: ahead, color: COLORS.safe, width: 6, opacity: 0.85 }] : []}
          user={pos} userStale={delayed} dest={g && !g.arrived ? g.dest : null} layers={app.layers} facVersion={app.facVersion}
          follow={!paused} followPad={{ bottom: 160 }} onUserMove={() => setPaused(true)} mapType={app.mapType} label={name + '님의 마지막 위치 지도'} />
        <DragSheet label="위치 수신 정보"
          above={paused && <div className="map-tools"><RecenterButton onClick={() => setPaused(false)} /></div>}
          peek={
            // 접혀 있어도 보이는 것: 경고(SOS·수신 지연) + 마지막 수신 시각
            <div className="gv-peek">
              {s.type === 'sos' && (
                <div className="banner banner-danger" role="alert">
                  <Icon name="alert" size={22} />
                  <div className="grow"><b>{name}님 SOS 실행</b><small>연락이 닿지 않으면 112 신고 · 신고 번호: 112</small></div>
                </div>
              )}
              {delayed && (
                <div className="banner banner-amber" role="status">
                  <Icon name="clock" size={22} />
                  <div className="grow"><b>위치가 늦게 오고 있어요 · 마지막 위치 {fmtClock(s.last.at, true)}</b><small>링크는 아직 열려 있어요</small></div>
                </div>
              )}
              <p className="gv-line"><b>마지막 수신 {fmtClock(s.last.at, true)}</b><span>{lagSec}초 전</span></p>
            </div>
          }>
          <div className="stat-grid two">
            <div className="stat"><span>마지막 수신</span><b>{fmtClock(s.last.at, true)}</b><small>{lagSec}초 전</small></div>
            <div className="stat">
              <span>{remain !== null ? '도착 예정' : s.expiresAt ? '링크 만료' : '공유'}</span>
              <b>{remain !== null ? fmtClock(now + (remain / WALK_MPS) * 1000) : s.expiresAt ? fmtClock(s.expiresAt) : '종료 시까지 공유'}</b>
              <small>{remain !== null ? '남은 거리 ' + fmtDist(remain) : '그 전에 끝날 수 있어요'}</small>
            </div>
          </div>
          <p className="small muted">로그인 없이 링크로 여는 화면 · {name}님이 도착하거나 공유를 끝내면 바로 닫혀요{s.expiresAt ? ' (만료 ' + fmtClock(s.expiresAt) + ')' : ''}</p>
        </DragSheet>
      </div>
      {sosNow && sosAlert && <SosAlert name={name} onClose={() => setSosAlert(false)} />}
    </div>
  );
}

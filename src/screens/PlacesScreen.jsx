// 저장한 장소 (설계 결정): 집 1곳 + 즐겨찾기 최대 30곳의 이름 수정·삭제·순서 변경
// 저장은 지도 위치 시트의 ☆ 버튼에서 함 (PickSheet). 장소를 누르면 지도에서 위치를 보여줌
import { useState } from 'react';
import { useApp } from '../AppContext';
import { TopBar, Field } from '../components/ui';
import Icon from '../components/Icon';

export default function PlacesScreen() {
  const app = useApp();
  const [edit, setEdit] = useState(null);   // 이름을 고치는 장소 { id, name }
  const [del, setDel] = useState(null);     // 삭제 확인 중인 장소 id
  const [busy, setBusy] = useState(false);
  const list = [app.home, ...app.favs].filter(Boolean);

  const rename = e => {
    e.preventDefault();
    const name = edit.name.trim();
    if (!name) return;
    setBusy(true);
    app.renamePlace(edit.id, name)
      .then(() => { setEdit(null); app.showToast('이름을 바꿨어요'); })
      .catch(x => app.showToast(x.message))
      .finally(() => setBusy(false));
  };
  const remove = p => app.removePlace(p.id)
    .then(() => { setDel(null); app.showToast(p.name + '을(를) 삭제했어요'); })
    .catch(x => app.showToast(x.message));
  // 즐겨찾기 한 칸 위·아래로 (집은 늘 맨 위)
  const move = (i, d) => {
    const ids = app.favs.map(f => f.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    app.reorderPlaces(ids).catch(x => app.showToast(x.message));
  };

  return (
    <div className="screen">
      <TopBar title="저장한 장소" sub={'집 ' + (app.home ? 1 : 0) + '곳 · 즐겨찾기 ' + app.favs.length + '/30곳'} onBack={() => app.go('myinfo')} />
      <div className="scroll pad">
        <div className="stack">
          {!list.length && (
            <div className="empty stack" style={{ alignItems: 'center' }}>
              <span>저장한 장소가 없어요. 지도에서 장소를 고른 뒤 ☆ 버튼으로 저장해 주세요</span>
              <button className="btn btn-primary btn-sm" onClick={() => app.go('main')}><Icon name="map" size={16} />지도로 가기</button>
            </div>
          )}
          <ul className="g-list">
            {list.map(p => {
              const favIndex = app.favs.findIndex(f => f.id === p.id);
              return (
                <li key={p.id} className="g-item place-item">
                  <button className={'pic ' + (p.kind === 'home' ? 'pic-home' : 'pic-fav')} aria-label={p.name + ' 지도에서 보기'} onClick={() => app.showPlace(p)}>
                    <Icon name={p.kind === 'home' ? 'home' : 'star'} size={18} />
                  </button>
                  {edit && edit.id === p.id ? (
                    <form className="grow row" onSubmit={rename}>
                      <Field id={'rename-' + p.id} label="이름" value={edit.name} onChange={v => setEdit(x => ({ ...x, name: v }))} maxLength={30} />
                      <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !edit.name.trim()}>저장</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(null)}>취소</button>
                    </form>
                  ) : del === p.id ? (
                    <>
                      <div className="grow"><b>{p.name}을(를) 삭제할까요?</b></div>
                      <button className="btn btn-danger btn-sm" onClick={() => remove(p)}>삭제</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => setDel(null)}>취소</button>
                    </>
                  ) : (
                    <>
                      <button className="grow place-text" onClick={() => app.showPlace(p)}><b>{p.name}</b><small>{p.addr}</small></button>
                      {p.kind === 'fav' && (
                        <span className="order-btns">
                          <button className="icon-btn sm" aria-label={p.name + ' 위로'} disabled={favIndex === 0} onClick={() => move(favIndex, -1)}><Icon name="chevron-up" size={18} /></button>
                          <button className="icon-btn sm" aria-label={p.name + ' 아래로'} disabled={favIndex === app.favs.length - 1} onClick={() => move(favIndex, 1)}><Icon name="chevron-down" size={18} /></button>
                        </span>
                      )}
                      <button className="icon-btn" aria-label={p.name + ' 이름 수정'} onClick={() => setEdit({ id: p.id, name: p.name })}><Icon name="edit" size={18} /></button>
                      <button className="icon-btn" aria-label={p.name + ' 삭제'} onClick={() => setDel(p.id)}><Icon name="trash" size={18} /></button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="small muted">지도에서 장소를 고른 뒤 ☆ 버튼으로 집이나 즐겨찾기에 저장해요. 탈퇴하면 함께 삭제돼요</p>
        </div>
      </div>
    </div>
  );
}

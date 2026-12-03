"""S4 위치공유 규칙 (구현설계서 3.8.8)
일반 공유는 위치 동의가 있어야 하고(없으면 403 CONSENT_REQUIRED), 보호자는 최대 20명. 링크는 일반 60분, SOS 는 만료 없음
만료는 타이머 없이 위치 전송·링크 조회 시점에 판단. 끝나거나 만료되면 상태·종료 시각을 남기고 위치·목적지·경로를 비움
"""
from datetime import timedelta

from sqlalchemy.orm import Session

from ..core.config import SHARE_EXPIRE_MIN
from ..core.errors import AppError
from ..core.security import hash_token, new_share_token
from ..models import Guardian, Share, User, as_utc, now_utc, to_ms
from ..repositories import share_repo
from ..schemas import LastPos, LocationIn, PublicDest, PublicShareOut, ShareIn, ShareOut
from . import guardian_service

GONE_MSG = {"arrived": "목적지에 도착해 공유가 끝났어요", "user": "사용자가 공유를 끝냈어요",
            "sos": "긴급(SOS) 공유로 바뀌어 이 링크는 닫혔어요"}


# ── 응답 모양 ──
def last_pos(s: Share) -> LastPos | None:
    if s.last_lat is None:
        return None
    return LastPos(lat=s.last_lat, lng=s.last_lng, accuracy=s.last_accuracy, at=to_ms(s.last_at))


def share_out(s: Share, token: str | None = None) -> ShareOut:
    return ShareOut(id=s.id, token=token, type=s.type, guardian_ids=[g.id for g in s.guardians],
                    started_at=to_ms(s.started_at), expires_at=to_ms(s.expires_at),
                    status=s.status, reason=s.reason, last=last_pos(s))


def gone(s: Share) -> AppError:
    """끝난 공유 → 410 SHARE_GONE. 위치는 주지 않고 상태·종료 사유·종류만 (만료는 status=expired, reason 없음)
    긴급 공유(일반 공유가 SOS 로 바뀐 것 포함)가 상황 종료로 닫혔으면 'SOS 로 바뀜'이 아니라 '긴급 상황 종료' 문구"""
    msg = GONE_MSG.get(s.reason, "공유 시간(60분)이 지나 링크가 만료됐어요")
    if s.reason == "sos" and s.type == "sos":
        msg = "긴급 상황이 끝나 공유도 끝났어요"
    return AppError(410, "SHARE_GONE", msg, status=s.status, reason=s.reason, type=s.type)


# ── 상태 바꾸기 (commit 은 부른 쪽이 함) ──
def expire_if_due(db: Session, s: Share, now=None) -> bool:
    """만료 시각이 지났으면 만료 처리 (SR-03). ended_at 은 만료 시각. 만료했으면 True"""
    now = now or now_utc()
    if s.is_active() and s.expires_at is not None and as_utc(s.expires_at) <= now:
        share_repo.mark_ended(db, s, "expired", None, as_utc(s.expires_at))
        return True
    return False


def close(db: Session, s: Share, reason: str):
    """진행 중인 공유를 끝냄 (reason = user / arrived / sos). 이미 끝났으면 그대로"""
    if s.is_active() and not expire_if_due(db, s):
        share_repo.mark_ended(db, s, "ended", reason, now_utc())


def active_shares(db: Session, user_id: str) -> list[Share]:
    """이 사용자의 진행 중인 공유 (만료된 건 이 자리에서 만료 처리)"""
    return [s for s in share_repo.list_active_by_user(db, user_id) if not expire_if_due(db, s)]


def end_all_active(db: Session, user_id: str, reason: str) -> int:
    """진행 중인 공유를 모두 종료 (S2 동의 철회 때). 종료한 개수"""
    rows = active_shares(db, user_id)
    for s in rows:
        share_repo.mark_ended(db, s, "ended", reason, now_utc())
    return len(rows)


def open_share(db: Session, user: User, kind: str, guardians: list[Guardian], pos=None, dest=None, route=None):
    """새 공유 만들기 (commit 안 함, S5 도 사용). 한 사람당 진행 중인 공유는 하나만 → 이전 공유는 끝냄
    일반 공유를 새로 시작하면 reason=user, SOS 로 바뀌면 reason=sos. (공유, 토큰 원문) 을 돌려줌"""
    for old in active_shares(db, user.login_id):
        share_repo.mark_ended(db, old, "ended", "sos" if kind == "sos" else "user", now_utc())
    token = new_share_token()
    now = now_utc()
    expires_at = now + timedelta(minutes=SHARE_EXPIRE_MIN) if kind == "normal" else None  # SOS 공유는 상황 종료 때까지
    s = share_repo.insert(db, user.login_id, hash_token(token), kind, now, expires_at, pos, dest, route)
    share_repo.link_guardians(db, s, guardians)
    return s, token


def switch_to_sos(db: Session, s: Share, guardians: list[Guardian], pos=None, located_at=None) -> Share:
    """진행 중인 일반 공유를 같은 링크 그대로 긴급(SOS) 공유로 바꿈 (commit 안 함, S5 가 사용)
    보호자가 이미 받은 링크(토큰)가 그대로 살아 있어서, 보호자 화면은 다음 조회(5초 안)에 긴급 화면으로 바뀜
    받는 보호자는 등록된 보호자 전체로 넓힘. 목적지·경로는 지우지 않음 (어디로 가던 중이었는지 보이게)"""
    share_repo.set_sos(db, s)
    share_repo.link_guardians(db, s, guardians)
    if pos is not None:
        share_repo.update_last_location(db, s, pos.lat, pos.lng, None, located_at or now_utc())
    return s


def my_share(db: Session, user: User, share_id: int) -> Share:
    """내 공유 하나 (없음 → 404, 남의 것 → 403)"""
    s = share_repo.get(db, share_id)
    if s is None:
        raise AppError(404, "NOT_FOUND", "공유가 없어요")
    if s.user_id != user.login_id:
        raise AppError(403, "FORBIDDEN", "다른 사용자의 공유예요")
    return s


# ── API 가 부르는 규칙 (각각 한 트랜잭션) ──
def create_share(db: Session, user: User, data: ShareIn) -> ShareOut:
    """동의 확인(일반) → 보호자 소유 확인 → 토큰 생성·해시 저장 → 만료 시각 → 저장"""
    if data.type == "normal" and user.location_consent is not True:
        raise AppError(403, "CONSENT_REQUIRED", "위치 수집 동의가 필요해요. 내 정보에서 바꿀 수 있어요")
    ids = sorted(set(data.guardian_ids))
    if not ids:
        raise AppError(422, "INVALID_INPUT", "공유할 보호자를 1명 이상 골라 주세요")
    guardians = [guardian_service.get_owned(db, user.login_id, gid) for gid in ids]  # 없는 번호 404, 남의 보호자 403
    s, token = open_share(db, user, data.type, guardians, data.pos, data.dest, data.route)
    db.commit()
    return share_out(s, token)


def end_share(db: Session, user: User, share_id: int, reason: str):
    close(db, my_share(db, user, share_id), reason)
    db.commit()


def record_location(db: Session, user: User, share_id: int, loc: LocationIn):
    """마지막 위치 1건 덮어쓰기. 끝났거나 만료됐으면 410"""
    s = my_share(db, user, share_id)
    expire_if_due(db, s)
    if not s.is_active():
        db.commit()
        raise gone(s)
    share_repo.update_last_location(db, s, loc.lat, loc.lng, loc.accuracy, now_utc())
    db.commit()


def get_public_share(db: Session, token: str) -> PublicShareOut:
    """보호자 조회: 링크 토큰만으로 (로그인 없음). 보호자 연락처는 넣지 않음 (SR-02)"""
    s = share_repo.get_by_token_hash(db, hash_token(token))
    if s is None:
        raise AppError(404, "NOT_FOUND", "잘못된 링크예요. 링크 주소를 확인해 주세요")
    if expire_if_due(db, s):
        db.commit()
    if not s.is_active():
        raise gone(s)
    dest = PublicDest(name=s.dest_name, lat=s.dest_lat, lng=s.dest_lng) if s.dest_lat is not None else None
    return PublicShareOut(status="active", type=s.type, name=s.user.name, started_at=to_ms(s.started_at),
                          expires_at=to_ms(s.expires_at), last=last_pos(s), dest=dest, route=s.route)

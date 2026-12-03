"""S5 긴급 규칙 (구현설계서 3.8.9)
위치 받기를 체크한 보호자가 없으면 no_guardian 으로 기록만, 있으면 그 보호자들에게 SOS 공유를 만듦 (위치 동의 확인 없이, 만료 없음)
체크한 보호자가 없어 공유를 못 했으면, SOS 화면에서 보호자를 골라 share_sos 로 긴급 공유를 붙임 (그 보호자는 위치 받기도 체크됨)
일반 공유 중이면 새로 만들지 않고 그 공유를 SOS 공유로 바꿈 (같은 링크 → 보호자 화면이 바로 긴급 화면으로)
진행 중인 SOS 가 있으면 새로 만들지 않고 그것을 돌려줌 (응답 유실 뒤 다시 보내도 중복 없음)
purge_old: 오래된 기록 정리 (jobs/purge_old.py 가 하루 한 번 부름)
"""
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from ..core import config
from ..core.errors import AppError
from ..models import User, now_utc
from ..repositories import email_code_repo, guardian_repo, route_repo, session_repo, share_repo, sos_repo
from ..schemas import LatLng, ShareOut, SosIn, SosOut
from . import guardian_service, share_service

SHARE_KEEP = timedelta(days=7)    # 종료·만료된 공유
SOS_KEEP = timedelta(days=30)     # 종료된 SOS
ROUTE_KEEP = timedelta(days=30)   # 경로 추천 기록
EMAIL_CODE_KEEP = timedelta(hours=1)  # 못 쓰게 된 이메일 인증번호 (만료 또는 인증 후 가입 기한이 지난 지 1시간)


def start_sos(db: Session, user: User, data: SosIn) -> tuple[SosOut, bool]:
    """(응답, 새로 만들었는지). 이미 진행 중이면 그것을 돌려줌 (토큰 원문은 서버에 없어서 share.token 은 비어 있음)"""
    current = sos_repo.get_active_by_user(db, user.login_id)
    if current is not None:
        share = share_service.share_out(current.share) if current.share is not None else None
        return SosOut(id=current.id, share_status=current.share_status, share=share), False

    now = now_utc()
    located_at = None
    if data.pos is not None:
        located_at = datetime.fromtimestamp(data.located_at / 1000, tz=timezone.utc) if data.located_at else now

    guardians = guardian_repo.list_receivers(db, user.login_id)  # 위치 받기를 체크한 보호자만
    share, token = None, None
    if guardians:
        active = share_service.active_shares(db, user.login_id)
        if active:
            # 일반 공유 중이었으면 새 링크를 만들지 않고 그 공유를 긴급 공유로 바꿈
            # → 보호자가 이미 받은 링크가 그대로 긴급 화면이 됨. 토큰 원문은 서버에 없어서 응답의 token 은 비어 있음
            #   (앱은 일반 공유를 만들 때 받은 토큰을 계속 씀)
            share = share_service.switch_to_sos(db, active[0], guardians, data.pos, located_at)
            for extra in active[1:]:  # 한 사람당 공유는 하나뿐이지만, 혹시 남은 것이 있으면 끝냄
                share_service.close(db, extra, "sos")
        else:
            # 공유 중이 아니면 위치 받기를 체크한 보호자 모두에게 새 긴급 공유를 만듦
            share, token = share_service.open_share(db, user, "sos", guardians, data.pos)
            if data.pos is not None:
                share.last_at = located_at
        status = "shared"
    else:
        for s in share_service.active_shares(db, user.login_id):  # 받을 보호자가 없어도 진행 중인 일반 공유는 SOS 로 끝냄
            share_service.close(db, s, "sos")
        status = "no_guardian"  # 받을 보호자가 없어도 SOS·신고 문안은 진행 (SOS 화면에서 골라 share_sos 로 공유 가능)
    ev = sos_repo.insert(db, user.login_id, share.id if share else None,
                         data.pos.lat if data.pos else None, data.pos.lng if data.pos else None,
                         located_at, data.stale, status, now)
    db.commit()
    return SosOut(id=ev.id, share_status=status, share=share_service.share_out(share, token) if share else None), True


def _my_sos(db: Session, user: User, sos_id: int):
    """내 SOS 기록 하나 (없음 → 404, 남의 것 → 403)"""
    ev = sos_repo.get(db, sos_id)
    if ev is None:
        raise AppError(404, "NOT_FOUND", "SOS 기록이 없어요")
    if ev.user_id != user.login_id:
        raise AppError(403, "FORBIDDEN", "다른 사용자의 SOS예요")
    return ev


def share_sos(db: Session, user: User, sos_id: int, guardian_ids: list[int]) -> ShareOut:
    """진행 중인 SOS 에 긴급 공유 붙이기 (위치 받기를 체크한 보호자가 없어 SOS 때 공유를 못 한 경우)
    SOS 화면에서 고른 보호자에게 새 긴급 공유를 만들고 SOS 기록에 연결 → 상황 종료 때 함께 끝남
    고른 보호자는 위치 받기도 체크함 (다음 SOS 부터는 바로 공유). 이미 긴급 공유 중이면 409"""
    ev = _my_sos(db, user, sos_id)
    if ev.ended_at is not None:
        raise AppError(409, "SOS_ENDED", "이미 종료된 SOS예요")
    if ev.share is not None and ev.share.status == "active":
        raise AppError(409, "SHARE_ACTIVE", "이미 긴급 공유 중이에요")
    ids = sorted(set(guardian_ids))
    if not ids:
        raise AppError(422, "INVALID_INPUT", "공유할 보호자를 1명 이상 골라 주세요")
    guardians = [guardian_service.get_owned(db, user.login_id, gid) for gid in ids]  # 없는 번호 404, 남의 보호자 403
    guardian_repo.set_receive(db, guardians)
    pos = LatLng(lat=ev.lat, lng=ev.lng) if ev.lat is not None else None
    share, token = share_service.open_share(db, user, "sos", guardians, pos)
    if pos is not None:
        share.last_at = ev.located_at or now_utc()
    sos_repo.attach_share(db, ev, share.id)
    db.commit()
    return share_service.share_out(share, token)


def end_sos(db: Session, user: User, sos_id: int):
    """종료 시각 기록, 연결된 SOS 공유를 reason=sos 로 종료"""
    ev = _my_sos(db, user, sos_id)
    if ev.ended_at is None:
        sos_repo.mark_ended(db, ev, now_utc())
    if ev.share is not None and ev.share.type == "sos":
        share_service.close(db, ev.share, "sos")
    db.commit()


def purge_old(db: Session, now=None) -> dict:
    """오래된 기록 정리 (구현설계서 5.2 보관 기간). 지운(처리한) 줄 수를 돌려줌. commit 은 부른 쪽이 함
      - 만료 시각이 지났는데 아무도 조회하지 않아 active 로 남은 공유 → 만료 처리 (위치·목적지·경로 비움)
      - 종료·만료된 공유: 종료 7일 뒤 삭제 (받는 보호자 연결은 CASCADE, 그 공유를 가리키던 SOS 는 연결만 끊김)
      - 종료된 SOS 기록: 종료 30일 뒤 삭제 / 경로 추천 기록: 요청 30일 뒤 삭제 / 만료된 로그인 세션: 바로 삭제
      - 못 쓰게 된 이메일 인증번호 (만료, 또는 인증 후 30분 가입 기한이 지남): 1시간 여유를 두고 삭제
    """
    now = now or now_utc()
    expired = sum(share_service.expire_if_due(db, s, now) for s in share_repo.list_overdue(db, now))
    db.flush()  # 위에서 바꾼 만료 처리를 먼저 반영해야 아래 삭제 기준(ended_at)에 들어감
    return {"expired_shares": expired,
            "shares": share_repo.delete_ended_before(db, now - SHARE_KEEP),
            "sos": sos_repo.delete_ended_before(db, now - SOS_KEEP),
            "routes": route_repo.delete_before(db, now - ROUTE_KEEP),
            "sessions": session_repo.delete_expired(db, now),
            "email_codes": email_code_repo.delete_stale(db, now - EMAIL_CODE_KEEP,
                                                        now - timedelta(minutes=config.EMAIL_VERIFIED_MIN) - EMAIL_CODE_KEEP)}

"""S7 경로 API (구현설계서 3.8.11 / FR-03~06)
POST /routes   출발·도착·출발 시각 → 최단 경로·안전 경로와 선정 사유 (3초 안에 응답)
규칙은 services/route_service.py, 계산은 app/modules (M3 위험도 조회, M4 경로 탐색)
"""
from fastapi import APIRouter, BackgroundTasks, Depends

from ..core.deps import current_user
from ..models import User
from ..modules.osrm_client import default_client
from ..schemas import RouteIn, RouteOut
from ..services import route_service

router = APIRouter(prefix="/routes", tags=["경로"])


def get_osrm():
    """OSRM 호출 도구 (테스트에서 가짜로 바꿔 끼울 수 있게 따로 둠)"""
    return default_client()


@router.post("", response_model=RouteOut)
def post_routes(body: RouteIn, background: BackgroundTasks, user: User = Depends(current_user), osrm=Depends(get_osrm)):
    return route_service.recommend(user, body, osrm, background)

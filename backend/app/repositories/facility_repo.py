"""facilities 테이블 접근 (구현설계서 3.8.12)"""
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Facility


def list_in_bbox(db: Session, types, min_lat: float, max_lat: float, min_lng: float, max_lng: float):
    """종류·범위(사각형) 안의 시설 행. 지도 표시와 대피 후보 계산에 함께 씀
    넓게 보면 수만 곳이라 필요한 칸만 읽음 (ORM 객체를 만들지 않아 빠름). 행은 f.type, f.lat 처럼 이름으로 꺼냄"""
    q = (select(Facility.id, Facility.type, Facility.lat, Facility.lng, Facility.count, Facility.name, Facility.brand)
         .where(Facility.type.in_(list(types)),
                Facility.lat >= min_lat, Facility.lat <= max_lat,
                Facility.lng >= min_lng, Facility.lng <= max_lng)
         .order_by(Facility.id))
    return db.execute(q).all()

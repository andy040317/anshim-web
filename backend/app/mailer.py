"""메일 보내기 (아이디·비밀번호 찾기, 구현설계서 2.5.3·3.8.2)
Render 무료 서버는 메일 포트(25·465·587)를 막아서 SMTP 대신 Brevo 메일 API 를 HTTPS 로 부른다.
BREVO_API_KEY, MAIL_FROM 이 없으면 보내지 않고 기록만 남긴다 (False 를 돌려줌).
파이썬 기본 라이브러리(urllib)만 사용
"""
import json
import logging
import urllib.error
import urllib.request

from . import config

log = logging.getLogger(__name__)
BREVO_URL = "https://api.brevo.com/v3/smtp/email"


def mail_ready() -> bool:
    return bool(config.BREVO_API_KEY and config.MAIL_FROM)


def send_mail(to: str, subject: str, body: str) -> bool:
    """보냈으면 True. 실패는 예외를 밖으로 내보내지 않고 기록만 남김 (호출한 쪽 응답은 바꾸지 않음)"""
    if not mail_ready():
        log.warning("메일 설정(BREVO_API_KEY, MAIL_FROM) 없음 → 메일 보내지 않음: %s", subject)
        return False
    data = json.dumps({
        "sender": {"email": config.MAIL_FROM, "name": "안심귀갓길"},
        "to": [{"email": to}],
        "subject": subject,
        "textContent": body,
    }).encode("utf-8")
    req = urllib.request.Request(BREVO_URL, data=data, method="POST", headers={
        "api-key": config.BREVO_API_KEY, "Content-Type": "application/json", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=10) as res:  # 10초 안에 응답이 없으면 포기
            return 200 <= res.status < 300
    except (urllib.error.URLError, OSError) as e:
        log.warning("메일 보내기 실패: %s", e)
        return False

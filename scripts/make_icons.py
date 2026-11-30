# 사용: python scripts/make_icons.py public/icons  (Pillow 필요. 아이콘을 바꿀 때만 실행)
# 앱 아이콘 만들기: 로그인 화면의 방패 모양(Icon.jsx shield)을 키워서 PNG 로 저장
import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
BG = (23, 48, 76)       # --accent-soft
FG = (77, 168, 255)     # --accent

def bez(p0, p1, p2, p3, n=24):
    return [tuple((1-t)**3*a + 3*(1-t)**2*t*b + 3*(1-t)*t**2*c + t**3*d for a, b, c, d in zip(p0, p1, p2, p3)) for t in [i/n for i in range(1, n+1)]]

# 24칸 격자의 방패 윤곽: M12 3 l8 3 v6 c0 5 -3.5 8 -8 9 c-4.5 -1 -8 -4 -8 -9 V6 z
pts = [(16, 4.5), (20, 6), (20, 12)]   # 위쪽 변 가운데에서 시작해야 꼭짓점이 갈라지지 않음
pts += bez((20, 12), (20, 17), (16.5, 20), (12, 21))
pts += bez((12, 21), (7.5, 20), (4, 17), (4, 12))
pts += [(4, 6), (12, 3), (16, 4.5)]

def icon(size, rounded, scale):
    S = size * 4                          # 4배로 그린 뒤 줄여서 테두리를 부드럽게
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if rounded: d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=BG)
    else: d.rectangle([0, 0, S, S], fill=BG)
    k = S * scale / 24; off = S * (1 - scale) / 2
    poly = [(off + x * k, off + y * k) for x, y in pts]
    d.line(poly, fill=FG, width=max(2, int(k * 2)), joint='curve')
    return im.resize((size, size), Image.LANCZOS)

icon(192, True, 0.72).save(out + '/icon-192.png')
icon(512, True, 0.72).save(out + '/icon-512.png')
icon(512, False, 0.56).save(out + '/icon-maskable-512.png')   # 안드로이드가 모양을 잘라 쓰는 아이콘: 가운데 안전 영역(80%) 안에만 그림
icon(180, False, 0.62).save(out + '/apple-touch-icon.png')   # 아이폰 홈 화면 (모서리는 iOS 가 둥글게 자름)
icon(48, True, 0.78).save(out + '/favicon-48.png')

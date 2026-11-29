"""Draws the Get Me Deployed logo files from the app's mascot. Run: python brand/make_brand.py"""
import pathlib
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).parent
FACE = '<g><path d="M50 25 C50 18 51 14 54 11" fill="none" stroke="#7fb47f" stroke-width="3.6" stroke-linecap="round"/><path d="M54 12 C58 2 72 2 76 7 C71 16 60 18 54 12 Z" fill="#9ccb8f"/><path d="M50 22 C73 22 86 43 86 63 C86 82 71 89 50 89 C29 89 14 82 14 63 C14 43 27 22 50 22 Z" fill="#a9d3b6"/><ellipse cx="34" cy="41" rx="9" ry="6" fill="#fff" opacity=".45" transform="rotate(-30 34 41)"/><ellipse cx="28" cy="68" rx="6" ry="3.6" fill="#f0b3b5" opacity=".8"/><ellipse cx="72" cy="68" rx="6" ry="3.6" fill="#f0b3b5" opacity=".8"/><rect x="33" y="52" width="9" height="13" rx="4.5" fill="#232b26"/><rect x="58" y="52" width="9" height="13" rx="4.5" fill="#232b26"/><path d="M43 71 Q50 80 57 71" fill="none" stroke="#232b26" stroke-width="3.6" stroke-linecap="round"/></g>'

def mark(size, round_bg=True):
    bg = f'<rect width="128" height="128" rx="{36 if round_bg else 0}" fill="#2f2f2f"/>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="{size}" height="{size}">{bg}<g transform="translate(14 16)">{FACE}</g></svg>'

def lockup(w, h, tagline, bg, ink):
    u = min(h, w * 0.43)
    return (f'<div style="width:{w}px;height:{h}px;background:{bg};display:flex;align-items:center;justify-content:center;gap:{u*0.07}px;font-family:Nunito,Segoe UI,sans-serif;color:{ink}">'
            f'{mark(int(u*0.46))}<div><div style="font-weight:800;font-size:{u*0.17}px;letter-spacing:-0.02em;white-space:nowrap">Get Me Deployed</div>'
            + (f'<div style="font-weight:600;font-size:{u*0.072}px;opacity:.75;white-space:nowrap">{tagline}</div>' if tagline else "") + "</div></div>")

FILES = {
    "telegram-bot-photo.png": (1024, 1024, mark(1024, False)),
    "profile-picture.png": (1024, 1024, mark(1024, False)),
    "app-icon-512.png": (512, 512, mark(512)),
    "telegram-description-picture.png": (640, 360, lockup(640, 360, "Jobs that fit your resume", "linear-gradient(135deg,#c3ead9,#d6f0d0)", "#232323")),
    "logo-light.png": (1200, 340, lockup(1200, 340, "", "#ffffff", "#232323")),
    "logo-dark.png": (1200, 340, lockup(1200, 340, "", "#2f2f2f", "#ffffff")),
    "social-share.png": (1200, 630, lockup(1200, 630, "Jobs and internships that fit your resume", "linear-gradient(135deg,#c3ead9,#d6f0d0)", "#232323")),
}
font = (HERE.parent / "web/node_modules/@fontsource/nunito/files/nunito-latin-800-normal.woff2").resolve()
import base64
face = f"<style>@font-face{{font-family:Nunito;font-weight:600 800;src:url(data:font/woff2;base64,{base64.b64encode(font.read_bytes()).decode()})}}body{{margin:0}}svg{{display:block}}</style>"
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    for name, (w, h, body) in FILES.items():
        pg = b.new_page(viewport={"width": w, "height": h})
        pg.set_content(face + body); pg.wait_for_timeout(400)
        pg.screenshot(path=str(HERE / name)); pg.close()
    b.close()
(HERE / "logo-mark.svg").write_text(mark(128), encoding="utf-8")
(HERE.parent / "web/public/favicon.svg").write_text(mark(128), encoding="utf-8")
print("brand files written")

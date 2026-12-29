"""Draw the phone's subject icons from the desktop ones, so both apps match.

Reads SHAPES, BRANDS and SPOTS in src/components/ui/Art.jsx and writes vector drawables.
Run from the repository root after changing an icon: python tools/phone-icons.py
"""
import re
from pathlib import Path

ART = Path("src/components/ui/Art.jsx").read_text(encoding="utf8")
OUT = Path("mobile_android/app/src/main/res/drawable")
# Only the drawings the phone app shows are written.
USED = "".join(p.read_text(encoding="utf8") for p in Path("mobile_android/app/src/main/java").rglob("*.kt"))
f = lambda v: f"{float(v):g}"


def outline(tag, a):
    """Circles, ellipses and rounded boxes as path data."""
    g = lambda k, d=0: float(a.get(k, d))
    if tag == "path":
        return re.sub(r"\s+", " ", a["d"])
    if tag in ("circle", "ellipse"):
        rx, ry = (g("r"), g("r")) if tag == "circle" else (g("rx"), g("ry"))
        return f"M{f(g('cx') - rx)},{f(g('cy'))}a{f(rx)},{f(ry)} 0 1,0 {f(2 * rx)},0a{f(rx)},{f(ry)} 0 1,0 {f(-2 * rx)},0z"
    x, y, w, h, r = g("x"), g("y"), g("width"), g("height"), g("rx")
    c = f"a{f(r)},{f(r)} 0 0 1 "
    return (f"M{f(x + r)},{f(y)}h{f(w - 2 * r)}{c}{f(r)},{f(r)}v{f(h - 2 * r)}{c}{f(-r)},{f(r)}"
            f"h{f(2 * r - w)}{c}{f(-r)},{f(-r)}v{f(2 * r - h)}{c}{f(r)},{f(-r)}z")


def marks(jsx, base):
    """Every drawn element with the paint it inherits."""
    stack = [base]
    for close, tag, body, end in re.findall(r"<(/?)([a-z]*)\s*([^<>]*?)(/?)>", jsx):
        if tag in ("", "g"):
            if close:
                stack.pop()
            elif not end:
                stack.append({**stack[-1], **attrs(body)})
        elif not close:
            a = {**stack[-1], **attrs(body)}
            yield outline(tag, a), a


attrs = lambda s: dict(re.findall(r'(\w+)="([^"]*)"', s))


def paint(a):
    out = ""
    if a.get("fill", "none") != "none":
        out += f' android:fillColor="{a["fill"]}"'
    if a.get("stroke", "none") != "none":
        out += (f' android:strokeColor="{a["stroke"]}" android:strokeWidth="{f(a.get("strokeWidth", 1.7))}"'
                ' android:strokeLineCap="round" android:strokeLineJoin="round"')
    return out


def write(name, jsx, base, w=24, h=24, dw=24, dh=24, style=None):
    if not re.search(rf"R\.drawable\.{name}\b", USED):
        return
    rows = []
    for d, a in marks(jsx, base):
        if style:
            for look in a["className"].split():
                a = {**a, **style[look]}
        rows.append(f'    <path{paint(a)}\n        android:pathData="{d}" />')
    (OUT / f"{name}.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n<!-- Written by tools/phone-icons.py -->\n'
        f'<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="{dw}dp" android:height="{dh}dp"\n'
        f'    android:viewportWidth="{w}" android:viewportHeight="{h}">\n' + "\n".join(rows) + "\n</vector>\n",
        encoding="utf8", newline="\n")


def table(name):
    block = re.search(rf"const {name}=\{{\n(.*?)\n\}};", ART, re.S).group(1)
    return re.findall(r"^\s{2}(\w+):(.*),$", block, re.M)


WHITE = {"stroke": "#FFFFFF", "strokeWidth": "1.7"}
for key, jsx in table("SHAPES"):
    write("ic_kind_" + key, jsx, WHITE)
for key, jsx in table("BRANDS"):
    write("ic_kind_" + key, jsx, {})
LOOK = {"s-line": {"stroke": "#8A94A3", "strokeWidth": "2"}, "s-soft": {"fill": "#2B5C94F0"}, "s-warm": {"fill": "#F5A742"},
        "s-body": {}, "s-good": {"fill": "#53B98A"}}
for key, jsx in table("SPOTS"):
    write("spot_" + key, jsx, {}, 180, 90, 180, 90, LOOK)

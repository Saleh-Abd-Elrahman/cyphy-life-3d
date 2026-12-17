import json, math, sys, subprocess, numpy as np, cv2
from PIL import Image

w, cx, cy, R, xt, xb, xs, yb, pcy, pR, pend, lx, lt, lb, lr = json.load(open('params.json'))
y0, a, qt, yt, b1, b2, xr, ym, c1, c2, d1, xe, ye = json.load(open('paramsP.json'))
ox, oy = cx - R - w / 2, min(cy - R, lt, yt) - w / 2  # word.png offset of viewBox origin
X1, Y1 = lr + w / 2, max(cy + R, lb, yb) + w / 2
f = lambda v: f'{v:.1f}'.rstrip('0').rstrip('.')
X = lambda v: f(v - ox)
Y = lambda v: f(v - oy)
d = (f'M{X(xt)} {Y(cy-R)}H{X(cx)}A{f(R)} {f(R)} 0 0 0 {X(cx)} {Y(cy+R)}H{X(xb)}'
     f'M{X(xs)} {Y(yb)}V{Y(y0)}C{X(xs)} {Y(y0-a)} {X(qt-b1)} {Y(yt)} {X(qt)} {Y(yt)}'
     f'C{X(qt+b2)} {Y(yt)} {X(xr)} {Y(ym-c1)} {X(xr)} {Y(ym)}C{X(xr)} {Y(ym+c2)} {X(xe+d1)} {Y(ye)} {X(xe)} {Y(ye)}'
     f'M{X(lx)} {Y(lt)}V{Y(lb)}H{X(lr)}')
VW, VH = f(X1 - ox), f(Y1 - oy)


def svg(color):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {VW} {VH}" role="img" aria-label="CPL">'
            f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{f(w)}" stroke-linecap="round" stroke-linejoin="round"/></svg>\n')


out = sys.argv[1] if len(sys.argv) > 1 else '.'
for name, c in [('cpl-logo.svg', 'currentColor'), ('cpl-logo-black.svg', '#000'), ('cpl-logo-white.svg', '#fff')]:
    open(f'{out}/{name}', 'w').write(svg(c))
print('viewBox', VW, VH, 'offset', ox, oy, '\npath', d)

# deviation check at source scale (1 svg unit = 1 source px)
src = np.array(Image.open('word.png'))
subprocess.run(['rsvg-convert', '-w', str(round(float(VW))), '-o', 'render.png', f'{out}/cpl-logo-black.svg'], check=True)
r = np.array(Image.open('render.png'))[..., 3]
canvas = np.zeros_like(src)
oxi, oyi = round(ox), round(oy)
canvas[oyi:oyi + r.shape[0], oxi:oxi + r.shape[1]] = r[:src.shape[0] - oyi, :src.shape[1] - oxi]
A = (src < 128).astype(np.uint8); B = (canvas > 127).astype(np.uint8)
edge = lambda m: cv2.morphologyEx(m, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)) > 0
dA = cv2.distanceTransform((~edge(A)).astype(np.uint8), cv2.DIST_L2, 5)
dB = cv2.distanceTransform((~edge(B)).astype(np.uint8), cv2.DIST_L2, 5)
devs = np.concatenate([dB[edge(A)], dA[edge(B)]])
print(f'deviation px: max {devs.max():.2f}  p99 {np.percentile(devs,99):.2f}  mean {devs.mean():.2f}  (letter height {A.any(1).sum()} px)')
print('IoU', (A & B).sum() / (A | B).sum())
ov = np.full(src.shape + (3,), 255, np.uint8)
ov[A & B > 0] = (150, 150, 150); ov[(A > 0) & (B == 0)] = (220, 0, 0); ov[(B > 0) & (A == 0)] = (0, 90, 255)
Image.fromarray(ov).save('overlay.png')
yx = np.unravel_index(np.argmax(np.where(edge(A), dB, 0)), dB.shape); print('worst at (x,y)', yx[1], yx[0])

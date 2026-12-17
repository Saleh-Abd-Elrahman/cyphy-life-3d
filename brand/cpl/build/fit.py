import json, numpy as np
from PIL import Image
from scipy.optimize import minimize

g = np.array(Image.open('word.png')).astype(float)
ink = 1 - g / 255.0
S = 2  # fit at half res
ink_s = ink.reshape(ink.shape[0] // S, S, ink.shape[1] // S, S).mean((1, 3))
H, W = ink_s.shape
yy, xx = (np.mgrid[0:H, 0:W] + 0.5) * S


def dseg(ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    t = np.clip(((xx - ax) * vx + (yy - ay) * vy) / max(vx * vx + vy * vy, 1e-9), 0, 1)
    return np.hypot(xx - ax - t * vx, yy - ay - t * vy)


def darc(cx, cy, R, a0, a1):
    """arc from angle a0 to a1 (radians, a1>a0, y down so increasing = clockwise on screen)"""
    ang = np.arctan2(yy - cy, xx - cx)
    rel = np.mod(ang - a0, 2 * np.pi)
    inside = rel <= (a1 - a0)
    d_on = np.abs(np.hypot(xx - cx, yy - cy) - R)
    e0 = np.hypot(xx - cx - R * np.cos(a0), yy - cy - R * np.sin(a0))
    e1 = np.hypot(xx - cx - R * np.cos(a1), yy - cy - R * np.sin(a1))
    return np.where(inside, d_on, np.minimum(e0, e1))


def letters(p):
    w, cx, cy, R, xt, xb, xs, yb, pcy, pR, pend, lx, lt, lb, lr = p
    C = np.minimum.reduce([dseg(xt, cy - R, cx, cy - R), darc(cx, cy, R, np.pi / 2, 3 * np.pi / 2),
                           dseg(cx, cy + R, xb, cy + R)])
    P = np.minimum(dseg(xs, yb, xs, pcy), darc(xs + pR, pcy, pR, np.pi, np.pi + pend))
    L = np.minimum(dseg(lx, lt, lx, lb), dseg(lx, lb, lr, lb))
    return np.minimum.reduce([C, P, L]), w


def render(p):
    d, w = letters(p)
    return np.clip(w / 2 - d + S / 2, 0, S) / S


def loss(p):
    return np.abs(render(p) - ink_s).sum()


p0 = [155, 390.25, 389.25, 287.75, 566.5, 566.5, 827.5, 676.5, 320, 225, np.radians(270), 1550.5, 102, 677, 2017]
for it in range(3):
    r = minimize(loss, p0, method='Nelder-Mead', options=dict(maxiter=4000, xatol=0.01, fatol=0.5))
    p0 = r.x
    print(it, r.fun, np.round(r.x, 2).tolist())
json.dump(list(map(float, p0)), open('params.json', 'w'))

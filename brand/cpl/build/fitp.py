import json, numpy as np
from PIL import Image
from scipy.optimize import minimize
from scipy.spatial import cKDTree

p = json.load(open('params.json'))
w, xs, yb, pcy, pR = p[0], p[6], p[7], p[8], p[9]
g = np.array(Image.open('word.png')).astype(float)
X0, X1 = 700, 1420
S = 3
ink = 1 - g[:780, X0:X1] / 255.0
ink = ink.reshape(260, S, 240, S).mean((1, 3))
yy, xx = (np.mgrid[0:ink.shape[0], 0:ink.shape[1]] + 0.5) * S
pts = np.c_[xx.ravel() + X0, yy.ravel()]
T = np.linspace(0, 1, 50)[:, None]


def cub(a, b, c, d):
    a, b, c, d = map(np.array, (a, b, c, d))
    return (1 - T) ** 3 * a + 3 * (1 - T) ** 2 * T * b + 3 * (1 - T) * T ** 2 * c + T ** 3 * d


def segs(q):
    y0, a, xt, yt, b1, b2, xr, ym, c1, c2, d1, xe, ye = q
    return [((xs, y0), (xs, y0 - a), (xt - b1, yt), (xt, yt)),
            ((xt, yt), (xt + b2, yt), (xr, ym - c1), (xr, ym)),
            ((xr, ym), (xr, ym + c2), (xe + d1, ye), (xe, ye))]


def curve(q):
    stem = np.c_[np.full(60, xs), np.linspace(yb, q[0], 60)]
    return np.vstack([stem] + [cub(*s) for s in segs(q)])


def loss(q):
    d, _ = cKDTree(curve(q)).query(pts)
    r = (np.clip(w / 2 - d + S / 2, 0, S) / S).reshape(ink.shape)
    return np.abs(r - ink).sum()


k = 0.5523 * pR
cxp = xs + pR
q0 = [pcy, k, cxp, pcy - pR, k, k, cxp + pR, pcy, k, k, k, cxp, pcy + pR - 15]
print('start', loss(q0), flush=True)
for it in range(3):
    r = minimize(loss, q0, method='Powell' if it % 2 else 'Nelder-Mead', options=dict(maxiter=2500, maxfev=2500))
    q0 = r.x
    print(it, r.fun, np.round(r.x, 2).tolist(), flush=True)
json.dump(list(map(float, q0)), open('paramsP.json', 'w'))

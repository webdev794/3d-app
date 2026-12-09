# The new netball bib's picture brightness per model point (FIXER10 2026-12-09), for viewer/tripo-netball-bib.mjs (its shine):
#   python viewer/tripo-netball-bib-lum.py ../../tripo/netball-bib-textured-2.glb ../../tripo/netball-bib-textured-2.lum.json
# Reads the GLB's colour picture (JPEG) and each point's picture place; the picture blurred 4 px; one number per point.
import struct, json, sys, io
import numpy as np
from PIL import Image, ImageFilter
src, dst = sys.argv[1], sys.argv[2]
b = open(src, 'rb').read()
l = struct.unpack('<I', b[12:16])[0]; js = json.loads(b[20:20 + l]); bo = 20 + l; bl = struct.unpack('<I', b[bo:bo + 4])[0]; B = b[bo + 8:bo + 8 + bl]
a = js['accessors'][js['meshes'][0]['primitives'][0]['attributes']['TEXCOORD_0']]; v = js['bufferViews'][a['bufferView']]
uv = np.frombuffer(B, '<f4', a['count'] * 2, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, 2)
iv = js['bufferViews'][js['images'][0]['bufferView']]
im = Image.open(io.BytesIO(B[iv.get('byteOffset', 0):iv.get('byteOffset', 0) + iv['byteLength']])).convert('L').filter(ImageFilter.GaussianBlur(4))
A = np.asarray(im, float); H, W = A.shape
L = A[np.clip((uv[:, 1] * H).astype(int), 0, H - 1), np.clip((uv[:, 0] * W).astype(int), 0, W - 1)]
json.dump([round(float(q), 1) for q in L], open(dst, 'w'))
print(len(L), 'points, brightness', L.min(), L.mean(), L.max())

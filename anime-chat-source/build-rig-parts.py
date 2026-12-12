from PIL import Image, ImageDraw, ImageFilter
import numpy as np, pathlib, json
src=pathlib.Path.home()/'workspace/ideas-n-solutions/anime-chat/assets/miu-neutral.webp'
out=pathlib.Path.home()/'workspace/ideas-n-solutions/anime-chat/assets/rig'
im=Image.open(src).convert('RGB'); W,H=im.size; print(W,H)
arr=np.asarray(im).astype(np.float32)

def feather_mask(draw_fn, blur=3):
    m=Image.new('L',(W,H),0); d=ImageDraw.Draw(m); draw_fn(d)
    return m.filter(ImageFilter.GaussianBlur(blur))

def save_part(name, mask, rgb=None, clip_char=False):
    alpha=np.asarray(mask)
    if clip_char: alpha=np.minimum(alpha,char_alpha)
    rgba=np.dstack([rgb if rgb is not None else arr, alpha]).astype(np.uint8)
    img=Image.fromarray(rgba,'RGBA')
    bbox=img.getchannel('A').getbbox()
    img.crop(bbox).save(out/f'{name}.webp',quality=92,method=6)
    print(name,bbox)
    return bbox

# --- base: mặt trống lấy da từ blank-face.webp (AI xóa ngũ quan),
#     ghép vào toàn bộ vùng mặt trong để không còn mắt/mày/miệng cũ ---
blank=Image.open(pathlib.Path.home()/'workspace/ideas-n-solutions/anime-chat-source/blank-face.webp').convert('RGB')
skin=blank.crop((600,360,1020,920)).resize((230,270),Image.LANCZOS)
skin=np.asarray(skin.filter(ImageFilter.GaussianBlur(2))).astype(np.float32)
face_poly=[(258,166),(382,166),(410,234),(400,318),(352,376),(314,390),(276,374),(236,314),(226,234)]
mm=Image.new('L',(W,H),0); d=ImageDraw.Draw(mm); d.polygon(face_poly,fill=255)
msoft=np.clip(np.asarray(mm.filter(ImageFilter.GaussianBlur(7))).astype(np.float32)/255*1.5,0,1)
canvas=np.zeros((H,W,3),np.float32); canvas[138:408,205:435]=skin
blended=canvas*msoft[...,None]+arr*(1-msoft[...,None])

# xóa tóc mai khỏi base (part lock là bản duy nhất, tránh chồng khi đung đưa)
def inpaint(img_arr, mask_img):
    m=np.asarray(mask_img)>40
    out=img_arr.copy()
    small=Image.fromarray(out.astype(np.uint8)).resize((160,160),Image.BILINEAR)
    small=np.asarray(small).astype(np.float32)
    msmall=np.asarray(Image.fromarray((m*255).astype(np.uint8)).resize((160,160),Image.BILINEAR))>40
    for _ in range(400):
        avg=(np.roll(small,1,0)+np.roll(small,-1,0)+np.roll(small,1,1)+np.roll(small,-1,1))/4
        small[msmall]=avg[msmall]
    filled=np.asarray(Image.fromarray(small.astype(np.uint8)).resize((W,H),Image.BILINEAR)).astype(np.float32)
    soft=np.clip(np.asarray(mask_img.filter(ImageFilter.GaussianBlur(5))).astype(np.float32)/255*1.6,0,1)
    return filled*soft[...,None]+out*(1-soft[...,None])

lockL_poly=[(168,300),(222,292),(226,430),(210,560),(188,620),(158,596),(176,500),(158,410)]
lockR_poly=[(472,300),(418,292),(414,430),(430,560),(452,620),(482,596),(464,500),(482,410)]
for poly in (lockL_poly,lockR_poly):
    lm=Image.new('L',(W,H),0); ImageDraw.Draw(lm).polygon(poly,fill=255)
    blended=inpaint(blended,lm)
Image.fromarray(blended.astype(np.uint8)).save('/tmp/rig-base-check.png')

# alpha nhân vật: flood fill nền từ biên
from collections import deque
bg=np.median(np.concatenate([arr[:8].reshape(-1,3),arr[-8:].reshape(-1,3)]),axis=0)
dist=np.sqrt(((arr-bg)**2).sum(2))
isbg=np.zeros((H,W),bool); dq=deque()
for x in range(W): dq += [(0,x),(H-1,x)]
for y in range(H): dq += [(y,0),(y,W-1)]
while dq:
    y,x=dq.popleft()
    if isbg[y,x] or dist[y,x]>30: continue
    isbg[y,x]=True
    for dy,dx in ((1,0),(-1,0),(0,1),(0,-1)):
        ny,nx=y+dy,x+dx
        if 0<=ny<H and 0<=nx<W and not isbg[ny,nx]: dq.append((ny,nx))
char_alpha=np.where(isbg,0,255).astype(np.uint8)
char_alpha=np.asarray(Image.fromarray(char_alpha).filter(ImageFilter.GaussianBlur(1.2)))
print('bg color',bg,'bg frac',isbg.mean())

# tách base đầu / thân, chồng lấn feather quanh y=400
for name,(y0,y1) in {'headBase':(0,438),'bodyBase':(372,640)}.items():
    m=Image.new('L',(W,H),0); d=ImageDraw.Draw(m); d.rectangle([0,y0,W,y1],fill=255)
    m=m.filter(ImageFilter.GaussianBlur(10))
    rgba=np.dstack([blended,np.minimum(np.asarray(m),char_alpha)]).astype(np.uint8)
    img=Image.fromarray(rgba,'RGBA'); bbox=img.getchannel('A').getbbox()
    img.crop(bbox).save(out/f'{name}.webp',quality=92,method=6); print(name,bbox)

# --- mắt: lòng trắng+mi (tròng bị lấp trắng) và tròng riêng ---
eyes={'L':(254,252),'R':(367,252)}
for side,(cx,cy) in eyes.items():
    # eye white part
    white=np.full_like(arr,[255,243,232])
    darkm=np.clip(((255-arr.mean(2))-80)*3,0,255)/255
    darkm[:cy-13,:]=0
    white=arr*darkm[...,None]+white*(1-darkm[...,None])
    almond=feather_mask(lambda d,cx=cx,cy=cy: d.polygon([(cx-36,cy+3),(cx-19,cy-14),(cx+17,cy-15),(cx+36,cy-3),(cx+19,cy+14),(cx-17,cy+15)],fill=255),2.5)
    rgba=np.dstack([white,np.asarray(almond)]).astype(np.uint8)
    img=Image.fromarray(rgba,'RGBA'); bbox=img.getchannel('A').getbbox()
    img.crop(bbox).save(out/f'eyeWhite{side}.webp',quality=95,method=6); print('eyeWhite'+side,bbox)
    iris_mask=feather_mask(lambda d,cx=cx,cy=cy: d.ellipse([cx-19,cy-20,cx+19,cy+20],fill=255),1.5)
    save_part(f'iris{side}',iris_mask)

# --- tóc mai: polygon hai lọn trước vai ---
lockL=lockL_poly
lockR=lockR_poly
save_part('lockL',feather_mask(lambda d: d.polygon(lockL,fill=255),3),clip_char=True)
save_part('lockR',feather_mask(lambda d: d.polygon(lockR,fill=255),3),clip_char=True)

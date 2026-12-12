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

# --- base: xóa ngũ quan bằng da mịn (nội suy màu da quanh vùng) ---
mask=np.zeros((H,W),np.uint8)
mm=Image.new('L',(W,H),0); d=ImageDraw.Draw(mm)
for box in [(238,206,294,234),(336,206,394,234),      # mày
            (228,238,294,286),(336,238,404,286),      # mắt
            (284,318,348,346)]:                       # miệng
    d.rounded_rectangle(box,radius=16,fill=255)
mask=np.asarray(mm.filter(ImageFilter.GaussianBlur(2)))>40
base=arr.copy()
# da mặt mịn: gradient dọc lấy mẫu cột giữa trán/cằm
stops=[(150,np.array([254,228,208],np.float32)),(230,np.array([254,224,203],np.float32)),(300,np.array([253,219,197],np.float32)),(360,np.array([252,216,193],np.float32)),(395,np.array([250,214,194],np.float32))]
ys,xs=np.where(mask)
for y,x in zip(ys,xs):
    for (y0,c0),(y1,c1) in zip(stops,stops[1:]):
        if y0<=y<=y1:
            t=(y-y0)/(y1-y0); col=c0*(1-t)+c1*t; break
    else: col=stops[-1][1]
    shade=1-abs(x-320)/900
    base[y,x]=col*shade
blurred=np.asarray(im.filter(ImageFilter.GaussianBlur(26))).astype(np.float32)
base=base
base_img=Image.fromarray(base.astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
# chỉ lấy vùng mask đã feather, ngoài giữ gốc
msoft=np.clip(np.asarray(mm.filter(ImageFilter.GaussianBlur(8))).astype(np.float32)/255*1.7,0,1)
blended=(np.asarray(base_img).astype(np.float32)*msoft[...,None]+arr*(1-msoft[...,None]))
base_final=Image.fromarray(blended.astype(np.uint8))
base_final.save('/tmp/rig-base-check.png')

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
    white=arr.copy()
    mm=Image.new('L',(W,H),0); d=ImageDraw.Draw(mm)
    d.ellipse([cx-20,cy-21,cx+20,cy+21],fill=255)
    m=np.asarray(mm)>40
    white[m]=[252,244,238]
    almond=feather_mask(lambda d,cx=cx,cy=cy: d.ellipse([cx-40,cy-25,cx+40,cy+25],fill=255),2)
    rgba=np.dstack([white,np.asarray(almond)]).astype(np.uint8)
    img=Image.fromarray(rgba,'RGBA'); bbox=img.getchannel('A').getbbox()
    img.crop(bbox).save(out/f'eyeWhite{side}.webp',quality=95,method=6); print('eyeWhite'+side,bbox)
    iris_mask=feather_mask(lambda d,cx=cx,cy=cy: d.ellipse([cx-21,cy-22,cx+21,cy+22],fill=255),1.5)
    save_part(f'iris{side}',iris_mask)

# --- mày + miệng: alpha theo độ đậm ---
dark=(255-arr.mean(2))
for side,box in {'L':(228,204,294,234),'R':(332,204,400,234)}.items():
    a=np.zeros((H,W),np.float32)
    x0,y0,x1,y1=box
    a[y0:y1,x0:x1]=np.clip((dark[y0:y1,x0:x1]-95)*3.4,0,255)
    save_part(f'brow{side}',Image.fromarray(a.astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)),rgb=np.full_like(arr,[74,52,40]))
a=np.zeros((H,W),np.float32)
sub=arr[318:344,282:346]
redness=sub[:,:,0]-sub[:,:,2]
a[318:344,282:346]=np.clip((redness-36)*5,0,255)
save_part('mouth',Image.fromarray(a.astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)))

# --- tóc mai: polygon hai lọn trước vai ---
lockL=[(168,300),(222,292),(226,430),(210,560),(188,620),(158,596),(176,500),(158,410)]
lockR=[(472,300),(418,292),(414,430),(430,560),(452,620),(482,596),(464,500),(482,410)]
save_part('lockL',feather_mask(lambda d: d.polygon(lockL,fill=255),3),clip_char=True)
save_part('lockR',feather_mask(lambda d: d.polygon(lockR,fill=255),3),clip_char=True)

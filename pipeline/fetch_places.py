"""Fetches the raw data of the real places on Earth for places.py. Only the parts of the big public files that are needed are read.

    python3 pipeline/fetch_places.py RAW [place ...]
    python3 pipeline/places.py RAW public/data/places [place ...]

Buildings, streets, water and land: Overture Maps (mostly OpenStreetMap). Pictures: Copernicus Sentinel-2. Heights: Terrain Tiles.
Needs numpy, pillow, pyarrow, pyproj, rasterio, requests, shapely. Overture keeps only its latest releases: set R to a current one."""
import io, math, os, pickle, re, struct, sys, threading
from concurrent.futures import ThreadPoolExecutor
import numpy as np, pyarrow.compute as pc, pyarrow.parquet as pq, rasterio, requests
from PIL import Image
from rasterio.transform import from_bounds
from rasterio.warp import reproject, Resampling
from places import PLACES

RAW = sys.argv[1]
P = {n: p[0] for n, p in PLACES.items()}
THEMES = dict(building='theme=buildings/type=building/', part='theme=buildings/type=building_part/', segment='theme=transportation/type=segment/', water='theme=base/type=water/', land_use='theme=base/type=land_use/', land='theme=base/type=land/')
INDEX = {}

# --- buildings, streets, water, land -----------------------------------------------------------
B='https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'; R='release/2026-12-16.0/'
L=threading.local()
def s():
    if not hasattr(L,'s'): L.s=requests.Session()
    return L.s
def rng(k,a,b=None):
    for i in range(6):
        try:
            r=s().get(B+k,headers={'Range':f'bytes={a}-{b}' if b is not None else f'bytes={a}'},timeout=60)
            if r.status_code==206: return r.content,int(r.headers['Content-Range'].split('/')[1])
        except Exception as e: err=e
    raise OSError(k)
def keys(p):
    out=[];tok=''
    while 1:
        t=s().get(B,params={'list-type':2,'prefix':R+p,**({'continuation-token':tok} if tok else {})}).text
        out+=re.findall('<Key>([^<]*parquet)',t)
        m=re.search('<NextContinuationToken>([^<]*)',t)
        if not m: return out
        tok=m[1]
def foot(k):
    d,n=rng(k,-1500000)
    m=struct.unpack('<I',d[-8:-4])[0]
    if m+8>len(d): d,n=rng(k,-(m+8))
    md=pq.read_metadata(io.BytesIO(b'PAR1'+d[-(m+8):]))
    g=[]
    for i in range(md.num_row_groups):
        rg=md.row_group(i);st={}
        for c in range(rg.num_columns):
            q=rg.column(c)
            if q.path_in_schema in('bbox.xmin','bbox.xmax','bbox.ymin','bbox.ymax'):
                st[q.path_in_schema[5:]]=(q.statistics.min,q.statistics.max)
        g.append((st['xmin'][0],st['xmax'][1],st['ymin'][0],st['ymax'][1]))
    return dict(k=k,n=n,g=g,foot=d[-(m+8):])
def box(lat,lon,km):
    a=km/111.32;o=a/math.cos(math.radians(lat));return lon-o,lon+o,lat-a,lat+a
COL=dict(building=['geometry','bbox','height','num_floors','min_height','roof_shape','roof_height','facade_color','roof_color','has_parts','names','subtype','class','id','is_underground','roof_direction'],
 part=['geometry','bbox','height','num_floors','min_height','roof_shape','roof_height','facade_color','roof_color','facade_material','building_id','is_underground','roof_direction'],
 segment=['geometry','bbox','subtype','class','road_flags','rail_flags'],water=['geometry','bbox','subtype','class'],land_use=['geometry','bbox','subtype','class'],land=['geometry','bbox','subtype','class'])
class F(io.RawIOBase):
    def __init__(s,n,foot): s.n=n;s.foot=foot;s.p=0;s.seg=[(n-len(foot),foot)]
    def readable(s):return True
    def seekable(s):return True
    def tell(s):return s.p
    def seek(s,o,w=0): s.p=o if w==0 else s.p+o if w==1 else s.n+o; return s.p
    def readinto(s,b):
        for a,d in s.seg:
            if a<=s.p and s.p+len(b)<=a+len(d):
                o=s.p-a;b[:]=d[o:o+len(b)];s.p+=len(b);return len(b)
        d,_=rng(s.k,s.p,s.p+len(b)-1);b[:len(d)]=d;s.p+=len(d);return len(d)
def rg(t,f,i,b):
    x=F(f['n'],f['foot']);x.k=f['k'];pf=pq.ParquetFile(x,pre_buffer=False)
    m=pf.metadata.row_group(i);want=[m.column(c) for c in range(m.num_columns) if m.column(c).path_in_schema.split('.')[0] in COL[t]]
    rs=sorted((c.dictionary_page_offset if c.has_dictionary_page else c.data_page_offset,c.total_compressed_size) for c in want)
    j=[]
    for a,l in rs:
        if j and a-j[-1][1]<200000: j[-1][1]=max(j[-1][1],a+l)
        else: j.append([a,a+l])
    for a,e in j: x.seg.append((a,rng(f['k'],a,e-1)[0]))
    tb=pf.read_row_group(i,columns=[c for c in COL[t] if c in pf.schema_arrow.names])
    q=lambda n:pc.struct_field(tb['bbox'],n)
    k=pc.and_(pc.and_(pc.less(q('xmin'),b[1]),pc.greater(q('xmax'),b[0])),pc.and_(pc.less(q('ymin'),b[3]),pc.greater(q('ymax'),b[2])))
    return tb.filter(k).to_pylist()
def one(t,n,km):
    b=box(*P[n],km)
    r=[]
    for f in INDEX[t]:
        for i,g in enumerate(f['g']):
            if g[0]<b[1] and g[1]>b[0] and g[2]<b[3] and g[3]>b[2]: r+=rg(t,f,i,b)
    pickle.dump(r,open(f'{RAW}/{n}.{t}.pkl','wb'));return n,t,len(r)

# --- pictures from space and heights -----------------------------------------------------------
S='https://sentinel-cogs.s3.us-west-2.amazonaws.com/'
def mgrs(lat,lon,dz=0):
    z=int((lon+180)//6)+1+dz;band='CDEFGHJKLMNPQRSTUVWX'[int((lat+80)//8)]
    from pyproj import Transformer
    e,n=Transformer.from_crs(4326,32600+z if lat>=0 else 32700+z,always_xy=True).transform(lon,lat)
    col=['STUVWXYZ','ABCDEFGH','JKLMNPQR'][z%3][max(0,min(7,int(e//100000)-1))]
    rows='ABCDEFGHJKLMNPQRSTUV';row=rows[(int(n//100000)+(0 if z%2 else 5))%20]
    return z,band,col+row
def ls(p,k=5):
    try: t=requests.get(S,params={'list-type':2,'prefix':p,'delimiter':'/'},timeout=30).text
    except Exception:
        if k: return ls(p,k-1)
        raise
    return re.findall('<Prefix>([^<]+/)</Prefix>',t)[0:]
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',GDAL_HTTP_MAX_RETRY='4')
def crop(sc,lat,lon,km,px):
    name=sc.rstrip('/').split('/')[-1]
    crs=f'+proj=aeqd +lat_0={lat} +lon_0={lon} +datum=WGS84 +units=m';r=km*1000
    out=np.zeros((3,px,px),np.uint8)
    with rasterio.open('/vsicurl/'+S+sc+'TCI.tif') as d:
        for i in range(3): reproject(rasterio.band(d,i+1),out[i],dst_transform=from_bounds(-r,-r,r,r,px,px),dst_crs=crs,resampling=Resampling.cubic if km<8 else Resampling.average)
    return out.transpose(1,2,0)
def clearest(n):
    lat,lon=P[n];z,b,sq=mgrs(lat,lon);c=[]
    yrs=[(y,m) for y in(2026,2025) for m in range(1,13)]
    for y,m in yrs:
        for s in ls(f'sentinel-s2-l2a-cogs/{z}/{b}/{sq}/{y}/{m}/'):
            if s.count('/')>=7: c.append(s)
    def meta(s):
        try:
            j=requests.get(S+s+s.rstrip('/').split('/')[-1]+'.json',timeout=30).json()['properties'];return j.get('eo:cloud_cover',100),j.get('s2:nodata_pixel_percentage',j.get('sentinel:data_coverage',0)),s,j.get('view:sun_elevation',0)
        except Exception:return 100,0,s,0
    with ThreadPoolExecutor(16) as ex: M=sorted(ex.map(meta,c))
    M=[m for m in M if m[0]<4][:40]; M.sort(key=lambda m:-m[3])
    # of the clear ones: the sunniest whose crop is whole and has few white pixels
    best=None
    for m in M[:6]:
        try:a=crop(m[2],lat,lon,3,200)
        except Exception as e:print(n,repr(e)[:80]);continue
        bad=(a.max(2)==0).mean()*5+(a.min(2)>235).mean()*3
        if best is None or bad<best[0]-.005: best=(bad,m)
    if not best: raise SystemExit(f'no clear picture of {n}')
    return best[1][2]
H='https://elevation-tiles-prod.s3.amazonaws.com/terrarium/'
def scenes(lat,lon,want='',dz=0):
    z,b,sq=mgrs(lat,lon,dz);c=[]
    for y,m in ([(int(want[:4]),int(want[4:6]))] if want else [])+[(y,m) for y in(2026,2025) for m in range(1,13)]:
        c+=[s for s in ls(f'sentinel-s2-l2a-cogs/{z}/{b}/{sq}/{y}/{m}/') if s.count('/')>=7]
        if want and any(want in s for s in c): return [s for s in c if want in s]
    def meta(s):
        try:return requests.get(S+s+s.rstrip('/').split('/')[-1]+'.json',timeout=30).json()['properties'].get('eo:cloud_cover',100),s
        except Exception:return 100,s
    with ThreadPoolExecutor(12) as ex:return [s for _,s in sorted(ex.map(meta,c))][:7]
def heights(lat,lon,km,n,z):
    ky=111132.95-559.85*math.cos(2*math.radians(lat))
    kx=111412.88*math.cos(math.radians(lat))-93.5*math.cos(3*math.radians(lat))
    r=km*1000;g=np.linspace(-r,r,n);X,Y=np.meshgrid(lon+g/kx,lat-g/ky)
    px=(X+180)/360*2**z*256;s=np.sin(np.radians(Y));py=(.5-np.log((1+s)/(1-s))/(4*np.pi))*2**z*256
    x0,x1,y0,y1=[int(v//256) for v in(px.min()-1,px.max()+1,py.min()-1,py.max()+1)]
    A=np.zeros(((y1-y0+1)*256,(x1-x0+1)*256),np.float32)
    def t(k):
        x,y=k;a=np.asarray(Image.open(io.BytesIO(requests.get(f'{H}{z}/{x}/{y}.png',timeout=40).content)).convert('RGB')).astype(np.float32)
        A[(y-y0)*256:(y-y0+1)*256,(x-x0)*256:(x-x0+1)*256]=a[...,0]*256+a[...,1]+a[...,2]/256-32768
    with ThreadPoolExecutor(8) as ex:list(ex.map(t,[(x,y) for x in range(x0,x1+1) for y in range(y0,y1+1)]))
    fx=px-x0*256-.5;fy=py-y0*256-.5;i=np.floor(fx).astype(int);j=np.floor(fy).astype(int);u=fx-i;v=fy-j
    return (A[j,i]*(1-u)+A[j,i+1]*u)*(1-v)+(A[j+1,i]*(1-u)+A[j+1,i+1]*u)*v
def pictures(n):
    lat,lon=P[n];base=clearest(n);d=base.rstrip('/').split('_')[2]
    Image.fromarray(crop(base,lat,lon,3,600)).save(f'{RAW}/{n}.near.png')
    out=crop(base,lat,lon,14,800);r=14000;tries=0
    while tries<7 and (out.max(2)==0).mean()>.004:
        tries+=1;yy,xx=np.nonzero(out.max(2)==0)
        # the empty dot farthest from the edge of the gap
        k=np.random.default_rng(tries).choice(len(yy),min(len(yy),200));m=np.argmin(((yy[k][:,None]-yy[k][None])**2+(xx[k][:,None]-xx[k][None])**2).sum(1));j,i=yy[k][m],xx[k][m]
        la=lat+(400-j)/400*r/111000;lo=lon+(i-400)/400*r/(111320*math.cos(math.radians(lat)))
        for s in (scenes(la,lo,d) if tries<3 else [])+scenes(la,lo,'',[0,-1,1][tries%3]):
            a=crop(s,lat,lon,14,800);hole=(out.max(2)==0)&(a.max(2)>0)
            if hole.mean()<.002 or (out.max(2)==0).mean()<.004: continue
            both=(out.max(2)>0)&(a.max(2)>0);a=a.astype(np.float32)
            if both.sum()>200: a*=np.clip(out[both].mean(0)/np.maximum(1,a[both].mean(0)),.7,1.4)
            out[hole]=np.clip(a,1,255).astype(np.uint8)[hole]
    Image.fromarray(out).save(f'{RAW}/{n}.far.png')
    np.savez(f'{RAW}/{n}.hgt.npz',near=heights(lat,lon,2.4,97,14),far=heights(lat,lon,14,161,11))

if __name__=='__main__':
    os.makedirs(RAW,exist_ok=True)
    ns=sys.argv[2:] or list(P)
    with ThreadPoolExecutor(24) as ex:
        for t,p in THEMES.items(): INDEX[t]=list(ex.map(foot,keys(p)))
    with ThreadPoolExecutor(8) as ex:
        for x in [ex.submit(one,t,n,2 if t in('building','part','land') else 3) for n in ns for t in THEMES]: print(*x.result())
    with ThreadPoolExecutor(4) as ex:
        for n,_ in zip(ns,ex.map(pictures,ns)): print(n,'pictures and heights')

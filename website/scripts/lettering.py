# /// script
# dependencies = ["shapely", "fonttools"]
# ///
"""Draws the hand-lettered titles in src/lib/landing/lettering. Only draws what is missing.

    uv run scripts/lettering.py <Schibsted Grotesk Black Italic, static .ttf>

The font is free (OFL): https://fonts.google.com/specimen/Schibsted+Grotesk
A drawing is found by the text it shows, so it has to match the text in packages/i18n exactly.
"""
import json,math,random,re,subprocess,sys,unicodedata
from pathlib import Path
from shapely.geometry import Polygon,LineString,box
from shapely import affinity
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
OUT=Path(__file__).parent.parent/"src/lib/landing/lettering"
R=random.Random(); INK="#120e16"
def dense(pts,step=9):
    out=[]
    for (x0,y0),(x1,y1) in zip(pts,pts[1:]):
        n=max(1,int(math.hypot(x1-x0,y1-y0)/step)); out+=[(x0+(x1-x0)*i/n,y0+(y1-y0)*i/n) for i in range(n)]
    return out+[pts[-1]]
def wob(pts,amp,step=9):
    p=dense(pts,step); ph=[R.uniform(0,6.3) for _ in range(3)]; s=0; out=[]
    for i,(x,y) in enumerate(p):
        a=p[max(i-1,0)]; b=p[min(i+1,len(p)-1)]; dx,dy=b[0]-a[0],b[1]-a[1]; L=math.hypot(dx,dy) or 1
        s+=math.hypot(x-a[0],y-a[1]); n=amp*(.6*math.sin(s/47+ph[0])+.3*math.sin(s/19+ph[1])+.15*math.sin(s/7+ph[2]))
        out.append((x-dy/L*n,y+dx/L*n))
    return out
def d(pts): return "M"+"L".join(f"{x:.1f} {y:.1f}" for x,y in pts)+"Z"
def ribbon(pts,w,color=INK,amp=3.4,step=9):
    p=wob(pts,amp,step); ph=R.uniform(0,6); A=[];B=[]
    for i,(x,y) in enumerate(p):
        a=p[max(i-1,0)]; b=p[min(i+1,len(p)-1)]; dx,dy=b[0]-a[0],b[1]-a[1]; L=math.hypot(dx,dy) or 1
        h=w/2*(1+.35*math.sin(i/5+ph))*(.6 if i in(0,len(p)-1) else 1)
        A.append((x-dy/L*h,y+dx/L*h)); B.append((x+dy/L*h,y-dx/L*h))
    return f'<path fill="{color}" d="{d(A+B[::-1])}"/>'
def outline(pts,w,amp=3.4,color=INK):
    loop=list(pts)+[pts[0],pts[1]]; a,b=loop[-2],loop[-1]; loop[-1]=(a[0]+(b[0]-a[0])*.18,a[1]+(b[1]-a[1])*.18)
    return ribbon(loop,w,color,amp)+(ribbon(loop,w*.28,color,amp*1.9) if w>=6 else '')
def hatch(P,color,gap=14,w=4,slope=-1.3):
    P=P.buffer(-4); out=""
    if P.is_empty: return out
    x0,y0,x1,y1=P.bounds; c=min(y0-slope*x0,y0-slope*x1); end=max(y1-slope*x0,y1-slope*x1)
    while c<end:
        c+=gap*R.uniform(.7,1.5); g=LineString([(x0,slope*x0+c),(x1,slope*x1+c)]).intersection(P)
        for s in getattr(g,"geoms",[g]):
            if s.length>12 and R.random()<.8: out+=ribbon(list(s.coords),w*R.uniform(.6,1.3),color,1.4)
    return out
def svg(x0,y0,w,h,b): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0:.0f} {y0:.0f} {w:.0f} {h:.0f}">{b}</svg>'
# the font's own letters, cut out and inked by hand
F=TTFont(sys.argv[1]); GS=F.getGlyphSet(); CM=F.getBestCmap(); U=F['head'].unitsPerEm
def rings(ch):
    pen=DecomposingRecordingPen(GS); GS[CM[ord(ch)]].draw(pen); out=[];cur=[]
    for op,a in pen.value:
        if op=='moveTo': cur=[a[0]]
        elif op=='lineTo': cur.append(a[0])
        elif op=='qCurveTo':
            pts=list(a); on=[]
            for i in range(len(pts)-1):
                c=pts[i]; e=pts[i+1] if i==len(pts)-2 else ((pts[i][0]+pts[i+1][0])/2,(pts[i][1]+pts[i+1][1])/2); on.append((c,e))
            for c,e in on:
                s=cur[-1]; cur+=[((1-t)**2*s[0]+2*t*(1-t)*c[0]+t*t*e[0],(1-t)**2*s[1]+2*t*(1-t)*c[1]+t*t*e[1]) for t in (.2,.4,.6,.8,1)]
        elif op=='curveTo':
            s=cur[-1];p,q,e=a; cur+=[tuple((1-t)**3*s[k]+3*t*(1-t)**2*p[k]+3*t*t*(1-t)*q[k]+t**3*e[k] for k in(0,1)) for t in (.2,.4,.6,.8,1)]
        elif op in('closePath','endPath') and len(cur)>2:
            if cur[0]==cur[-1]: cur.pop()
            out.append(cur)
    return out
def lettering(lines,color,size,lw,jitter=1,shade=None,lead=.86):
    body='';mx=0;my=0
    for li,line in enumerate(lines):
        x=0;base=size*(li*lead+.95)
        for ch in line:
            if ch==' ': x+=size*.24; continue
            g=GS[CM[ord(ch)]]; s=size/U*R.uniform(1-.07*jitter,1+.09*jitter); rot=R.uniform(-5,5)*jitter; dy=R.uniform(-.03,.03)*size*jitter
            rs=[[(px*s,-py*s) for px,py in r] for r in rings(ch)]
            allp=Polygon(max(rs,key=lambda r:abs(Polygon(r).area))); o=allp.centroid
            T=lambda r:[(px+x,py+base+dy) for px,py in affinity.rotate(Polygon(r),rot,origin=o).exterior.coords[:-1]]
            rs=[T(r) for r in rs]; col=color
            off=size*.018
            body+=f'<path fill="{col}" fill-rule="evenodd" d="{"".join(d([(a+off,b-off) for a,b in wob(r+[r[0]],1.6,7)]) for r in rs)}"/>'
            if shade:
                P=Polygon(max(rs,key=lambda r:Polygon(r).area)).buffer(0)
                for r in rs:
                    q=Polygon(r).buffer(0)
                    if q.area<P.area*.98 and P.contains(q.representative_point()): P=P.difference(q)
                x0,y0,x1,y1=P.bounds
                body+=hatch(P.intersection(box(x0,y0+(y1-y0)*.55,x1,y1)),shade,gap=size*.06,w=size*.018)
            for r in rs: body+=outline(r,lw,2.2)
            x+=g.width*size/U+lw*.35; mx=max(mx,x)
        my=base
    return svg(-size*.08,-size*.1,mx+size*.16,my+size*.42,body)

def slug(text): return re.sub(r"[^a-z0-9]+","-",unicodedata.normalize("NFD",text).encode("ascii","ignore").decode().lower()).strip("-")

PINK=dict(color="#ff2e88",shade="#a3125f"); CYAN=dict(color="#33e6da",shade="#12a79d"); YELLOW=dict(color="#ffc530",shade="#d9820f")
BIG=dict(size=300,lw=12); MEDIUM=dict(size=240,lw=11)
TITLES=[
    (["Puxe a","alavanca."],PINK|BIG), (["Pull the","lever."],PINK|BIG),
    (["Em breve,","na web."],PINK|BIG), (["Soon,","on the web."],PINK|BIG),
    (["Junte 5","Zé Gotinhas."],CYAN|MEDIUM), (["Collect 5","Zé Gotinhas."],CYAN|MEDIUM),
    (["Dou três","na Amy."],YELLOW|MEDIUM), (["I'll give 3","for Amy."],YELLOW|MEDIUM),
    (["Capricha","no perfil."],PINK|MEDIUM), (["Dress up","your profile."],PINK|MEDIUM),
    (["Gira aê."],CYAN|BIG), (["Take a spin."],CYAN|BIG),
    (["Como jogar."],CYAN|BIG), (["How to play."],CYAN|BIG),
    (["Comandos."],PINK|BIG), (["Commands."],PINK|BIG),
    (["Crie sua","conta."],PINK|BIG), (["Make your","account."],PINK|BIG),
    (["Ah, é você."],CYAN|BIG), (["Oh, it's you."],CYAN|BIG),
    (["Abra seu","e-mail."],CYAN|BIG), (["Check your","email."],CYAN|BIG),
    (["Só mais","uma coisa."],CYAN|BIG), (["One more","thing."],CYAN|BIG),
    (["Quem é","você?"],CYAN|BIG), (["Who are","you?"],CYAN|BIG),
    (["Escolha","seu @."],PINK|BIG), (["Pick","your @."],PINK|BIG),
    (["Escolha","sua foto."],PINK|BIG), (["Pick your","photo."],PINK|BIG),
    (["Pode girar."],CYAN|BIG), (["You're in."],CYAN|BIG),
    (["Na fila."],CYAN|BIG), (["In line."],CYAN|BIG),
    (["Desta vez","não."],PINK|BIG), (["Not this","time."],PINK|BIG),
]
WORDS=["Tem card de","dinossauro,","drag queen,","capacitor,","Saci,","Monster,","brainrot","e do Vasco.",
    "Pull cards of","dinosaurs,","drag queens,","capacitors,","and Vasco."]
drawings=[(lines,style) for lines,style in TITLES]+[([w],dict(color="#ffffff",size=150,lw=7,jitter=.7)) for w in WORDS]

for lines,style in drawings:
    name=slug(" ".join(lines)); file=OUT/f"{name}.svg"
    if file.exists(): continue
    R.seed(name)
    drawn=lettering(lines,**style)
    # words change color when picked, so they are used as <use href="file.svg#word">
    if style["color"]=="#ffffff": drawn=re.sub(r"(<svg[^>]*>)(.*)</svg>",r'\1<g id="word">\2</g></svg>',drawn.replace("#ffffff","currentColor"),flags=re.S)
    file.write_text(drawn)
    subprocess.run(["bunx","svgo","--multipass","-p","0","--config",str(Path(__file__).parent/"svgo.config.mjs"),str(file)],check=True,stdout=subprocess.DEVNULL)
    print("drew",file.name)
(OUT/"boxes.json").write_text(json.dumps({f.stem:re.search(r'viewBox="([^"]+)"',f.read_text())[1] for f in sorted(OUT.glob("*.svg"))},indent="\t")+"\n")

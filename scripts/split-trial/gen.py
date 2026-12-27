# Computer-made bands (General MIDI samples) with a known answer for one named instrument.
import mido, random, json, subprocess, sys, os, numpy as np, soundfile as sf
out=sys.argv[1]; os.makedirs(out+'/mix',exist_ok=True); SR=44100; SF='/usr/share/sounds/sf2/FluidR3_GM.sf2'
SCALE=[0,2,4,5,7,9,11]; CH=[(2,'m'),(7,'7'),(0,'M'),(9,'m')]; IV={'m':[0,3,7,10],'7':[0,4,7,10],'M':[0,4,7,11]}
def line(rng,lo,hi,bars,beat,rest=.12,key=0):
    pool=[p for p in range(lo,hi+1) if (p-key)%12 in SCALE]; i=len(pool)//2; t=0; end=bars*4; ns=[]
    while t<end-1:
        d=rng.choice([.5,.5,.5,1,1,1.5,2])
        if rng.random()>rest:
            i=max(0,min(len(pool)-1,i+rng.choice([-3,-2,-1,-1,1,1,2,3]))); ns.append((t*beat,(t+d*.92)*beat,pool[i]))
        t+=d
    return ns
def comp(bars,beat,base,pat,key=0):
    ns=[]
    for b in range(bars):
        r,q=CH[b%4]
        for st,d in pat:
            for iv in IV[q]: ns.append(((4*b+st)*beat,(4*b+st+d)*beat,base+(r+key+iv)%12))
    return ns
def bass(bars,beat,key=0):
    return [((4*b+k)*beat,(4*b+k+.9)*beat,36+(CH[b%4][0]+key+IV[CH[b%4][1]][k])%12) for b in range(bars) for k in range(4)]
def drums(bars,beat):
    ns=[]
    for b in range(bars*4):
        ns+= [(b*beat,(b+.2)*beat,51),((b+.5)*beat,(b+.6)*beat,42)]+([(b*beat,(b+.2)*beat,38)] if b%2 else [(b*beat,(b+.2)*beat,36)])
    return ns
def render(ns,prog,vel,path,drum=False):
    m=mido.MidiFile(ticks_per_beat=960); tr=mido.MidiTrack(); m.tracks.append(tr); ch=9 if drum else 0
    if not drum: tr.append(mido.Message('program_change',program=prog,channel=0))
    ev=sorted([(a,1,p) for a,_,p in ns]+[(b,0,p) for _,b,p in ns]); last=0
    for t,on,p in ev:
        k=round(t*1920); tr.append(mido.Message('note_on' if on else 'note_off',note=p,velocity=vel if on else 0,channel=ch,time=k-last)); last=k
    m.save(path+'.mid'); subprocess.run(['fluidsynth','-ni','-q','-g','0.5','-r',str(SR),'-F',path+'.wav',SF,path+'.mid'],check=True,stdout=subprocess.DEVNULL)
    return sf.read(path+'.wav')[0]
G=dict(trumpet=56,saxophone=65,violin=40,cello=42,flute=73,piano=0,guitar=25,organ=16,bass=32,clarinet=71,eguitar=27)
beat=60/126; bars=15
# name, target stem, [(instrument, notes, loudness)], target first
def clips():
    r=random.Random
    two=((0,.9),(2.5,.9)); four=((0,.8),(1,.8),(2,.8),(3,.8))
    yield 'trumpet_quartet','trumpet',[('trumpet',line(r(1),62,81,bars,beat),1),('piano',comp(bars,beat,55,two),.6),('bass',bass(bars,beat),.6),('drums',drums(bars,beat),.4)]
    yield 'sax_organ','saxophone',[('saxophone',line(r(2),55,76,bars,beat),1),('organ',comp(bars,beat,55,((0,3.8),)),.45),('bass',bass(bars,beat),.6),('drums',drums(bars,beat),.4)]
    yield 'cello_under_violin','cello',[('cello',line(r(3),43,62,bars,beat),.8),('violin',line(r(4),67,88,bars,beat),1),('piano',comp(bars,beat,55,two),.5)]
    yield 'sax_under_trumpet','saxophone',[('saxophone',line(r(5),55,72,bars,beat),.75),('trumpet',line(r(6),67,82,bars,beat),1),('guitar',comp(bars,beat,52,four),.5),('bass',bass(bars,beat),.6),('drums',drums(bars,beat),.4)]
    yield 'clarinet_flute','clarinet',[('clarinet',line(r(7),55,74,bars,beat),.8),('flute',line(r(8),74,91,bars,beat),1),('piano',comp(bars,beat,52,two),.6),('bass',bass(bars,beat),.6)]
key={}
for name,target,parts in clips():
    mix=0
    for inst,ns,g in parts:
        y=render(ns,G.get(inst,0),100,f'{out}/_x',inst=='drums')[:int(30*SR)]
        y=np.pad(y,((0,int(30*SR)-len(y)),(0,0))); y=y/np.sqrt((y**2).mean())*.08*g
        if inst==target: sf.write(f'{out}/{name}.dry.wav',y,SR); key[name]=dict(target=target,notes=[(round(a,4),round(b,4),p) for a,b,p in ns if a<29.5])
        mix=mix+y
    sf.write(f'{out}/mix/{name}.wav',mix*min(1,.9/abs(mix).max()),SR)
json.dump(key,open(out+'/key.json','w'))

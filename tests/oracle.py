import json,math,itertools,sys,time
from functools import lru_cache
D=sys.argv[1]
model=json.load(open(D+'/data/model.json'))
def P(w,div=25):
    x=[1,w['noise']/100,w['turbulence']/100,w['range']/div]
    return 1/(1+math.exp(-sum(a*b for a,b in zip(x,model['w']))))
def plan(m,div=25,trace=None,probs=None):
    W=m['windows'];N=len(W);v={p['id']:p['value'] for p in m['packets']}
    q=probs or [P(w,div) for w in W]
    sets=[(set(s['requires']),(trace if (trace is not None and s['id']=='Trace') else s['bonus'])) for s in m['sets']]
    def score(h): return sum(v[p] for p in h)+sum(b for r,b in sets if r<=h)
    @lru_cache(None)
    def V(i,e,st):
        if i==N: return score(dict(st)['Ice'])
        return choose(i,e,st)[0][1]
    def opts(i,e,st):
        w=W[i];d=dict(st);out=[('WAIT',V(i+1,e,st),0,None,None)]
        if w['cost']<=e:
            for p in d[w['sender']]-d[w['receiver']]:
                d2=dict(d);d2[w['receiver']]=d[w['receiver']]|{p}
                s=V(i+1,e-w['cost'],tuple(sorted(d2.items())));f=V(i+1,e-w['cost'],st)
                out.append((p,q[i]*s+(1-q[i])*f,w['cost'],s,f))
        return out
    def choose(i,e,st):
        o=opts(i,e,st);mx=max(a[1] for a in o)
        near=sorted([a for a in o if a[1]>=mx-1e-6],key=lambda a:(a[2],a[0]))
        return near+sorted([a for a in o if a[1]<mx-1e-6],key=lambda a:-a[1])
    st=tuple(sorted((n,frozenset(p['id'] for p in m['packets'] if p['source']==n)) for n in m['nodes']))
    c=choose(0,m['energy'],st)
    return c,V.cache_info().currsize,q
def cal(m,n,t):
    a,b=m['clocks'][n];return 20000*(t-a)/(b-a)
def recon(m):
    pk={p['id']:p for p in m['packets']};T=[cal(m,'Kite',t) for t in pk['TX']['peaks']]
    out=[]
    for x in m['grid']:
     for y in m['grid']:
      for d in m['delays']:
        res=[]
        for pid,n in(('B','Bell'),('M','Moth')):
            o=[cal(m,n,t) for t in pk[pid]['peaks']]
            sh=d+1000*(math.dist((x,y),m['nodes']['Kite'])+math.dist((x,y),m['nodes'][n]))/m['speed']
            c=[]
            for ix in itertools.combinations(range(len(o)),3):
                r=[o[i]-t-sh for i,t in zip(ix,T)]
                if max(map(abs,r))<=m['tolerance']: c.append((sum(a*a for a in r),ix,r))
            if not c: break
            res.append(min(c))
        else: out.append((math.sqrt((res[0][0]+res[1][0])/6),d,x,y,res[0][1],res[1][1],[round(z,2) for z in res[0][2]+res[1][2]]))
    return sorted(out)
for f in('mission','mirror'):
    m=json.load(open(f'{D}/data/{f}.json'));print('==',f)
    for div in(25,20):
        t=time.time();c,n,q=plan(m,div);print('range/',div,'states',n,round(time.time()-t,2),'s q',[round(z,3) for z in q]);[print('  ',a) for a in c]
    r=recon(m);print('fits',len(r),{z[1]==0 for z in r});[print('  ',z) for z in r]
    print('8154->',cal(m,'Bell',8154),'11820->',cal(m,'Kite',11820))

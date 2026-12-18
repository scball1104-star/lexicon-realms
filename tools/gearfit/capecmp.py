"""Cape poke by build for the moving and standing clips (first clip = class idle, Walk_Loop, Jog_Fwd_Loop), summed
over classes, from two audit JSONs: python tools/gearfit/capecmp.py before.json after.json"""
import json, sys
B = ['Slim', 'Fit', 'Strong', 'Stout']
def load(p):
    out = {}
    for r in json.load(open(p)):
        s = r['spec']
        if 'npc' in s or s.get('legend'):
            continue
        c = {x['clip']: x for x in r['clips']}
        idle = r['clips'][0]['clip']
        for k in (idle, 'Walk_Loop', 'Jog_Fwd_Loop'):
            x = c.get(k, {})
            key = (B[s['build']], 'idle' if k == idle else k)
            o = out.setdefault(key, [0, 0.0])
            o[0] += x.get('capePoke', 0); o[1] = max(o[1], x.get('capeWorst', 0))
    return out
a, b = load(sys.argv[1]), load(sys.argv[2])
for k in sorted(a):
    print(f'{k[0]:<7}{k[1]:<13} poke {a[k][0]:5d} worst {a[k][1]:6.1f} mm  ->  {b[k][0]:5d} worst {b[k][1]:6.1f} mm')

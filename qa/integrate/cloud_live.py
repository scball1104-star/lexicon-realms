"""Live smoke test of the deployed backend Worker (server/README.md). Talks to the REAL Worker, so it is not part of
`node qa/run.mjs`; run it by hand after a deploy:

    python qa/integrate/cloud_live.py [base_url]     (default: the address in src/net/cloud.js CLOUD_DEFAULT)

Checks, in order: /health, /ice (STUN only until Scott sets the TURN key), CORS for the live game's origin, a
throwaway hero save (a fresh P-256 key made here, never kept) written, read back, a replayed write refused (409), a
forged write refused (403), and the lobby: a fresh random code is registered, looked up, refreshed, taken down with its
token, then reads as gone. It cleans up after itself: the lobby entry is deleted; the throwaway save cannot be deleted
through the API (there is no delete route) so it is a tiny blob under a random hero key nobody else can ever write.
Each request is counted (the Workers free plan allows about 100,000 a day). Prints CLOUD_LIVE_DONE ok requests=<n>
(or CLOUD_LIVE_DONE fail: <what>).
"""
import base64, hashlib, json, os, random, re, sys, time, urllib.error, urllib.request

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = open(os.path.join(ROOT, 'src', 'net', 'cloud.js'), encoding='utf-8').read()
DEFAULT = re.search(r"export const CLOUD_DEFAULT = '([^']+)'", SRC).group(1)
BASE = (sys.argv[1] if len(sys.argv) > 1 else DEFAULT).rstrip('/')
ORIGIN = 'https://scball1104-star.github.io'
CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
requests = 0


class Fail(Exception):
    pass


def b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b'=').decode()


def req(method, path, body=None, headers=None, tries=3):
    """One request, 15 s limit, a retry on a network error. Returns (status, json or None, headers)."""
    global requests
    h = {'User-Agent': 'realms-smoke', 'Origin': ORIGIN, **(headers or {})}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        h['Content-Type'] = 'application/json'
    for attempt in range(tries):
        requests += 1
        r = urllib.request.Request(BASE + path, data=data, method=method, headers=h)
        try:
            with urllib.request.urlopen(r, timeout=15) as res:
                raw = res.read()
                return res.status, (json.loads(raw) if raw else None), dict(res.headers)
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                return e.code, json.loads(raw), dict(e.headers)
            except ValueError:
                return e.code, None, dict(e.headers)
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            if attempt == tries - 1:
                raise Fail(f'{method} {path}: {e}')
            time.sleep(2)


def check(cond, what):
    if not cond:
        raise Fail(what)
    print(f'  ok  {what}')


def sign(priv, msg):
    der = priv.sign(msg.encode(), ec.ECDSA(hashes.SHA256()))
    r, s = decode_dss_signature(der)
    return b64u(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))   # WebCrypto's raw r|s form


def main():
    print(f'cloud_live smoke against {BASE}')
    st, d, _ = req('GET', '/health')
    check(st == 200 and d == {'ok': True, 'v': 1}, f'/health {st} {d}')
    st, d, _ = req('GET', '/ice')
    check(st == 200 and isinstance(d.get('iceServers'), list) and d['iceServers'], f'/ice answers ({d.get("via")}, relay {d.get("relay")})')
    check(all(str(u).startswith(('stun:', 'turn:', 'turns:')) for s in d['iceServers'] for u in ([s['urls']] if isinstance(s['urls'], str) else s['urls'])), '/ice urls are stun/turn')
    relay = d.get('relay')
    st, _, hd = req('OPTIONS', '/health', headers={'Access-Control-Request-Method': 'PUT'})
    check(st == 204 and hd.get('Access-Control-Allow-Origin') == ORIGIN, f'CORS allows {ORIGIN}')
    st, _, hd = req('OPTIONS', '/health', headers={'Origin': 'https://evil.example', 'Access-Control-Request-Method': 'PUT'})
    check(hd.get('Access-Control-Allow-Origin') != 'https://evil.example', 'CORS does not echo another site')

    # ---- a throwaway hero save
    priv = ec.generate_private_key(ec.SECP256R1())
    pub = priv.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    key = b64u(hashlib.sha256(pub).digest())
    st, d, _ = req('GET', f'/save/{key}')
    check(st == 404 and d.get('why') == 'no_save', 'a new hero key has no save')
    blob = json.dumps({'k': 'lrcloud', 'f': 1, 'sv': 2, 'at': int(time.time() * 1000), 'char': {'name': 'Smoketest', 'cls': 'warden', 'smoke': True}})
    msg = lambda rev, b: f'lr-save-v1|{key}|{rev}|{b64u(hashlib.sha256(b.encode()).digest())}'  # noqa: E731
    st, d, _ = req('PUT', f'/save/{key}', {'pub': b64u(pub), 'rev': 1, 'blob': blob, 'sig': sign(priv, msg(1, blob))})
    check(st == 200 and d.get('ok') and d.get('rev') == 1, f'save written ({st} {d})')
    st, d, _ = req('GET', f'/save/{key}')
    check(st == 200 and d.get('blob') == blob and d.get('rev') == 1, 'save read back, same blob')
    st, d, _ = req('PUT', f'/save/{key}', {'rev': 1, 'blob': blob, 'sig': sign(priv, msg(1, blob))}, tries=1)
    check(st == 409 and d.get('why') == 'stale_rev', 'a replayed write is refused (409)')
    evil = ec.generate_private_key(ec.SECP256R1())
    st, d, _ = req('PUT', f'/save/{key}', {'rev': 2, 'blob': blob, 'sig': sign(evil, msg(2, blob))}, tries=1)
    check(st == 403 and d.get('why') == 'bad_sig', 'a write signed by another key is refused (403)')
    blob2 = blob.replace('"smoke": true', '"smoke": 2')
    st, d, _ = req('PUT', f'/save/{key}', {'rev': 2, 'blob': blob2, 'sig': sign(priv, msg(2, blob2))})
    check(st == 200 and d.get('rev') == 2, 'a newer write is kept')

    # ---- lobby
    code = ''.join(random.choice(CODE_ABC) for _ in range(5))
    st, d, _ = req('GET', f'/lobby/{code}')
    check(st == 404 and d.get('why') == 'no_game', f'lobby {code} is free')
    st, d, _ = req('POST', f'/lobby/{code}', {'name': 'Smoketest', 'version': 'smoke', 'players': 1, 'ttl': 30})
    token = d.get('token') if d else None
    try:
        check(st == 200 and token, 'lobby register gives a token')
        st, d, _ = req('GET', f'/lobby/{code}')
        check(st == 200 and d.get('name') == 'Smoketest' and d.get('players') == 1, 'lobby lookup finds it')
        st, d, _ = req('POST', f'/lobby/{code}', {'name': 'Other', 'players': 1}, tries=1)
        check(st == 409 and d.get('why') == 'taken', 'someone else cannot take the code (409)')
        st, d, _ = req('POST', f'/lobby/{code}', {'name': 'Smoketest', 'version': 'smoke', 'players': 2, 'ttl': 30}, headers={'X-Lobby-Token': token})
        check(st == 200 and 'token' not in d, 'the host refreshes it')
        st, d, _ = req('DELETE', f'/lobby/{code}', headers={'X-Lobby-Token': 'wrong'}, tries=1)
        check(st == 403, 'a wrong token cannot remove it')
    finally:
        if token:
            st, d, _ = req('DELETE', f'/lobby/{code}', headers={'X-Lobby-Token': token})
            check(st == 200 and d.get('ok'), 'lobby entry removed (clean up)')
    st, d, _ = req('GET', f'/lobby/{code}')
    check(st == 404, 'lobby code is gone')
    print(f'TURN relay: {"on" if relay else "off (STUN only until Scott sets CF_TURN_KEY_ID and CF_TURN_KEY_TOKEN)"}')
    print(f'throwaway hero key (cannot be deleted through the API, 2 small revs): {key}')
    print(f'CLOUD_LIVE_DONE ok requests={requests}')


if __name__ == '__main__':
    try:
        main()
    except Fail as e:
        print(f'CLOUD_LIVE_DONE fail: {e} requests={requests}')
        sys.exit(1)

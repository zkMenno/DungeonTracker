# The board link's join for the older board tests (#292). Since map mode roles, the right code makes a waiting screen
# and only Allow (from the link's host, the DM or the co-DM) gives it a session. Tests written before that care about
# what a screen may do once it's in, so screen_join lets it in the way a tap of Allow would (the test superuser sets
# allowed on the waiting screen it made), then fetches the session as the screen does (POST /api/board/join/wait).
# The real Allow route, who may tap it and that a code alone gets nothing: tools/test/web/e2e-boardroles.js.
# Returns (status, body) as POST /api/board/join did before: {token, table, expires, record} once it's in.
# req and su default to the shared helpers in _http.py (#531): screen_join(None, None, body, xff=…) in a moved test.
import hashlib, urllib.parse
import _http

def screen_join(req, su, body, *a, **kw):
    req = req or _http.req
    s, d = req('POST', '/api/board/join', body, *a, **kw)
    if s != 200 or not isinstance(d, dict) or not d.get('wait'): return s, d
    h = hashlib.sha256(('board-wait:' + d['wait']).encode()).hexdigest()
    tok = su() if callable(su) else (su or _http._su())
    s2, g = req('GET', '/api/collections/board_guests/records?filter=' + urllib.parse.quote('ticket="%s"' % h), tok=tok)
    items = g.get('items') if isinstance(g, dict) else None
    if s2 != 200 or not items: return 500, {'screen_join': 'no waiting screen', 'got': g}
    req('PATCH', '/api/collections/board_guests/records/' + items[0]['id'], {'allowed': True}, tok=tok)
    return req('POST', '/api/board/join/wait', {'wait': d['wait']}, *a, **kw)

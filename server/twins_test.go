// Tests of server/twins.go: the same write twice runs once, and nothing else is held back. Every route itself is fired
// twice on a real server by tools/test/web/twicetest.py; here, what that can't time: a first that fails or panics, a write
// in between, another sender and another op.
package main

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

// twinServer runs every request through twins, then do. Each test sends from its own browser name: senders are told apart by it.
func twinServer(t *testing.T, do func(*core.RequestEvent) error) func(method, path, body, browser string) (int, string) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Body = &router.RereadableReadCloser{ReadCloser: r.Body}
		e := &core.RequestEvent{Event: router.Event{Request: r, Response: w}}
		defer func() {
			if recover() != nil {
				w.WriteHeader(500)
			}
		}()
		if err := twins(e, func() error { return do(e) }); err != nil {
			w.WriteHeader(400)
		}
	}))
	t.Cleanup(srv.Close)
	return func(method, path, body, browser string) (int, string) {
		req, _ := http.NewRequest(method, srv.URL+path, strings.NewReader(body))
		req.Header.Set("User-Agent", t.Name()+browser)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			return 0, err.Error()
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		return res.StatusCode, string(b)
	}
}

func counted(n *atomic.Int64) func(*core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		b, _ := io.ReadAll(e.Request.Body)
		k := n.Add(1)
		time.Sleep(30 * time.Millisecond)
		return e.JSON(200, map[string]any{"n": k, "len": len(b)})
	}
}

func TestTwinsRunOnce(t *testing.T) {
	var n atomic.Int64
	send := twinServer(t, counted(&n))
	var wg sync.WaitGroup
	got := make([]string, 20)
	for i := range got {
		wg.Add(1)
		go func() { defer wg.Done(); _, got[i] = send("POST", "/api/tables", `{"name":"x"}`, "") }()
	}
	wg.Wait()
	_, late := send("POST", "/api/tables", `{"name":"x"}`, "")
	for _, g := range append(got, late) {
		if g != got[0] || !strings.Contains(g, `"len":12`) {
			t.Fatalf("answers %q and %q, want the same one, its handler having read the whole body", got[0], g)
		}
	}
	if n.Load() != 1 {
		t.Fatalf("ran %d times, want 1", n.Load())
	}
	time.Sleep(twinFor + 100*time.Millisecond)
	if send("POST", "/api/tables", `{"name":"x"}`, ""); n.Load() != 2 {
		t.Fatal("pressed again later: it must run again")
	}
	twinMu.Lock()
	defer twinMu.Unlock()
	if len(twinRuns) != 0 {
		t.Fatalf("%d twins left in memory", len(twinRuns))
	}
}

func TestTwinsHoldNothingElse(t *testing.T) {
	var n atomic.Int64
	send := twinServer(t, counted(&n))
	runs := func(what string, want int64, reqs ...[4]string) {
		t.Helper()
		n.Store(0)
		for _, r := range reqs {
			send(r[0], r[1], r[2], r[3])
		}
		if n.Load() != want {
			t.Errorf("%s: ran %d times, want %d", what, n.Load(), want)
		}
	}
	add := [4]string{"POST", "/api/board/sticker", `{"op":"put","st":{"s":"b:chest"}}`, "a"}
	runs("put, delete, put again", 3, add, [4]string{"POST", "/api/board/sticker", `{"op":"del","id":1}`, "a"}, add)
	runs("another sender", 2, [4]string{"POST", "/api/npcs", `{}`, "b"}, [4]string{"POST", "/api/npcs", `{}`, "c"})
	runs("other words", 2, [4]string{"POST", "/api/npcs", `{"name":"A"}`, "d"}, [4]string{"POST", "/api/npcs", `{"name":"B"}`, "d"})
	const table, other = "abcdefghij12345", "zyxwvutsrq54321"
	card := func(from string) [4]string {
		return [4]string{"POST", "/api/board/cards", `{"table":"` + table + `","op":"add"}`, from}
	}
	runs("add, someone else writes to that table, add", 3, card("h0"), [4]string{"POST", "/api/board/cards", `{"table":"` + table + `","op":"remove"}`, "i"}, card("h0"))
	runs("add, someone else writes to a thing by its address, add", 3, card("h1"), [4]string{"DELETE", "/api/homebrew/" + table, `{}`, "i"}, card("h1"))
	runs("add, someone writes at another table, add", 2, card("h2"), [4]string{"POST", "/api/board/move", `{"table":"` + other + `"}`, "i"}, card("h2"))
	for _, r := range [][4]string{{"POST", "/api/chests", `{"op":"save","id":"` + table + `"}`, "j"}, {"POST", "/api/board/scene", `{"op":"save","id":"` + table + `"}`, "j"}, {"POST", "/api/npcs", `{"id":"` + table + `"}`, "j"}, {"POST", "/api/board/sticker", `{"op":"put","st":{"id":"k1"}}`, "j"}} {
		runs("a change saved twice: "+r[1], 2, r, r)
	}
	list := [4]string{"POST", "/api/journal", `{"op":"list"}`, "e"}
	runs("a list read twice", 2, list, list)
	for _, p := range []string{"/api/roll", "/api/board/hp", "/api/board/foehp", "/api/board/undo", "/api/board/flip", "/api/board/door", "/api/board/move", "/api/board/open", "/api/admin/login", "/api/admin/staff", "/api/admin/totp/enable", "/api/admin/recovery/new"} {
		r := [4]string{"POST", p, `{"s":"o"}`, "f"}
		runs(p, 2, r, r)
	}
	out := [4]string{"POST", "/api/account/signout-all", `{}`, "g"} // its answer signs in: never given again once done
	runs("sign out everywhere, twice in a row", 2, out, out)
}

func TestTwinsAfterAFailure(t *testing.T) {
	for _, how := range []string{"error", "panic", "refusal"} {
		var n atomic.Int64
		send := twinServer(t, func(e *core.RequestEvent) error {
			if n.Add(1) == 1 {
				time.Sleep(60 * time.Millisecond)
				switch how {
				case "error":
					return errors.New("full")
				case "panic":
					panic("broken")
				}
				return e.JSON(409, "no")
			}
			return e.JSON(200, "made")
		})
		first := make(chan int)
		go func() { s, _ := send("POST", "/api/npcs", `{}`, how); first <- s }()
		time.Sleep(20 * time.Millisecond)
		s, b := send("POST", "/api/npcs", `{}`, how)
		if f := <-first; f < 400 || s != 200 || !strings.Contains(b, "made") || n.Load() != 2 {
			t.Errorf("%s: first %d, second %d %s after %d runs; the second must run by itself", how, f, s, b, n.Load())
		}
	}
}

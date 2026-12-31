// Tests for the D&D Beyond fetcher (server/ddb_fetch.go, #400): the "done means" of the job, against a stand-in
// server. A 10 MB answer is cut at the cap without being read whole; a redirect is refused, never followed; two
// fetches of the same path at once make one request; a fresh caller never joins one already under way; no cookie is
// ever sent or kept; paths and fixture names outside the allowed shapes are refused.
package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func standIn(t *testing.T, h http.HandlerFunc) {
	t.Helper()
	s := httptest.NewServer(h)
	old := ddbBase
	ddbBase = s.URL
	t.Setenv("DDB_URL", "")
	t.Setenv("DDB_FIXTURES", "")
	t.Cleanup(func() { ddbBase = old; s.Close() })
}

const capBytes = 3000000

func TestDdbBigAnswerCutAtCap(t *testing.T) {
	var sent atomic.Int64
	standIn(t, func(w http.ResponseWriter, r *http.Request) {
		chunk := []byte(strings.Repeat("x", 64<<10))
		for i := 0; i < 160; i++ { // 10 MB, no Content-Length (chunked), so only the streaming cap can stop it
			n, err := w.Write(chunk)
			sent.Add(int64(n))
			if err != nil {
				return
			}
			w.(http.Flusher).Flush()
		}
	})
	res, err := ddbGet("/character/v5/character/12345", "12345", capBytes, false)
	if err != nil {
		t.Fatal(err)
	}
	if res["tooBig"] != true || len(res["body"].([]byte)) != 0 || res["json"] != nil {
		t.Fatalf("a 10 MB answer: want tooBig and no body, got tooBig=%v body=%d", res["tooBig"], len(res["body"].([]byte)))
	}
	time.Sleep(100 * time.Millisecond)
	if s := sent.Load(); s >= 10<<20 {
		t.Fatalf("the whole 10 MB was sent (%d bytes): the reader didn't stop at the cap", s)
	}
}

func TestDdbContentLengthOverCapNotRead(t *testing.T) {
	standIn(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Length", "10000000")
		w.WriteHeader(200)
		_, _ = w.Write([]byte("{}"))
	})
	res, err := ddbGet("/character/v5/character/12346", "12346", capBytes, false)
	if err != nil {
		t.Fatal(err)
	}
	if res["tooBig"] != true {
		t.Fatal("an answer announcing 10 MB should be refused unread")
	}
}

func TestDdbAnswerUnderCap(t *testing.T) {
	standIn(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Cookie") != "" || r.Header.Get("Authorization") != "" {
			t.Errorf("sent credentials: %v", r.Header)
		}
		if r.Method != http.MethodGet {
			t.Errorf("method %s", r.Method)
		}
		http.SetCookie(w, &http.Cookie{Name: "s", Value: "1"})
		_, _ = w.Write([]byte(`{"data":{"id":7,"name":"Odessa"}}`))
	})
	for i := 0; i < 2; i++ { // the second fetch must not send the cookie the first one got
		res, err := ddbGet("/character/v5/character/7?includeCustomItems=true", "7", capBytes, false)
		if err != nil {
			t.Fatal(err)
		}
		if res["statusCode"] != 200 || res["tooBig"] != false {
			t.Fatalf("got %v", res)
		}
		d := res["json"].(map[string]any)["data"].(map[string]any)
		if d["name"] != "Odessa" {
			t.Fatalf("json: %v", d)
		}
	}
}

func TestDdbRedirectRefused(t *testing.T) {
	var followed atomic.Int32
	standIn(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/elsewhere" {
			followed.Add(1)
			_, _ = w.Write([]byte(`{"data":{}}`))
			return
		}
		http.Redirect(w, r, "/elsewhere", http.StatusFound)
	})
	res, err := ddbGet("/character/v5/character/12347", "12347", capBytes, false)
	if err != nil {
		t.Fatal(err)
	}
	if followed.Load() != 0 {
		t.Fatal("the redirect was followed")
	}
	if res["statusCode"] != http.StatusFound {
		t.Fatalf("want the 302 itself, got %v", res["statusCode"])
	}
}

func TestDdbSingleFlight(t *testing.T) {
	var hits atomic.Int32
	release := make(chan struct{})
	standIn(t, func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		<-release
		_, _ = w.Write([]byte(`{"data":{"id":9}}`))
	})
	var wg sync.WaitGroup
	got := make([]map[string]any, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			got[i], _ = ddbGet("/character/v5/character/9", "9", capBytes, false)
		}(i)
	}
	time.Sleep(200 * time.Millisecond) // both are waiting on the one fetch
	close(release)
	wg.Wait()
	if n := hits.Load(); n != 1 {
		t.Fatalf("two same-character fetches made %d requests, want 1", n)
	}
	for _, g := range got {
		if g == nil || g["statusCode"] != 200 {
			t.Fatalf("a joined caller got %v", g)
		}
	}
	// each caller has its own parsed copy: changing one doesn't change the other
	got[0]["json"].(map[string]any)["data"].(map[string]any)["id"] = 0
	if got[1]["json"].(map[string]any)["data"].(map[string]any)["id"] != float64(9) {
		t.Fatal("callers share one parsed object")
	}
}

func TestDdbFreshDoesNotJoin(t *testing.T) {
	var hits atomic.Int32
	release := make(chan struct{})
	standIn(t, func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		<-release
		_, _ = w.Write([]byte(`{}`))
	})
	var wg sync.WaitGroup
	wg.Add(1)
	go func() { defer wg.Done(); _, _ = ddbGet("/character/v5/character/10", "10", capBytes, false) }()
	time.Sleep(100 * time.Millisecond)
	wg.Add(1)
	go func() { defer wg.Done(); _, _ = ddbGet("/character/v5/character/10", "10", capBytes, true) }()
	time.Sleep(100 * time.Millisecond)
	close(release)
	wg.Wait()
	if n := hits.Load(); n != 2 {
		t.Fatalf("a fresh fetch joined the one under way (%d requests, want 2)", n)
	}
}

func TestDdbPathsAndFixtures(t *testing.T) {
	for _, p := range []string{"/character/v5/../../x", "https://evil.example/character/v5/1", "/other/1", "/character/v5/1?a=b c", "//evil.example/character/v5/1"} {
		if _, err := ddbGet(p, "1", capBytes, false); err == nil {
			t.Errorf("path %q was allowed", p)
		}
	}
	dir := t.TempDir()
	t.Setenv("DDB_FIXTURES", dir)
	_ = os.MkdirAll(filepath.Join(dir, "always-prepared"), 0o755)
	_ = os.WriteFile(filepath.Join(dir, "55.json"), []byte(`{"data":{"id":55}}`), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "always-prepared", "3-5.json"), []byte(`{"success":true,"data":[]}`), 0o644)
	big := make([]byte, 10<<20)
	_ = os.WriteFile(filepath.Join(dir, "56.json"), big, 0o644)
	if r, err := ddbGet("/character/v5/character/55", "55", capBytes, false); err != nil || r["statusCode"] != 200 || r["json"] == nil {
		t.Fatalf("fixture: %v %v", r, err)
	}
	if r, _ := ddbGet("/character/v5/game-data/always-prepared-spells?classId=3&classLevel=5", "always-prepared/3-5", 500000, false); r["statusCode"] != 200 {
		t.Fatalf("always-prepared fixture: %v", r)
	}
	if r, _ := ddbGet("/character/v5/character/57", "57", capBytes, false); r["statusCode"] != 404 {
		t.Fatalf("missing fixture: %v", r)
	}
	if r, _ := ddbGet("/character/v5/character/56", "56", capBytes, false); r["tooBig"] != true {
		t.Fatalf("10 MB fixture not cut: %v", r["tooBig"])
	}
	_ = os.WriteFile(filepath.Join(dir, "party-7.json"), []byte(`{"success":true,"data":{"partyItems":[]}}`), 0o644)
	if r, err := ddbGet("/character/v5/party/inventory/7", "party-7", capBytes, false); err != nil || r["statusCode"] != 200 {
		t.Fatalf("party fixture: %v %v", r, err)
	}
	for _, n := range []string{"party-", "party-7-1", "party-7x", "party-../55", "always-prepared/party-7"} {
		if _, err := ddbGet("/character/v5/party/inventory/7", n, capBytes, false); err == nil {
			t.Fatalf("fixture name %q allowed", n)
		}
	}
	if _, err := ddbGet("/character/v5/character/1", "../55", capBytes, false); err == nil {
		t.Fatal("fixture name with .. allowed")
	}
}

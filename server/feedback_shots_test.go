// feedback_shots_test.go: the screenshots' read time (#396). A body that stops arriving before its deadline answers 408
// ("try again"), not the 400 of a broken form, and the deadline is Caddy's two minutes, not the 20 s that cut an 8 MB
// upload on a 3 Mbit/s line.
package main

import (
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"testing"
	"time"
)

func TestShotReadTimeout(t *testing.T) {
	if shotReadBy < 2*time.Minute {
		t.Fatalf("shotReadBy = %s, want at least 2 minutes", shotReadBy)
	}
	timeout := &net.OpError{Op: "read", Net: "tcp", Err: os.ErrDeadlineExceeded}
	for _, c := range []struct {
		err  error
		want bool
	}{
		{nil, false},
		{io.ErrUnexpectedEOF, false},
		{errors.New("multipart: NextPart: bad boundary"), false},
		{os.ErrDeadlineExceeded, true},
		{timeout, true},
		{fmt.Errorf("multipart: NextPart: %w", timeout), true},
	} {
		if got := readTimedOut(c.err); got != c.want {
			t.Errorf("readTimedOut(%v) = %v, want %v", c.err, got, c.want)
		}
	}
}

// One limiter for the Go routes (#532): a note with screenshots counts against its account and its address at once;
// when one of them is full nothing is counted, so the other's tries aren't used up by refused notes.
func TestShotRateBothKeys(t *testing.T) {
	now := time.Now()
	acct, addr := "fbu:test-both", "fbip:test-both"
	for i := 0; i < shotPerWindow; i++ {
		if !shotRateOK([]string{acct, addr}, []int{shotPerWindow, 2 * shotPerWindow}, now) {
			t.Fatalf("note %d refused", i+1)
		}
	}
	if shotRateOK([]string{acct, addr}, []int{shotPerWindow, 2 * shotPerWindow}, now) {
		t.Fatal("an account past its 10 still sends")
	}
	for i := 0; i < shotPerWindow; i++ { // the refused note above wasn't counted on the address: 10 more fit there
		if !shotRateOK([]string{"fbu:other", addr}, []int{shotPerWindow, 2 * shotPerWindow}, now) {
			t.Fatalf("the address was charged for a refused note (%d)", i+1)
		}
	}
	if !shotRateOK([]string{acct, addr}, []int{shotPerWindow, 2 * shotPerWindow}, now.Add(shotWindow+time.Second)) {
		t.Error("after the window the account may send again")
	}
}

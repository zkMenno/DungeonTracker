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

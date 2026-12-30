package main

// Try-out for #1231, never lands: a Go test broken on purpose must turn the pull request's run red.
import "testing"

func TestBrokenOnPurpose(t *testing.T) { t.Fatal("broken on purpose (#1231)") }

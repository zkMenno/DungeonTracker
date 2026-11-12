// Tests for the #111 follow-ups to own portraits (server/portrait.go), found by the #69 code review, 12 Nov 2026.
// Run: cd server && go test . (bash tools/test.sh server runs it too).
//   - keepPortrait's race: a records-API save that loaded the character before an upload must neither put the old
//     picture name back nor fail when the upload commits while it's being saved. Two windows, each opened by a hook
//     that starts the upload and gives it half a second to commit, on a real PocketBase app with a small characters
//     collection: right after keepPortrait's read (before the fix the save was refused: PocketBase's own check saw the
//     new name and called the old one "invalid"), and between PocketBase's checks and the write (before the fix the old
//     name went back: the record pointed at a deleted file and the new one was orphaned). Checks the stored name, the
//     save's own change and the file on disk.
//   - the upload line counts an IPv6 /64 as one address: two addresses in the same /64 can't hold two places (a home
//     or a server gets a whole /64, so per-address places were one per sender only on IPv4).
package main

import (
	"bytes"
	"errors"
	"image"
	"image/jpeg"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
)

// raceApp: a fresh PocketBase app in a temp folder with a characters collection (owner, name, portrait file) and
// keepPortrait bound as main does.
func raceApp(t *testing.T) *core.BaseApp {
	t.Helper()
	app := core.NewBaseApp(core.BaseAppConfig{DataDir: t.TempDir()})
	if err := app.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	if err := app.RunAllMigrations(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = app.ResetBootstrapState() })
	c := core.NewBaseCollection("characters")
	c.Fields.Add(&core.TextField{Name: "owner"}, &core.TextField{Name: "name"},
		&core.FileField{Name: portraitField, MaxSelect: 1, MaxSize: portraitMaxBytes})
	if err := app.Save(c); err != nil {
		t.Fatal(err)
	}
	app.OnRecordUpdate("characters").BindFunc(keepPortrait)
	return app
}

func jpegFile(t *testing.T, name string) *filesystem.File {
	t.Helper()
	var b bytes.Buffer
	if err := jpeg.Encode(&b, image.NewGray(image.Rect(0, 0, 8, 8)), nil); err != nil {
		t.Fatal(err)
	}
	f, err := filesystem.NewFileFromBytes(b.Bytes(), name)
	if err != nil {
		t.Fatal(err)
	}
	return f
}

func TestKeepPortraitRaceWithUpload(t *testing.T) {
	t.Run("after keepPortrait's read", func(t *testing.T) { keepPortraitRace(t, false) })
	t.Run("between the checks and the write", func(t *testing.T) { keepPortraitRace(t, true) })
}

func keepPortraitRace(t *testing.T, atWrite bool) {
	app := raceApp(t)
	col, _ := app.FindCollectionByNameOrId("characters")
	rec := core.NewRecord(col)
	rec.Set("owner", "u1")
	rec.Set("name", "Corwin")
	rec.Set(portraitField, jpegFile(t, "old.jpg"))
	if err := app.Save(rec); err != nil {
		t.Fatal(err)
	}

	// the upload, as setPortrait writes it: a transaction that reads the character again and sets only the picture
	uploaded := make(chan string, 1)
	upload := func() {
		name := ""
		err := app.RunInTransaction(func(tx core.App) error {
			r, err := tx.FindRecordById("characters", rec.Id)
			if err != nil {
				return err
			}
			r.Set(portraitField, jpegFile(t, "new.jpg"))
			if err := tx.Save(r); err != nil {
				return err
			}
			name = r.GetString(portraitField)
			return nil
		})
		if err != nil {
			t.Error("upload:", err)
		}
		uploaded <- name
	}
	// the window: bound after keepPortrait (so it runs once keepPortrait has read the stored picture), or on the write
	// itself (after PocketBase's checks). The stale save starts the upload here and gives it half a second to commit.
	// (once: the upload's own save reads the new name back and passes here too)
	var started atomic.Bool
	window := func(e *core.RecordEvent) error {
		if e.Record.GetString("name") == "Corwin the stale" && started.CompareAndSwap(false, true) {
			go upload()
			select {
			case n := <-uploaded:
				uploaded <- n // (put back for the check below)
			case <-time.After(500 * time.Millisecond): // fixed: the upload waits for this save's transaction
			}
		}
		return e.Next()
	}
	if atWrite {
		app.OnRecordUpdateExecute("characters").BindFunc(window)
	} else {
		app.OnRecordUpdate("characters").BindFunc(window)
	}

	// a records-API style save of a copy loaded before the upload, changing only the name
	stale, err := app.FindRecordById("characters", rec.Id)
	if err != nil {
		t.Fatal(err)
	}
	stale.Set("name", "Corwin the stale")
	if err := app.Save(stale); err != nil {
		t.Fatal(err)
	}
	var newName string
	select {
	case newName = <-uploaded:
	case <-time.After(10 * time.Second):
		t.Fatal("the upload never finished")
	}

	got, err := app.FindRecordById("characters", rec.Id)
	if err != nil {
		t.Fatal(err)
	}
	if got.GetString(portraitField) != newName {
		t.Fatalf("stored picture %q, want the upload's %q (the stale save put the old name back)", got.GetString(portraitField), newName)
	}
	if got.GetString("name") != "Corwin the stale" {
		t.Errorf("the save's own change was lost: name %q", got.GetString("name"))
	}
	file := filepath.Join(app.DataDir(), "storage", col.Id, rec.Id, newName)
	if _, err := os.Stat(file); err != nil {
		t.Errorf("the uploaded file isn't on disk: %v", err)
	}
}

func TestUploadLinePerIPv6Slash64(t *testing.T) {
	type hold struct{ leave func() }
	var held []hold
	defer func() {
		for _, h := range held {
			h.leave()
		}
	}()
	join := func(user, ip string, want bool) {
		t.Helper()
		leave, ok := joinLine(user, ip)
		if ok != want {
			t.Errorf("joinLine(%s, %s) = %v, want %v", user, ip, ok, want)
		}
		if ok {
			held = append(held, hold{leave})
		}
	}
	join("a", "2001:db8:1:2::1", true)
	join("b", "2001:db8:1:2:ffff:ffff:ffff:9", false) // same /64, another account: refused
	join("c", "2001:db8:1:3::1", true)                // the next /64: its own place
	join("d", "203.0.113.5", true)                    // IPv4 as before: per address
	join("e", "203.0.113.6", true)
	join("f", "::ffff:203.0.113.5", false) // the same IPv4 address written as IPv6
	join("a", "198.51.100.1", false)       // the account already has one in the line
	join("g", "not an address", true)      // whatever RealIP gives that doesn't parse: its own key, as before
	join("h", "not an address", false)
	for _, h := range held {
		h.leave()
	}
	held = nil
	n := 0
	portraitInLine.Range(func(any, any) bool { n++; return true })
	if n != 0 {
		t.Errorf("%d places still taken after every upload left", n)
	}
}

// After an ordinary save (no upload), what runs after it (realtime's broadcast to the sheet's viewers, after-success
// hooks) must get a working app, not keepPortrait's finished transaction (independent review of #111: realtime's
// access check failed, so live updates were dropped).
func TestKeepPortraitLeavesALiveAppAfterTheSave(t *testing.T) {
	app := raceApp(t)
	col, _ := app.FindCollectionByNameOrId("characters")
	rec := core.NewRecord(col)
	rec.Set("owner", "u1")
	rec.Set("name", "Pip")
	if err := app.Save(rec); err != nil {
		t.Fatal(err)
	}
	var after error = errors.New("after-success never ran")
	app.OnRecordAfterUpdateSuccess("characters").BindFunc(func(e *core.RecordEvent) error {
		_, after = e.App.FindRecordById("characters", e.Record.Id)
		return e.Next()
	})
	rec.Set("name", "Pip the second")
	if err := app.Save(rec); err != nil {
		t.Fatal(err)
	}
	if after != nil {
		t.Fatalf("after the save, the app can't read: %v", after)
	}
}

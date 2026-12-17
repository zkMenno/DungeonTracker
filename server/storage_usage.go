// What it does: GET /api/storage answers the signed-in player's own upload storage, {used, quota} in bytes.
// Why: one usage line on the Account tab and in the upload dialogs (web/uploader.js Uploader.usage, #294), the same
// numbers the upload routes check (board_handouts.go handoutBytes and quotaFor, admin and Patreon space included).
// It answers for e.Auth.Id only and takes no id, so nobody can read another account's storage. Signed out: 401.
// Not gated (server/js_gate.go gateFor): a Go-only read that never waits for a JS slot, like /api/patreon/me.
package main

import (
	"net/http"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

func storageRoutes(r *router.Router[*core.RequestEvent]) {
	r.GET("/api/storage", storageUsage).Bind(apis.RequireAuth("users"))
}

// storageUsage: an account over its quota (D5: old uploads are kept) gets used > quota, never an error.
func storageUsage(e *core.RequestEvent) error {
	used, err := handoutBytes(e.App, e.Auth.Id)
	if err != nil {
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]int64{"used": used, "quota": quotaFor(e.App, e.Auth.Id)})
}

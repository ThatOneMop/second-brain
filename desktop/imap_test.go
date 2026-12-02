package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/emersion/go-imap/backend/memory"
	"github.com/emersion/go-imap/server"
)

func startIMAP(t *testing.T) (string, int) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	s := server.New(memory.New())
	s.AllowInsecureAuth = true // plain text is only allowed to this computer (the test server)
	go s.Serve(ln)
	t.Cleanup(func() { s.Close() })
	a := ln.Addr().(*net.TCPAddr)
	return "127.0.0.1", a.Port
}

func TestPlainOnlyToThisComputer(t *testing.T) {
	for h, want := range map[string]bool{"127.0.0.1": true, "localhost": true, "::1": true, "imap.gmail.com": false, "10.0.0.5": false, "127.0.0.1.evil.example": false} {
		if got := plainAllowed(h); got != want {
			t.Errorf("plainAllowed(%q) = %v, want %v", h, got, want)
		}
	}
}

func TestFetchFromIMAPServer(t *testing.T) {
	host, port := startIMAP(t)
	msgs, skipped, err := fetchIMAP(imapReq{Host: host, Port: port, User: "username", Password: "password", Months: 0, Max: 100, Mailbox: "INBOX"})
	if err != nil {
		t.Fatal(err)
	}
	if len(msgs) != 1 || skipped != 0 {
		t.Fatalf("got %d messages, %d skipped", len(msgs), skipped)
	}
	if !bytes.Contains(msgs[0], []byte("Subject: A little message, just for you")) {
		t.Fatalf("unexpected message: %q", msgs[0])
	}
}

func TestWrongPasswordIsFriendlyAndNeverEchoed(t *testing.T) {
	host, port := startIMAP(t)
	_, _, err := fetchIMAP(imapReq{Host: host, Port: port, User: "username", Password: "hunter2-secret", Mailbox: "INBOX"})
	if err == nil || !strings.Contains(err.Error(), "login failed") || strings.Contains(err.Error(), "hunter2") {
		t.Fatalf("err = %v", err)
	}
}

func post(h http.Handler, body string, hdr map[string]string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:8765/__sb_imap", strings.NewReader(body))
	for k, v := range hdr {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestHandlerGuards(t *testing.T) {
	h := http.HandlerFunc(imapHandler)
	ok := map[string]string{"X-Second-Brain": "imap", "Content-Type": "application/json"}
	if w := post(h, `{}`, map[string]string{}); w.Code != http.StatusForbidden {
		t.Errorf("no header: %d", w.Code)
	}
	if w := post(h, `{}`, map[string]string{"X-Second-Brain": "imap", "Origin": "https://evil.example"}); w.Code != http.StatusForbidden {
		t.Errorf("other website: %d", w.Code)
	}
	r := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:8765/__sb_imap", nil)
	r.Header.Set("X-Second-Brain", "imap")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusMethodNotAllowed {
		t.Errorf("GET: %d", w.Code)
	}
	if w := post(h, `not json`, ok); w.Code != http.StatusBadRequest {
		t.Errorf("bad json: %d", w.Code)
	}
	if w := post(h, `{"host":"","user":"a","password":"b"}`, ok); w.Code != http.StatusBadRequest {
		t.Errorf("missing host: %d", w.Code)
	}
}

func TestHandlerEndToEnd(t *testing.T) {
	host, port := startIMAP(t)
	body, _ := json.Marshal(map[string]any{"host": host, "port": port, "user": "username", "password": "password", "months": 0, "max": 10, "mailbox": "INBOX"})
	w := post(http.HandlerFunc(imapHandler), string(body), map[string]string{"X-Second-Brain": "imap", "Origin": "http://127.0.0.1:8765"})
	if w.Code != 200 {
		t.Fatalf("code %d: %s", w.Code, w.Body.String())
	}
	var out struct{ Messages []string }
	json.Unmarshal(w.Body.Bytes(), &out)
	raw, _ := base64.StdEncoding.DecodeString(out.Messages[0])
	if len(out.Messages) != 1 || !bytes.Contains(raw, []byte("A little message")) {
		t.Fatalf("bad response: %s", w.Body.String())
	}
	if w.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("response may be cached")
	}
	wrong, _ := json.Marshal(map[string]any{"host": host, "port": port, "user": "username", "password": "nope-secret"})
	w = post(http.HandlerFunc(imapHandler), string(wrong), map[string]string{"X-Second-Brain": "imap"})
	if w.Code != http.StatusUnauthorized || strings.Contains(w.Body.String(), "nope-secret") {
		t.Fatalf("wrong password: %d %s", w.Code, w.Body.String())
	}
}

package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// fakeSMTP is a tiny local SMTP server that records what it was sent (plain, on 127.0.0.1 — allowed only for localhost)
type fakeSMTP struct {
	ln       net.Listener
	mu       sync.Mutex
	from     string
	rcpt     []string
	data     string
	authSeen bool
	noAuth   bool
}

func startFakeSMTP(t *testing.T) *fakeSMTP {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	f := &fakeSMTP{ln: ln}
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go f.serve(c)
		}
	}()
	t.Cleanup(func() { ln.Close() })
	return f
}

func (f *fakeSMTP) serve(c net.Conn) {
	defer c.Close()
	r := bufio.NewReader(c)
	w := func(s string) { c.Write([]byte(s + "\r\n")) }
	w("220 fake ESMTP")
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return
		}
		cmd := strings.ToUpper(strings.TrimSpace(line))
		switch {
		case strings.HasPrefix(cmd, "EHLO"):
			if f.noAuth {
				w("250 fake")
			} else {
				w("250-fake")
				w("250 AUTH PLAIN")
			}
		case strings.HasPrefix(cmd, "AUTH PLAIN"):
			f.mu.Lock()
			f.authSeen = true
			f.mu.Unlock()
			w("235 ok")
		case strings.HasPrefix(cmd, "MAIL FROM:"):
			f.mu.Lock()
			f.from = strings.TrimSpace(line[10:])
			f.mu.Unlock()
			w("250 ok")
		case strings.HasPrefix(cmd, "RCPT TO:"):
			f.mu.Lock()
			f.rcpt = append(f.rcpt, strings.TrimSpace(line[8:]))
			f.mu.Unlock()
			w("250 ok")
		case cmd == "DATA":
			w("354 go")
			var b strings.Builder
			for {
				l, err := r.ReadString('\n')
				if err != nil || l == ".\r\n" {
					break
				}
				b.WriteString(l)
			}
			f.mu.Lock()
			f.data = b.String()
			f.mu.Unlock()
			w("250 queued")
		case cmd == "QUIT":
			w("221 bye")
			return
		default:
			w("250 ok")
		}
	}
}

func TestSMTPSendToFakeServer(t *testing.T) {
	f := startFakeSMTP(t)
	port := f.ln.Addr().(*net.TCPAddr).Port
	mime := "From: Sam <sam@home.example>\r\nTo: coach@club.example\r\nSubject: hi\r\n\r\nSee you Saturday\r\n"
	err := sendSMTP(smtpReq{Host: "127.0.0.1", Port: port, User: "sam", Pass: "app-pass", From: "Sam <sam@home.example>", To: []string{"Coach <coach@club.example>", "mum@home.example"}, Mime: mime})
	if err != nil {
		t.Fatal(err)
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.from != "<sam@home.example>" || len(f.rcpt) != 2 || f.rcpt[0] != "<coach@club.example>" || !f.authSeen {
		t.Fatalf("envelope: from %q rcpt %v auth %v", f.from, f.rcpt, f.authSeen)
	}
	if !strings.Contains(f.data, "See you Saturday") || !strings.Contains(f.data, "Subject: hi") {
		t.Fatalf("data: %q", f.data)
	}
}

func TestSMTPRefusesBadInputAndUnencryptedRemote(t *testing.T) {
	cases := []smtpReq{
		{Host: "", From: "a@b.example", To: []string{"c@d.example"}, Mime: "x"},
		{Host: "127.0.0.1", From: "nope", To: []string{"c@d.example"}, Mime: "x"},
		{Host: "127.0.0.1", From: "a@b.example", To: []string{"c@d.example\r\nRCPT TO:<evil@x.example>"}, Mime: "x"},
		{Host: "127.0.0.1", From: "a@b.example", To: nil, Mime: "x"},
	}
	for i, c := range cases {
		if err := sendSMTP(c); err == nil {
			t.Fatalf("case %d should fail", i)
		}
	}
	if !plainAllowed("127.0.0.1") || plainAllowed("smtp.example.com") || plainAllowed("10.0.0.1") {
		t.Fatal("plain SMTP must only be allowed to this computer")
	}
}

func TestSMSToFakeTwilio(t *testing.T) {
	var got struct {
		path, user, pass, to, from, body string
	}
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.ParseForm()
		got.path = r.URL.Path
		got.user, got.pass, _ = r.BasicAuth()
		got.to, got.from, got.body = r.PostForm.Get("To"), r.PostForm.Get("From"), r.PostForm.Get("Body")
		if got.pass != "good-token" {
			w.WriteHeader(401)
			return
		}
		w.WriteHeader(201)
		w.Write([]byte(`{"sid":"SM123","status":"queued"}`))
	}))
	defer ts.Close()
	t.Setenv("SB_TWILIO_BASE", ts.URL)
	sid := "AC" + strings.Repeat("a", 32)
	id, status, err := sendSMS(smsReq{SID: sid, Token: "good-token", From: "+61400000000", To: "+61412345678", Body: "On my way 🏁"})
	if err != nil || id != "SM123" || status != "queued" {
		t.Fatalf("send: %v %q %q", err, id, status)
	}
	if got.path != "/2010-04-01/Accounts/"+sid+"/Messages.json" || got.user != sid || got.to != "+61412345678" || got.body != "On my way 🏁" {
		t.Fatalf("request: %+v", got)
	}
	if _, _, err := sendSMS(smsReq{SID: sid, Token: "bad", From: "+61400000000", To: "+61412345678", Body: "x"}); err == nil || strings.Contains(err.Error(), "bad") {
		t.Fatalf("401 should fail without echoing the token: %v", err)
	}
	if _, _, err := sendSMS(smsReq{SID: "nope", Token: "t", From: "+61400000000", To: "+61412345678", Body: "x"}); err == nil {
		t.Fatal("bad SID accepted")
	}
	if _, _, err := sendSMS(smsReq{SID: sid, Token: "t", From: "+61400000000", To: "0412", Body: "x"}); err == nil {
		t.Fatal("bad number accepted")
	}
	t.Setenv("SB_TWILIO_BASE", "http://evil.example")
	if twilioBase() != "https://api.twilio.com" {
		t.Fatal("test base URL must only ever point at this computer")
	}
}

func TestSendHandlersGuarded(t *testing.T) {
	for _, h := range []struct {
		path, kind string
		fn         http.HandlerFunc
	}{{"/__sb_smtp", "smtp", smtpHandler}, {"/__sb_sms", "sms", smsHandler}} {
		body, _ := json.Marshal(map[string]string{"x": "y"})
		r := httptest.NewRequest("POST", h.path, bytes.NewReader(body))
		w := httptest.NewRecorder()
		h.fn(w, r)
		if w.Code != 403 {
			t.Fatalf("%s without header: %d", h.path, w.Code)
		}
		r = httptest.NewRequest("POST", h.path, bytes.NewReader(body))
		r.Header.Set("X-Second-Brain", h.kind)
		r.Header.Set("Origin", "https://evil.example")
		w = httptest.NewRecorder()
		h.fn(w, r)
		if w.Code != 403 {
			t.Fatalf("%s cross-origin: %d", h.path, w.Code)
		}
		r = httptest.NewRequest("GET", h.path, nil)
		r.Header.Set("X-Second-Brain", h.kind)
		w = httptest.NewRecorder()
		h.fn(w, r)
		if w.Code != 405 {
			t.Fatalf("%s GET: %d", h.path, w.Code)
		}
	}
	// a failed SMTP send never echoes the password
	body, _ := json.Marshal(smtpReq{Host: "127.0.0.1", Port: 1, User: "u", Pass: "super-secret-pw", From: "a@b.example", To: []string{"c@d.example"}, Mime: "x"})
	r := httptest.NewRequest("POST", "/__sb_smtp", bytes.NewReader(body))
	r.Header.Set("X-Second-Brain", "smtp")
	w := httptest.NewRecorder()
	smtpHandler(w, r)
	if w.Code == 200 || strings.Contains(w.Body.String(), "super-secret-pw") {
		t.Fatalf("smtp error leaked or succeeded: %d %s", w.Code, w.Body.String())
	}
}

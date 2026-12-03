// Sending for the web app (only after the user presses Send in the compose screen, after the undo delay):
//
//	POST /__sb_smtp  — email through the user's own SMTP server (TLS or STARTTLS required unless it's this computer)
//	POST /__sb_sms   — a text through the user's own Twilio account (HTTPS)
//
// Same guards as IMAP: custom header, same-origin, this computer only. Passwords/tokens are used once, never stored or logged.
package main

import (
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/smtp"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var (
	reAddr  = regexp.MustCompile(`^[^\s@<>(),;:"\[\]\\]+@[^\s@<>(),;:"\[\]\\]+\.[^\s@<>(),;:"\[\]\\]{2,}$`)
	rePhone = regexp.MustCompile(`^\+[1-9]\d{7,14}$`)
	reSID   = regexp.MustCompile(`^AC[0-9a-fA-F]{32}$`)
)

// guard: true if this request may use a sending/IMAP endpoint
func guard(w http.ResponseWriter, r *http.Request, kind string) bool {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-Second-Brain") != kind {
		jsonErr(w, http.StatusForbidden, "only the "+brand+" app can ask for this")
		return false
	}
	if o := r.Header.Get("Origin"); o != "" {
		if u := strings.TrimPrefix(o, "http://"); u == o || !plainAllowed(strings.Split(u, ":")[0]) {
			jsonErr(w, http.StatusForbidden, "only the "+brand+" app can ask for this")
			return false
		}
	}
	if r.Method != http.MethodPost {
		jsonErr(w, http.StatusMethodNotAllowed, "POST only")
		return false
	}
	return true
}

type smtpReq struct {
	Host string   `json:"host"`
	Port int      `json:"port"`
	User string   `json:"user"`
	Pass string   `json:"pass"`
	From string   `json:"from"`
	To   []string `json:"to"`
	Mime string   `json:"mime"`
}

func bareAddr(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.LastIndex(s, "<"); i >= 0 && strings.HasSuffix(s, ">") {
		s = s[i+1 : len(s)-1]
	}
	return s
}

func smtpHandler(w http.ResponseWriter, r *http.Request) {
	if !guard(w, r, "smtp") {
		return
	}
	var req smtpReq
	if err := json.NewDecoder(io.LimitReader(r.Body, 12<<20)).Decode(&req); err != nil {
		jsonErr(w, http.StatusBadRequest, "bad request")
		return
	}
	err := sendSMTP(req)
	req.Pass = ""
	if err != nil {
		jsonErr(w, http.StatusBadGateway, err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "to": len(req.To)})
}

func sendSMTP(req smtpReq) error {
	host := strings.TrimSpace(req.Host)
	if host == "" || strings.ContainsAny(host, "/ @") {
		return errors.New("fill in your SMTP server")
	}
	from := bareAddr(req.From)
	if !reAddr.MatchString(from) {
		return errors.New("your From address doesn't look right")
	}
	if len(req.To) == 0 || len(req.To) > 50 {
		return errors.New("add who it goes to (up to 50 people)")
	}
	var to []string
	for _, t := range req.To {
		a := bareAddr(t)
		if !reAddr.MatchString(a) {
			return fmt.Errorf("that doesn't look like an email address: %q", t)
		}
		to = append(to, a)
	}
	if req.Mime == "" || len(req.Mime) > 10<<20 {
		return errors.New("the message is empty or too big (10 MB max)")
	}
	port := req.Port
	if port == 0 {
		port = 587
	}
	addr := net.JoinHostPort(host, strconv.Itoa(port))
	tcfg := &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}
	var conn net.Conn
	var err error
	d := &net.Dialer{Timeout: 20 * time.Second}
	if port == 465 {
		conn, err = tls.DialWithDialer(d, "tcp", addr, tcfg)
	} else {
		conn, err = d.Dial("tcp", addr)
	}
	if err != nil {
		return fmt.Errorf("couldn't reach %s: %v", addr, err)
	}
	conn.SetDeadline(time.Now().Add(90 * time.Second))
	c, err := smtp.NewClient(conn, host)
	if err != nil {
		conn.Close()
		return fmt.Errorf("that server didn't answer like an email server: %v", err)
	}
	defer c.Close()
	if err := c.Hello("localhost"); err != nil {
		return err
	}
	if port != 465 {
		if ok, _ := c.Extension("STARTTLS"); ok {
			if err := c.StartTLS(tcfg); err != nil {
				return fmt.Errorf("couldn't start an encrypted connection: %v", err)
			}
		} else if !plainAllowed(host) {
			return errors.New("that server doesn't offer an encrypted connection, so " + brand + " won't send your password or email to it")
		}
	}
	if req.User != "" {
		if ok, _ := c.Extension("AUTH"); !ok {
			return errors.New("that server doesn't accept a login")
		}
		if err := c.Auth(smtp.PlainAuth("", req.User, req.Pass, host)); err != nil {
			return errors.New("login failed: check your username and app password")
		}
	}
	if err := c.Mail(from); err != nil {
		return fmt.Errorf("the server refused the From address: %v", err)
	}
	for _, a := range to {
		if err := c.Rcpt(a); err != nil {
			return fmt.Errorf("the server refused %s: %v", a, err)
		}
	}
	wc, err := c.Data()
	if err != nil {
		return err
	}
	if _, err := io.WriteString(wc, strings.ReplaceAll(strings.ReplaceAll(req.Mime, "\r\n", "\n"), "\n", "\r\n")); err != nil {
		return err
	}
	if err := wc.Close(); err != nil {
		return fmt.Errorf("the server didn't accept the message: %v", err)
	}
	return c.Quit()
}

type smsReq struct {
	SID   string `json:"sid"`
	Token string `json:"token"`
	From  string `json:"from"`
	To    string `json:"to"`
	Body  string `json:"body"`
}

// twilioBase is https://api.twilio.com; tests may point it at a local fake with SB_TWILIO_BASE=http://127.0.0.1:port
func twilioBase() string {
	if b := os.Getenv("SB_TWILIO_BASE"); b != "" {
		if u, err := url.Parse(b); err == nil && u.Scheme == "http" && plainAllowed(u.Hostname()) {
			return strings.TrimRight(b, "/")
		}
	}
	return "https://api.twilio.com"
}

var httpc = &http.Client{Timeout: 30 * time.Second}

func smsHandler(w http.ResponseWriter, r *http.Request) {
	if !guard(w, r, "sms") {
		return
	}
	var req smsReq
	if err := json.NewDecoder(io.LimitReader(r.Body, 64<<10)).Decode(&req); err != nil {
		jsonErr(w, http.StatusBadRequest, "bad request")
		return
	}
	id, status, err := sendSMS(req)
	req.Token = ""
	if err != nil {
		jsonErr(w, http.StatusBadGateway, err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "id": id, "status": status})
}

func sendSMS(req smsReq) (string, string, error) {
	if !reSID.MatchString(req.SID) || req.Token == "" {
		return "", "", errors.New("fill in your Twilio Account SID (starts with AC) and auth token")
	}
	if !rePhone.MatchString(req.From) || !rePhone.MatchString(req.To) {
		return "", "", errors.New("phone numbers must look like +61412345678")
	}
	if strings.TrimSpace(req.Body) == "" || len([]rune(req.Body)) > 1600 {
		return "", "", errors.New("the text is empty or too long (1600 characters max)")
	}
	form := url.Values{"To": {req.To}, "From": {req.From}, "Body": {req.Body}}
	hr, _ := http.NewRequest(http.MethodPost, twilioBase()+"/2010-04-01/Accounts/"+req.SID+"/Messages.json", strings.NewReader(form.Encode()))
	hr.SetBasicAuth(req.SID, req.Token)
	hr.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, err := httpc.Do(hr)
	if err != nil {
		return "", "", errors.New("couldn't reach Twilio — check your internet connection")
	}
	defer res.Body.Close()
	var j struct {
		SID     string `json:"sid"`
		Status  string `json:"status"`
		Message string `json:"message"`
	}
	json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&j)
	switch {
	case res.StatusCode == 401:
		return "", "", errors.New("Twilio didn't accept your Account SID or auth token")
	case res.StatusCode >= 300:
		if j.Message != "" {
			return "", "", errors.New("Twilio: " + j.Message)
		}
		return "", "", fmt.Errorf("Twilio error %d", res.StatusCode)
	}
	return j.SID, j.Status, nil
}

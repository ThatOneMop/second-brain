// IMAP download for the web app: browsers can't speak IMAP, so the desktop app fetches your mail for it.
// Only the app itself can ask (custom header, same-origin, this computer only). Your password is used for this one
// download and never saved or logged. Connections are encrypted (TLS / STARTTLS) unless the server is this computer.
package main

import (
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/emersion/go-imap"
	"github.com/emersion/go-imap/client"
)

type imapReq struct {
	Host     string `json:"host"`
	Port     int    `json:"port"`
	User     string `json:"user"`
	Password string `json:"password"`
	Months   int    `json:"months"`
	Max      int    `json:"max"`
	Mailbox  string `json:"mailbox"`
}

const maxTotalBytes = 400 << 20 // stop at ~400 MB so the app stays responsive

var errLogin = errors.New("login failed: check your username and app password (many providers need an app password for IMAP)")

func plainAllowed(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func jsonErr(w http.ResponseWriter, code int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(map[string]string{"error": msg})
}

func imapHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-Second-Brain") != "imap" {
		jsonErr(w, http.StatusForbidden, "only the "+brand+" app can ask for this")
		return
	}
	if o := r.Header.Get("Origin"); o != "" {
		if u := strings.TrimPrefix(o, "http://"); u == o || !plainAllowed(strings.Split(u, ":")[0]) {
			jsonErr(w, http.StatusForbidden, "only the "+brand+" app can ask for this")
			return
		}
	}
	if r.Method != http.MethodPost {
		jsonErr(w, http.StatusMethodNotAllowed, "POST only")
		return
	}
	var req imapReq
	if err := json.NewDecoder(io.LimitReader(r.Body, 64<<10)).Decode(&req); err != nil {
		jsonErr(w, http.StatusBadRequest, "bad request")
		return
	}
	req.Host = strings.TrimSpace(req.Host)
	if req.Host == "" || req.User == "" || req.Password == "" || strings.ContainsAny(req.Host, "/ @") {
		jsonErr(w, http.StatusBadRequest, "fill in the server, username and app password")
		return
	}
	msgs, skipped, err := fetchIMAP(req)
	req.Password = ""
	if err != nil {
		code := http.StatusBadGateway
		if errors.Is(err, errLogin) {
			code = http.StatusUnauthorized
		}
		jsonErr(w, code, err.Error())
		return
	}
	out := make([]string, len(msgs))
	for i, m := range msgs {
		out[i] = base64.StdEncoding.EncodeToString(m)
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"messages": out, "skipped": skipped})
}

func fetchIMAP(req imapReq) ([][]byte, int, error) {
	if req.Port == 0 {
		req.Port = 993
	}
	if req.Port < 1 || req.Port > 65535 {
		return nil, 0, errors.New("that port number isn't valid")
	}
	if req.Max <= 0 || req.Max > 20000 {
		req.Max = 5000
	}
	if req.Mailbox == "" {
		req.Mailbox = "INBOX"
	}
	addr := net.JoinHostPort(req.Host, strconv.Itoa(req.Port))
	dialer := &net.Dialer{Timeout: 20 * time.Second}
	var c *client.Client
	var err error
	if req.Port == 993 || (!plainAllowed(req.Host) && req.Port != 143) {
		c, err = client.DialWithDialerTLS(dialer, addr, &tls.Config{ServerName: req.Host, MinVersion: tls.VersionTLS12})
	} else {
		c, err = client.DialWithDialer(dialer, addr)
		if err == nil && !plainAllowed(req.Host) {
			if ok, _ := c.SupportStartTLS(); !ok {
				c.Logout()
				return nil, 0, errors.New("that server doesn't offer an encrypted connection, so " + brand + " won't send your password to it")
			}
			err = c.StartTLS(&tls.Config{ServerName: req.Host, MinVersion: tls.VersionTLS12})
		}
	}
	if err != nil {
		return nil, 0, fmt.Errorf("couldn't connect to %s: %v", addr, err)
	}
	defer c.Logout()
	c.Timeout = 2 * time.Minute
	if err := c.Login(req.User, req.Password); err != nil {
		return nil, 0, errLogin
	}
	if _, err := c.Select(req.Mailbox, true); err != nil { // read-only: nothing is marked as read
		return nil, 0, fmt.Errorf("couldn't open the %s folder", req.Mailbox)
	}
	crit := imap.NewSearchCriteria()
	if req.Months > 0 {
		crit.Since = time.Now().AddDate(0, -req.Months, 0)
	}
	uids, err := c.UidSearch(crit)
	if err != nil {
		return nil, 0, fmt.Errorf("search failed: %v", err)
	}
	skipped := 0
	if len(uids) > req.Max { // newest ones
		skipped = len(uids) - req.Max
		uids = uids[len(uids)-req.Max:]
	}
	if len(uids) == 0 {
		return nil, skipped, nil
	}
	set := new(imap.SeqSet)
	set.AddNum(uids...)
	section := &imap.BodySectionName{Peek: true}
	ch := make(chan *imap.Message, 32)
	done := make(chan error, 1)
	go func() { done <- c.UidFetch(set, []imap.FetchItem{section.FetchItem()}, ch) }()
	var out [][]byte
	total := 0
	for m := range ch {
		lit := m.GetBody(section)
		if lit == nil {
			continue
		}
		b, err := io.ReadAll(io.LimitReader(lit, 50<<20))
		if err != nil {
			continue
		}
		if total+len(b) > maxTotalBytes {
			skipped++
			continue
		}
		total += len(b)
		out = append(out, b)
	}
	if err := <-done; err != nil {
		return out, skipped, fmt.Errorf("download stopped: %v", err)
	}
	return out, skipped, nil
}

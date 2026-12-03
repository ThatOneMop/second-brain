// Second Brain desktop app: serves the built-in web app on this computer only (127.0.0.1)
// and opens it in an app window (Edge/Chrome) or your normal browser. No internet needed.
package main

import (
	"embed"
	"flag"
	"fmt"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"time"
)

//go:embed all:webapp
var files embed.FS

var version = "dev"

// brand is set at build time from web-app/js/config.js (productName) — see tools/build-desktop.sh
var brand = "Second Brain"

const defaultPort = 8765 // same address as the older launcher, so your notes stay in the same browser storage

func main() {
	port := flag.Int("port", defaultPort, "port to use on this computer")
	noBrowser := flag.Bool("no-browser", false, "don't open a window")
	plainBrowser := flag.Bool("browser", false, "open in the normal browser instead of an app window")
	showVersion := flag.Bool("version", false, "print the version")
	idle := flag.Duration("idle-exit", 8*time.Hour, "quit after this long with no use (0 = never)")
	flag.Parse()
	if *showVersion {
		fmt.Println(brand+" desktop", version)
		return
	}
	for _, t := range [][2]string{{".js", "text/javascript; charset=utf-8"}, {".webmanifest", "application/manifest+json"}, {".svg", "image/svg+xml"}, {".json", "application/json"}, {".i8", "application/octet-stream"}, {".f32", "application/octet-stream"}} {
		_ = mime.AddExtensionType(t[0], t[1])
	}

	url := fmt.Sprintf("http://127.0.0.1:%d/", *port)
	if alreadyRunning(*port) { // a second launch just opens another window
		fmt.Println(brand+" is already running at", url)
		if !*noBrowser {
			open(url, *plainBrowser)
		}
		return
	}
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", *port))
	if err != nil {
		for p := *port + 1; p < *port+20 && err != nil; p++ {
			ln, err = net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", p))
			if err == nil {
				url = fmt.Sprintf("http://127.0.0.1:%d/", p)
				fmt.Printf("Note: port %d is busy, so this time "+brand+" uses %s.\nNotes saved here are kept separately from the usual address.\n", *port, url)
			}
		}
		if err != nil {
			fail("Couldn't start: " + err.Error())
		}
	}

	sub, _ := fs.Sub(files, "webapp")
	static := http.FileServer(http.FS(sub))
	var last atomic.Int64
	last.Store(time.Now().Unix())
	quit := make(chan struct{}, 1)
	mux := http.NewServeMux()
	mux.HandleFunc("/__sb_ping", func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("second-brain " + version)) })
	mux.HandleFunc("/__sb_quit", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.Header.Get("X-Second-Brain") != "quit" { // only the app's own button
			http.Error(w, "no", http.StatusForbidden)
			return
		}
		w.Write([]byte("bye"))
		quit <- struct{}{}
	})
	mux.HandleFunc("/__sb_imap", func(w http.ResponseWriter, r *http.Request) { last.Store(time.Now().Unix()); imapHandler(w, r) })
	mux.HandleFunc("/__sb_smtp", func(w http.ResponseWriter, r *http.Request) { last.Store(time.Now().Unix()); smtpHandler(w, r) })
	mux.HandleFunc("/__sb_sms", func(w http.ResponseWriter, r *http.Request) { last.Store(time.Now().Unix()); smsHandler(w, r) })
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		last.Store(time.Now().Unix())
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Second-Brain-Desktop", version)
		h.Set("Referrer-Policy", "no-referrer")
		if strings.HasPrefix(r.URL.Path, "/models/") {
			h.Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			h.Set("Cache-Control", "no-cache")
		}
		static.ServeHTTP(w, r)
	})
	srv := &http.Server{Handler: hostCheck(mux), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
			fail(err.Error())
		}
	}()

	fmt.Printf(brand+" %s is running at %s\nYour notes stay on this computer. Keep this window open while you use it — close it (or press Ctrl+C) to quit.\n", version, url)
	if !*noBrowser {
		open(url, *plainBrowser)
	}
	tick := time.NewTicker(time.Minute)
	for {
		select {
		case <-quit:
			time.Sleep(300 * time.Millisecond)
			fmt.Println("Bye!")
			return
		case <-tick.C:
			if *idle > 0 && time.Since(time.Unix(last.Load(), 0)) > *idle {
				fmt.Println("Not used for a while — quitting. Open " + brand + " again any time.")
				return
			}
		}
	}
}

// only answer requests addressed to this computer (blocks DNS-rebinding tricks from websites)
func hostCheck(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host := r.Host
		if h, _, err := net.SplitHostPort(r.Host); err == nil {
			host = h
		}
		if host != "127.0.0.1" && host != "localhost" {
			http.Error(w, brand+" only answers on this computer", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func alreadyRunning(port int) bool {
	c := http.Client{Timeout: 800 * time.Millisecond}
	r, err := c.Get(fmt.Sprintf("http://127.0.0.1:%d/__sb_ping", port))
	if err != nil {
		return false
	}
	defer r.Body.Close()
	b := make([]byte, 12)
	n, _ := r.Body.Read(b)
	return strings.HasPrefix(string(b[:n]), "second-brain")
}

// an app window (no address bar) in Edge or Chrome if we can find one, otherwise the normal browser
func open(url string, plain bool) {
	if !plain {
		for _, b := range appBrowsers() {
			if _, err := os.Stat(b); err == nil || (!strings.Contains(b, string(os.PathSeparator)) && lookPath(b)) {
				if exec.Command(b, "--app="+url, "--new-window").Start() == nil {
					return
				}
			}
		}
	}
	var err error
	switch runtime.GOOS {
	case "windows":
		err = exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	case "darwin":
		err = exec.Command("open", url).Start()
	default:
		err = exec.Command("xdg-open", url).Start()
	}
	if err != nil {
		fmt.Println("Open this in your browser:", url)
	}
}

func lookPath(b string) bool { _, err := exec.LookPath(b); return err == nil }

func appBrowsers() []string {
	switch runtime.GOOS {
	case "windows":
		var out []string
		for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
			if d := os.Getenv(env); d != "" {
				out = append(out, filepath.Join(d, `Microsoft\Edge\Application\msedge.exe`), filepath.Join(d, `Google\Chrome\Application\chrome.exe`))
			}
		}
		return out
	case "darwin":
		return []string{"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Chromium.app/Contents/MacOS/Chromium"}
	default:
		return []string{"google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"}
	}
}

func fail(msg string) {
	fmt.Fprintln(os.Stderr, brand+":", msg)
	if runtime.GOOS == "windows" {
		fmt.Println("Press Enter to close.")
		fmt.Scanln()
	}
	os.Exit(1)
}

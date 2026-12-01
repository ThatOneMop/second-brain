// Runs before first paint so the right theme shows straight away.
(function () { try { var d = document.documentElement; d.dataset.theme = localStorage.getItem('sb-theme') || 'auto'; var a = localStorage.getItem('sb-accent'); if (a) d.dataset.accent = a; } catch (e) { document.documentElement.dataset.theme = 'auto'; } })();

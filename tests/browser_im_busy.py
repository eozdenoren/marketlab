"""Real-browser check of the Integrated Module page when the class record is busy: the page sends a request again by
itself (sign-in, the data, a save), says so plainly when the record stays busy, and never sends a purchase twice.
The script is the real backend/IM.gs in a node vm (tests/im_server.js), which is told to refuse the next few requests.
    python3 tests/browser_im_busy.py"""
import datetime
import http.server
import json
import os
import socketserver
import subprocess
import sys
import tempfile
import threading
import urllib.request

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CLS = "CM17AUT26"
M = json.load(open(os.path.join(ROOT, "backend", "im_example_market.json")))
L = M["lima"]
errors = []


def check(cond, msg):
    if not cond:
        errors.append(msg)
        print("FAIL:", msg)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def main():
    dist = tempfile.mkdtemp(prefix="im_busy_")
    seed = os.path.join(dist, "seed.json")
    json.dump({"marketlab_groups": [["CM03AUT26A", "Group 2", "0001", "Ana, Bo", "2026-11-09T10:00:00Z"]], "password": "Sesame-42"}, open(seed, "w"))
    srv = subprocess.Popen(["node", os.path.join(HERE, "im_server.js"), seed], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    info = json.loads(srv.stdout.readline())
    base = "http://127.0.0.1:%d" % info["port"]; endpoint = base + "/exec"
    httpd = socketserver.TCPServer(("127.0.0.1", 0), lambda *a, **k: Quiet(*a, directory=dist, **k))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    app_url = "http://127.0.0.1:%d" % httpd.server_address[1]
    cfg = os.path.join(dist, "config.json")
    json.dump({"endpoint": "https://marketlab.invalid/exec", "token": "page-token", "admin_token": "admin-token-0123456789", "app_url": app_url, "classes": ["CM03AUT26A"],
               "pricing": {"endpoint": "https://pricing.invalid/exec", "token": "pricing-token", "admin_token": "pricing-admin-0123456789"},
               "im": {"endpoint": endpoint, "token": info["token"], "admin_token": info["admin_token"], "classes": [CLS]}}, open(cfg, "w"))
    subprocess.check_call([sys.executable, os.path.join(ROOT, "build.py"), "--config", cfg, "--out", os.path.join(dist, "index.html")], stdout=subprocess.DEVNULL)

    def call(body, token):
        body = dict(body, token=token); body["class"] = CLS
        return json.load(urllib.request.urlopen(urllib.request.Request(endpoint, data=json.dumps(body).encode(), headers={"Content-Type": "text/plain"})))

    def trouble(n, kind="busy"):
        urllib.request.urlopen("%s/_trouble?n=%d&kind=%s" % (base, n, kind)).read()

    def calls():
        return json.load(urllib.request.urlopen(base + "/_calls"))

    def sheets():
        return json.load(urllib.request.urlopen(base + "/_sheets"))["own"]

    now = datetime.datetime.now(datetime.timezone.utc)
    keys = ["open", "t12_due", "t3_open", "r1_due", "r1_show", "t3_due"]
    call({"action": "schedule", "schedule": {k: (now + datetime.timedelta(hours=h)).isoformat() for k, h in zip(keys, [-1, 2, 3, 4, 5, 6])}}, info["admin_token"])
    me = {"group": "Group 2", "pin": "0001"}
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ctx = browser.new_context(viewport={"width": 1280, "height": 1000})
            ctx.add_init_script("window.IM_RETRY_MS = 40;")
            pg = ctx.new_page()
            pg.on("pageerror", lambda e: errors.append("page error: %s" % e))
            pg.on("dialog", lambda d: d.accept())

            # signing in while the record is busy: the page asks again by itself and gets in, with its data
            pg.goto(app_url + "/im.html?class=" + CLS)
            trouble(2, "busy")
            pg.fill("#group-number", "2"); pg.fill("#group-pin", "0001"); pg.click("#group-save")
            pg.wait_for_selector("#dl-survey")
            c = calls()
            check("Group 2" in pg.inner_text("#group-panel") and c["refused"] == 2 and c["answered"] >= 2, "a busy record at sign-in: the page asks again and signs in (%s)" % c)

            # saving while Google answers with its error page: the page sends the save again, and it is saved once
            for kind in ("eco", "bus"):
                for k in range(len(L["forecast_prices"]["economy" if kind == "eco" else "business"])):
                    pg.fill("#fc-%s-%d-best" % (kind, k), "20"); pg.fill("#fc-%s-%d-low" % (kind, k), "10"); pg.fill("#fc-%s-%d-high" % (kind, k), "30")
            trouble(3, "html")
            pg.click("#t1b-save")
            pg.wait_for_function("document.getElementById('tab-lima').innerText.indexOf('Saved. You can change it') >= 0")
            rows = [r for r in sheets()["entries"] if r[3] == "t1b"]
            check(len(rows) == 1 and calls()["refused"] == 3, "a save refused three times by Google's error page is sent again and saved once")

            # the record stays busy: the page gives up after four tries and says so; nothing is saved
            pg.fill("#fc-eco-0-best", "25")
            trouble(50, "busy")
            pg.click("#t1b-save")
            pg.wait_for_selector("#tab-lima .problem")
            c = calls(); trouble(0)
            check("The class record is busy. Wait a few seconds and try again." in pg.inner_text("#tab-lima") and c["refused_posts"] == 4 and c["answered"] == 0, "a record that stays busy: four tries, then a plain message (%s)" % c)
            check(len([r for r in sheets()["entries"] if r[3] == "t1b"]) == 1 and pg.input_value("#fc-eco-0-best") == "25", "nothing was saved and the group's typing is kept")
            pg.click("#t1b-save")
            pg.wait_for_function("document.getElementById('tab-lima').innerText.indexOf('Saved. You can change it') >= 0")
            check(json.loads([r for r in sheets()["entries"] if r[3] == "t1b"][-1][4])["eco"][0]["best"] == 25, "pressing Save again saves it")

            # a purchase is sent once, whatever happens
            call(dict(me, action="save", item="t1a", value={"eco": [v + 5 for v in L["economy"]], "bus": [v - 5 for v in L["business"]]}), info["token"])
            pg.reload(); pg.wait_for_selector("#buy")
            trouble(50, "busy")
            pg.click("#buy")
            pg.wait_for_function("document.getElementById('tab-lima').innerText.indexOf('The class record is busy') >= 0")
            c = calls(); trouble(0)
            check(c["refused_posts"] == 1, "a purchase that meets a busy record is sent once, not again (%s)" % c)
            check(len(sheets().get("waves", [])) <= 1 and "Bought so far: 0 of" in pg.inner_text("#tab-lima"), "and it buys nothing")
            pg.wait_for_selector("#buy")
            pg.click("#buy")
            pg.wait_for_function("document.getElementById('tab-lima').innerText.indexOf('Wave bought') >= 0")
            waves = [r for r in sheets()["waves"][1:]]
            check(len(waves) == 1 and "Bought so far: 1 of" in pg.inner_text("#tab-lima") and "%d passengers who replied" % (len(L["waves"][0]) + len(L["extra"][0][0])) in pg.inner_text("#tab-lima"), "the next press buys one wave, and the survey grows")
            browser.close()
    finally:
        srv.terminate(); httpd.shutdown()
    print("FAILED: %d" % len(errors) if errors else "browser check of a busy class record: all checks pass")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()

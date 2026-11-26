"""Real-browser check of the Integrated Module app: im.html and im_instructor.html against the real backend/IM.gs
(the template with its made-up example market) served by tests/im_server.js (node vm, fake sheets). The instructor
sets the times; Group 2 signs in, downloads its data, uploads predictions, saves a forecast, buys a survey wave,
answers Task 2 and Task 3; other groups answer through the script; times move on; results are worked out on the
instructor page, released, and seen by the group. Numbers on the pages are compared with ones worked out here.
    python3 tests/browser_im.py [shots_dir]"""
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
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/im_shots"
os.makedirs(OUT, exist_ok=True)
CLS = "CM17AUT26"
PIN = {2: "0001", 17: "4321", 33: "2222", 5: "1005"}
SOURCE = {2: "CM03AUT26A", 5: "CM03AUT26A", 17: "CM03AUT26B", 33: "CM03AUT26C"}
M = json.load(open(os.path.join(ROOT, "backend", "im_example_market.json")))
L, K = M["lima"], M["nairobi"]
errors = []


def check(cond, msg):
    if not cond:
        errors.append(msg)
        print("FAIL:", msg)


def dollars(x):
    return "${:,}".format(int(round(x)))


def against(mine, rival):
    """the app's price rule, worked out again here"""
    es = sorted(K["economy"], reverse=True); us = sorted([b - e for e, b in zip(K["economy"], K["business"])], reverse=True); n = M["n"]
    T = mine[0] + mine[1] + rival[0] + rival[1]; Kb = mine[1] + rival[1]
    pe = es[min(T, n) - 1]; pu = us[min(Kb, n) - 1] if Kb else us[0]
    sold_b = min(Kb, n); sold_e = max(0, min(T, n) - sold_b); fill_e = sold_e / (T - Kb) if T - Kb else 1; fill_b = sold_b / Kb if Kb else 1
    return mine[0] * fill_e * pe + mine[1] * fill_b * (pe + pu) - 600 * mine[0] - 1800 * mine[1]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def main():
    dist = tempfile.mkdtemp(prefix="im_")
    seed = os.path.join(dist, "seed.json")
    json.dump({"marketlab_groups": [[SOURCE[n], "Group %d" % n, PIN[n], "Ana, Bo" if n == 2 else "", "2026-11-09T10:00:00Z"] for n in PIN], "password": "Sesame-42"}, open(seed, "w"))
    srv = subprocess.Popen(["node", os.path.join(HERE, "im_server.js"), seed], stdout=subprocess.PIPE, text=True)
    info = json.loads(srv.stdout.readline())
    endpoint = "http://127.0.0.1:%d/exec" % info["port"]
    httpd = socketserver.TCPServer(("127.0.0.1", 0), lambda *a, **k: Quiet(*a, directory=dist, **k))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    app_url = "http://127.0.0.1:%d" % httpd.server_address[1]
    cfg = os.path.join(dist, "config.json")
    json.dump({"endpoint": "https://marketlab.invalid/exec", "token": "page-token", "admin_token": "admin-token-0123456789", "app_url": app_url, "classes": ["CM03AUT26A", "LIVE-TEST"],
               "pricing": {"endpoint": "https://pricing.invalid/exec", "token": "pricing-token", "admin_token": "pricing-admin-0123456789"},
               "im": {"endpoint": endpoint, "token": info["token"], "admin_token": info["admin_token"], "classes": [CLS, "LIVE-TEST"]}}, open(cfg, "w"))
    subprocess.check_call([sys.executable, os.path.join(ROOT, "build.py"), "--config", cfg, "--out", os.path.join(dist, "index.html")], stdout=subprocess.DEVNULL)
    for name in ("im.html", "im_instructor.html"):
        html = open(os.path.join(dist, name)).read()
        check(info["admin_token"] not in html and "Sesame-42" not in html, name + " holds no admin token and no password")
        check(str(L["benchmarks"]["mixed"]["profit"]).split(".")[0] not in html and '"economy":[' not in html, name + " holds nothing of the market")
        check("cournot" not in html.lower() and "nash" not in html.lower(), name + " names no model")
    student = open(os.path.join(dist, "im.html")).read().lower()
    check("upgrade" not in student and "clearing" not in student and "fieldaverage" not in student, "the class page holds nothing of Task 3's price rule")

    def post(n, action, **extra):
        body = dict(token=info["token"], action=action, group="Group %d" % n, pin=PIN[n], **extra); body["class"] = CLS
        return json.load(urllib.request.urlopen(urllib.request.Request(endpoint, data=json.dumps(body).encode(), headers={"Content-Type": "text/plain"})))

    def admin_post(action, **extra):
        body = dict(token=info["admin_token"], action=action, **extra); body["class"] = CLS
        return json.load(urllib.request.urlopen(urllib.request.Request(endpoint, data=json.dumps(body).encode(), headers={"Content-Type": "text/plain"})))

    def times(hours):
        now = datetime.datetime.now(datetime.timezone.utc)
        keys = ["open", "t12_due", "t3_open", "r1_due", "r1_show", "t3_due"]
        return admin_post("schedule", schedule={k: (now + datetime.timedelta(hours=h)).isoformat() for k, h in zip(keys, hours)})

    fc = {"eco": [{"best": 30, "low": 20, "high": 40} for _ in L["forecast_prices"]["economy"]], "bus": [{"best": 10, "low": 5, "high": 20} for _ in L["forecast_prices"]["business"]]}
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()

            def fresh(width=1280, height=1000):
                ctx = browser.new_context(viewport={"width": width, "height": height}, accept_downloads=True)
                pg = ctx.new_page()
                pg.on("pageerror", lambda e: errors.append("page error: %s" % e))
                return ctx, pg

            # ---- the instructor sets the times --------------------------------------------------------------------
            ictx, ins = fresh()
            ins.goto(app_url + "/im_instructor.html")
            ins.fill("#pw", "wrong"); ins.click("#signin-btn"); ins.wait_for_selector("#signin-error:not([hidden])")
            check("Wrong password" in ins.inner_text("#signin-error"), "a wrong password is refused")
            ins.fill("#pw", "Sesame-42"); ins.click("#signin-btn"); ins.wait_for_selector("#view-times .times-form")
            check("made-up example market" in ins.inner_text("#class-bar") and "nothing is open" in ins.inner_text("#class-bar"), "the instructor page names the market and says nothing is open")
            now = datetime.datetime.now()
            for key, h in zip(["open", "t12_due", "t3_open", "r1_due", "r1_show", "t3_due"], [-1, 2, 3, 4, 5, 6]):
                ins.fill("#time-" + key, (now + datetime.timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M"))
            ins.click("#times-save"); ins.wait_for_function("document.getElementById('class-bar').innerText.indexOf('Times saved') >= 0")
            check("Tasks 1 and 2 open" in ins.inner_text("#class-bar"), "after saving the times, Tasks 1 and 2 are open")
            ins.screenshot(path=os.path.join(OUT, "01_instructor_times.png"), full_page=True)

            # ---- Group 2 signs in and works on the Lima route ---------------------------------------------------
            sctx, pg = fresh()
            pg.goto(app_url + "/im.html?class=" + CLS)
            check("Sign in with your group number" in pg.inner_text("#tab-lima"), "before signing in the page asks for the group")
            pg.fill("#group-number", "2"); pg.fill("#group-pin", "0001"); pg.click("#group-save")
            pg.wait_for_selector("#dl-survey")
            check("Group 2" in pg.inner_text("#group-panel") and "Ana, Bo" in pg.inner_text("#group-panel"), "Group 2 is signed in with its Marketplace Laboratory PIN")
            text = pg.inner_text("#tab-lima")
            check("%d passengers who replied" % len(L["waves"][0]) in text and text.index("lima_survey.csv has") < text.index("Download lima_passengers.csv"), "the page describes the two files, with the number of replies, above the buttons")
            check(text.index("Task 1, Part B") < text.index("Task 2: buying more survey replies") < text.index("Task 2: recommendations"), "buying survey waves is part of Task 2")
            when = pg.inner_text("#times")
            check("Tasks 1 and 2 (Lima route)" in when and "Due " in when and "Task 3 (Nairobi route)" in when and "Released on" in when and "Scenario" not in when, "the deadlines: one line per route, and no scenario named before Task 3 is released")
            with pg.expect_download() as dl:
                pg.click("#dl-survey")
            survey = open(dl.value.path()).read().strip().split("\n")
            check(len(survey) == len(L["waves"][0]) + 1 and survey[0].startswith("observation,economy_valuation,business_valuation,age,annual_household_income,purpose_of_trip"), "lima_survey.csv: a header and one row per reply")
            ids = [int(r.split(",")[0]) - 1 for r in survey[1:]]
            check(ids == L["waves"][1] and all(int(r.split(",")[1]) == L["economy"][i] for r, i in zip(survey[1:], ids)), "the file holds Group 2's own wave with the surveyed passengers' valuations")
            with pg.expect_download() as dl:
                pg.click("#dl-passengers")
            passengers = open(dl.value.path()).read().strip().split("\n")
            check(len(passengers) == M["n"] + 1 and "economy" not in passengers[0], "lima_passengers.csv: every passenger, no valuations")
            pg.screenshot(path=os.path.join(OUT, "02_lima_open.png"), full_page=True)

            # Task 1 Part A: the template; a broken file and one with the columns exchanged are refused; a good file is shown, then saved on confirmation
            with pg.expect_download() as dl:
                pg.click("#dl-template")
            tpl = open(dl.value.path()).read().strip().split("\n")
            check(dl.value.suggested_filename == "lima_predictions_template.csv" and tpl[0] == "observation,economy_valuation,business_valuation" and len(tpl) == M["n"] + 1 and tpl[1] == "1,," and tpl[-1] == "%d,," % M["n"],
                  "the template: the three column names and every passenger number")
            head = "observation,economy_valuation,business_valuation\n"
            bad = os.path.join(dist, "bad.csv"); open(bad, "w").write(head + "1,900,2000\n2,900\n")
            pg.set_input_files("#t1a-file", bad); pg.wait_for_selector("#tab-lima .problem")
            check("Nothing was saved" in pg.inner_text("#tab-lima") and "Line 3 has 2 cells" in pg.inner_text("#tab-lima"), "a broken predictions file is refused with the reason")
            swapped = os.path.join(dist, "swapped.csv")
            open(swapped, "w").write(head + "".join("%d,%d,%d\n" % (i + 1, L["business"][i], L["economy"][i]) for i in range(M["n"])))
            pg.set_input_files("#t1a-file", swapped); pg.wait_for_function("document.getElementById('tab-lima').innerText.indexOf('exchanged') >= 0")
            thousands = os.path.join(dist, "thousands.csv")
            open(thousands, "w").write(head.replace(",", ";") + "".join("%d;%.3f;%.3f\n" % (i + 1, L["economy"][i] / 1000, L["business"][i] / 1000) for i in range(M["n"])))
            pg.set_input_files("#t1a-file", thousands); pg.wait_for_function("document.getElementById('tab-lima').innerText.indexOf('thousands separators') >= 0")
            check("No predictions saved yet" in pg.inner_text("#tab-lima") and pg.locator("#t1a-confirm").count() == 0, "exchanged columns and numbers a thousand times too small are refused, and nothing is saved")
            good = os.path.join(dist, "good.csv")     # as a spreadsheet writes it where decimals take a comma, with an extra column
            open(good, "w").write("observation;business_valuation;economy_valuation;note\n" + "".join("%d;%d,5;%d,25;x\n" % (i + 1, L["business"][i] - 20, L["economy"][i] + 10) for i in range(M["n"])))
            check(pg.locator("#t1a-pick").is_visible() and "Upload your predictions" in pg.inner_text("#t1a-pick"), "Part A has a button to upload the predictions")
            with pg.expect_file_chooser() as chooser:
                pg.click("#t1a-pick")
            chooser.value.set_files(good); pg.wait_for_selector("#t1a-confirm")
            text = pg.inner_text("#tab-lima")
            mean_e = sum(L["economy"]) / M["n"] + 10.25
            check("Nothing is saved yet" in text and "good.csv" in text and dollars(mean_e) in text and "For comparison, your survey replies" in text and "decimal commas" in text and "ignored: note" in text and "No predictions saved yet" in text,
                  "a good file is shown before it is saved: its average (%s), the survey's figures beside it, what was ignored" % dollars(mean_e))
            check("Passenger 1: economy %s, business %s." % ("{:,.2f}".format(L["economy"][0] + 10.25), "{:,.2f}".format(L["business"][0] - 19.5)) in text, "the first passengers as the app read them")
            pg.click("#t1a-discard"); check(pg.locator("#t1a-confirm").count() == 0 and pg.locator("#t1a-file").count() == 1 and "No predictions saved yet" in pg.inner_text("#tab-lima"), "a file can be discarded: nothing is saved")
            pg.set_input_files("#t1a-file", good); pg.wait_for_selector("#t1a-confirm"); pg.click("#t1a-confirm")
            pg.wait_for_function("document.getElementById('tab-lima').innerText.indexOf('Saved: predictions for %d passengers') >= 0" % M["n"])
            check("What was saved (from good.csv)" in pg.inner_text("#tab-lima") and pg.locator("#t1a-confirm").count() == 0, "after saving, the page keeps the summary of what was saved")
            pg.reload(); pg.wait_for_selector("#dl-survey")
            check("Saved: predictions for %d passengers" % M["n"] in pg.inner_text("#tab-lima") and "What was saved (from good.csv)" in pg.inner_text("#tab-lima"), "the summary is still there after a reload")
            # Part B: a best guess outside its range is refused, then saved
            for cls, key in (("eco", "economy"), ("bus", "business")):
                for k in range(len(L["forecast_prices"][key])):
                    for f in ("best", "low", "high"):
                        pg.fill("#fc-%s-%d-%s" % (cls, k, f), str(fc[cls][k][f]))
            pg.fill("#fc-eco-0-best", "50"); pg.click("#t1b-save"); pg.wait_for_selector("#tab-lima .problem")
            check("must lie between the low and the high figure" in pg.inner_text("#tab-lima"), "a best guess outside its range is refused")
            pg.fill("#fc-eco-0-best", "30"); pg.click("#t1b-save"); pg.wait_for_function("document.getElementById('tab-lima').innerText.indexOf('or until you buy a survey wave') >= 0")
            check(" at at " not in pg.inner_text("#times") and " at " in pg.inner_text("#times"), "the times read as a day and a time")
            # a wave
            pg.once("dialog", lambda d: d.accept())
            pg.click("#buy"); pg.wait_for_function("document.getElementById('tab-lima').innerText.indexOf('Wave bought') >= 0")
            text = pg.inner_text("#tab-lima")
            check("%d replies" % (len(L["waves"][0]) + len(L["extra"][0][0])) in text and "1 of 3" in text and "Closed: a survey wave was bought" in text and "or until you buy a survey wave" not in text, "the wave arrives, is counted, and Task 1 closes")
            check(pg.locator("#t1a-file").count() == 0 and pg.locator("#t1a-pick").count() == 0 and pg.locator("#fc-eco-0-best").is_disabled(), "Task 1 can no longer be changed on the page")
            check("Your group has bought a survey wave, so your Task 1 answers are final" in text and "%d passengers who replied" % (len(L["waves"][0]) + len(L["extra"][0][0])) in text, "the page says why there is no upload button any more, and counts the new replies")
            # Task 2
            pg.fill("#t2-eco-q", "40"); pg.fill("#t2-eco-p", "1,000"); pg.fill("#t2-eco-profit", "15500")
            pg.fill("#t2-mixed-qe", "10"); pg.fill("#t2-mixed-pe", "1016"); pg.fill("#t2-mixed-qb", "31"); pg.fill("#t2-mixed-pb", "2958"); pg.fill("#t2-mixed-profit", "40000")
            pg.fill("#t2-loaner-qe", "30"); pg.fill("#t2-loaner-pe", "1100"); pg.fill("#t2-loaner-qb", "30"); pg.fill("#t2-loaner-pb", "4000"); pg.fill("#t2-loaner-profit", "20000")
            check("over" in pg.get_attribute("#loaner-space", "class"), "the loaner's space meter turns red when the seats do not fit")
            pg.fill("#t2-eco-p", "912,5"); pg.fill("#t2-mixed-profit", "$40000"); pg.fill("#t2-mixed-qe", "1e1")
            pg.click("#t2-save"); pg.wait_for_selector("#tab-lima .problem")
            text = pg.inner_text("#tab-lima")
            check("Economy class only: The price must be a plain number" in text and "Mixed-class aircraft: The predicted profit must be a plain number" in text and "Mixed-class aircraft: The number of economy seats must be a whole number" in text and "Nothing saved yet" in pg.locator("#tab-lima .task", has_text="Task 2: recommendations").inner_text(),
                  "Task 2 takes numbers only: a decimal comma, a $ sign and an exponent are refused and nothing is saved")
            pg.fill("#t2-eco-p", "1,000"); pg.fill("#t2-mixed-profit", "40000"); pg.fill("#t2-mixed-qe", "10")
            pg.click("#t2-save"); pg.wait_for_selector("#tab-lima .problem")
            check("square metres" in pg.inner_text("#tab-lima"), "a loaner that does not fit is refused")
            pg.fill("#t2-loaner-qe", "0"); pg.fill("#t2-loaner-qb", "8"); pg.fill("#t2-loaner-pb", "4376")
            pg.click("#t2-save"); pg.wait_for_function("document.querySelectorAll('#tab-lima .success').length > 0")
            pg.screenshot(path=os.path.join(OUT, "03_lima_answered.png"), full_page=True)
            pg.reload(); pg.wait_for_selector("#t2-eco-q")
            check(pg.input_value("#t2-eco-p") == "1000" and pg.input_value("#t2-loaner-qb") == "8" and pg.input_value("#t2-bus-q") == "" and pg.input_value("#fc-bus-0-high") == "20", "after a reload the saved answers are back")

            # the other groups answer through the script
            for n in (17, 33):
                check(post(n, "save", item="t1a", value={"eco": L["economy"], "bus": L["business"]})["ok"] and post(n, "save", item="t1b", value=fc)["ok"], "Group %d's Task 1" % n)
                b = L["benchmarks"]
                check(post(n, "save", item="t2", value={k: dict(b[k], profit=b[k]["profit"] + (5000 if n == 33 else 0)) for k in b})["ok"], "Group %d's Task 2" % n)

            # ---- Task 3 ---------------------------------------------------------------------------------------------
            pg.click("#main-tabs button[data-tab=nairobi]")
            check("Task 3 is released on" in pg.inner_text("#tab-nairobi"), "before its release Task 3 shows only the date")
            times([-5, -3, -1, 1, 2, 3]); pg.reload(); pg.wait_for_selector("#dl-nairobi")
            when = pg.inner_text("#times")
            check("Closed since" in when and "Scenario 4 and Scenario 5, Round 1: due" in when and "Scenario 5, final round: due" in when, "once Task 3 is released its two deadlines are listed under Task 3")
            with pg.expect_download() as dl:
                pg.click("#dl-nairobi")
            check(len(open(dl.value.path()).read().strip().split("\n")) == M["n"] + 1, "nairobi_valuations.csv: every passenger")
            pg.fill("#s4-qe", "21"); pg.fill("#s4-qb", "3"); pg.fill("#s4-profit", "3800"); pg.click("#s4-save")
            pg.wait_for_function("document.querySelectorAll('#tab-nairobi .success').length === 1")
            pg.fill("#s5r1-qe", "20"); pg.fill("#s5r1-qb", "2.5"); pg.fill("#s5r1-profit", "3000"); pg.click("#s5r1-save"); pg.wait_for_selector("#tab-nairobi .problem")
            check("whole number" in pg.inner_text("#tab-nairobi"), "half a business seat is refused")
            pg.fill("#s5r1-qb", "2"); pg.click("#s5r1-save"); pg.wait_for_function("document.querySelectorAll('#tab-nairobi .success').length === 2")
            r1 = {2: (20, 2), 17: (25, 2), 33: (40, 6), 5: (15, 1)}
            for n in (17, 33, 5):
                check(post(n, "save", item="s5r1", value={"qe": r1[n][0], "qb": r1[n][1], "profit": 1000})["ok"], "Group %d's round 1" % n)
            for n in (17, 33):
                check(post(n, "save", item="s4", value={"qe": K["s4"]["best"]["qe"], "qb": K["s4"]["best"]["qb"], "profit": 1})["ok"], "Group %d's Scenario 4" % n)
            check("Round 1’s results appear here" not in pg.inner_text("#tab-nairobi") and "Average weekly profit" not in pg.inner_text("#tab-nairobi"), "no result while round 1 is open")
            times([-7, -5, -4, -2, -1, 1]); pg.reload(); pg.wait_for_function("document.getElementById('tab-nairobi').innerText.indexOf('Average weekly profit') >= 0")
            avg = sum(against(r1[2], r1[n]) for n in (17, 33, 5)) / 3
            text = pg.inner_text("#tab-nairobi")
            check(dollars(avg) in text and "each of the 3 other teams" in text and "Group 17" not in text, "round 1: the average profit against the three other teams, as worked out here (%s), and no team names" % dollars(avg))
            check(pg.locator("#s5r1-qe").is_disabled() and pg.locator("#s4-qe").is_disabled() and pg.locator("#s4-save").count() == 0 and not pg.locator("#s5f-qe").is_disabled(), "Scenario 4 and round 1 are closed, the final round open")
            check(post(17, "save", item="s4", value={"qe": 1, "qb": 1, "profit": 1}).get("error") == "closed", "the script refuses a Scenario 4 answer after round 1's deadline")
            check("Scenario 4 and Scenario 5, Round 1: closed since" in pg.inner_text("#times") and "final round: due" in pg.inner_text("#times"), "the deadlines show Scenario 4 and round 1 closed and the final round still due")
            pg.click("#copy-r1"); check(pg.input_value("#s5f-qe") == "20", "the final round can start from the round 1 plan")
            pg.fill("#s5f-qe", "22"); pg.fill("#s5f-profit", "2500"); pg.click("#s5f-save"); pg.wait_for_function("document.getElementById('tab-nairobi').innerText.indexOf('Saved. You can change it') >= 0")
            pg.screenshot(path=os.path.join(OUT, "04_nairobi_round1.png"), full_page=True)
            fin = {2: (22, 2), 17: (24, 2), 33: (30, 3)}
            for n in (17, 33):
                post(n, "save", item="s5f", value={"qe": fin[n][0], "qb": fin[n][1], "profit": 1000})
            times([-9, -7, -6, -4, -3, -1]); pg.reload(); pg.wait_for_selector("#s4-qe")
            check(pg.locator("#s4-qe").is_disabled() and pg.locator("#s4-save").count() == 0, "after the deadline Task 3 cannot change")

            # ---- the instructor's results --------------------------------------------------------------------------
            reg = dict(token=info["token"], action="register", group="Group 40", pin="7777", names=""); reg["class"] = CLS
            check(json.load(urllib.request.urlopen(urllib.request.Request(endpoint, data=json.dumps(reg).encode(), headers={"Content-Type": "text/plain"})))["ok"], "a group registers on the module's page")
            ins.click("#refresh"); ins.click("#views button[data-view=answers]"); ins.wait_for_selector("#view-answers table")
            check("7777" in ins.locator("#view-answers tbody tr", has_text="Group 40").first.inner_text() and "Marketplace Laboratory" in ins.locator("#view-answers tbody tr", has_text="Group 17").first.inner_text(),
                  "the answers view shows the PIN of a group registered here, and says where the others' PINs are")
            ins.screenshot(path=os.path.join(OUT, "05a_instructor_answers.png"), full_page=True)
            row2 = ins.locator("#view-answers tbody tr", has_text="Group 2").first.inner_text()
            check(row2.count("–") == 0 and "Take the waves back" in row2, "the answers view shows Group 2 has saved everything and bought a wave")
            ins.click("#views button[data-view=t12]"); ins.wait_for_selector("#view-t12 table")
            t12 = ins.inner_text("#view-t12")
            check("Not released" in t12 and "100.0%" in ins.locator("#view-t12 tbody tr", has_text="Group 17").first.inner_text(), "Group 17, which entered the best plans, earns 100% in every case")
            g2_eco = (min(40, sum(1 for v in L["economy"] if v >= 1000)) * 1000 - 600 * 40 - L["wave_cost"]) / L["benchmarks"]["eco"]["profit"]
            check("%.1f%%" % (100 * g2_eco) in ins.locator("#view-t12 tbody tr", has_text="Group 2").first.inner_text(), "Group 2's economy-only share, net of its wave, as worked out here (%.1f%%)" % (100 * g2_eco))
            ins.screenshot(path=os.path.join(OUT, "05_instructor_results.png"), full_page=True)
            check("Your results" not in pg.inner_text("#tab-lima"), "before the release the group sees no results")
            ins.once("dialog", lambda d: d.accept())
            ins.click("#t12-release"); ins.wait_for_function("document.getElementById('class-bar').innerText.indexOf('Released to') >= 0")
            pg.click("#main-tabs button[data-tab=lima]"); pg.reload(); pg.wait_for_function("document.getElementById('tab-lima').innerText.indexOf('Your results for Tasks 1 and 2') >= 0")
            text = pg.inner_text("#tab-lima")
            check("%.1f%%" % (100 * g2_eco) in text and "-" + dollars(L["wave_cost"]) in text and "True number" in text and "No answer saved" in text, "the group sees its own results: shares, the wave's cost, the forecast against the truth, and the case it left empty")
            pg.screenshot(path=os.path.join(OUT, "06_lima_results.png"), full_page=True)
            ins.click("#views button[data-view=t3]"); ins.wait_for_selector("#view-t3 table")
            check("100.0%" in ins.locator("#view-t3 tbody tr", has_text="Group 17").first.inner_text(), "Group 17's Scenario 4 answer is the best reply")
            ins.once("dialog", lambda d: d.accept())
            ins.click("#t3-release"); ins.wait_for_function("document.getElementById('class-bar').innerText.indexOf('Released to') >= 0")
            pg.click("#main-tabs button[data-tab=nairobi]"); pg.reload(); pg.wait_for_function("document.getElementById('tab-nairobi').innerText.indexOf('Your results for Task 3') >= 0")
            text = pg.inner_text("#tab-nairobi")
            favg = sum(against(fin[2], fin[n]) for n in (17, 33)) / 2
            s4 = against((21, 3), (K["s4"]["fastair"]["qe"], 0))
            check(dollars(s4) in text and dollars(favg) in text and "Scenario 5, final round" in text, "the group sees Scenario 4 (%s) and the final round's average (%s)" % (dollars(s4), dollars(favg)))
            pg.screenshot(path=os.path.join(OUT, "07_nairobi_final.png"), full_page=True)
            # a phone
            mctx, mob = fresh(390, 800)
            mob.goto(app_url + "/im.html?class=" + CLS); mob.fill("#group-number", "17"); mob.fill("#group-pin", "4321"); mob.click("#group-save"); mob.wait_for_selector("#dl-survey")
            check(mob.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"), "the page fits a phone's width")
            mob.screenshot(path=os.path.join(OUT, "08_phone.png"), full_page=True)
            browser.close()
    finally:
        srv.terminate(); httpd.shutdown()
    print("%d failure(s)" % len(errors) if errors else "browser check of the Integrated Module app: all checks pass; screenshots in " + OUT)
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()

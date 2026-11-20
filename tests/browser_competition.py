"""Real-browser check of the Competition Laboratory: competition.html, its projector mode and
competition_instructor.html, against the real backend/Pricing.gs served by tests/pricing_server.js (node vm, fake
sheets). A class of fifteen groups plays the seats game over two rounds (the instructor chooses two; one is what
a class starts with): he opens round 1, Group 1 chooses in the browser (typing with the keyboard, clicking with
the mouse) and the other groups through the script; round 1 is closed, its results show, round 2 is played, its
results are held back and then shown, and the debrief adds the guesses. A second class of five plays one round.
Checked along the way: nobody sees another team's seats before the instructor shows them, typing survives a poll,
the numbers on the pages equal the ones worked out here, and an older script is recognised.
    python3 tests/browser_competition.py [shots_dir]"""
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
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/competitionlab_shots"
os.makedirs(OUT, exist_ok=True)
CLS = "CM03AUT26A"
CLS_B = "CM03AUT26B"            # the class that plays one round: Groups 16 to 20
B1 = {16: 100, 17: 120, 18: 135, 19: 150, 20: 90}
GB = {16: 110, 17: 100, 18: 90, 19: 100, 20: 90}
N = 15
PIN = {n: "%04d" % (1000 + n) for n in range(1, N + 1)}
PIN[4] = "0007"       # a PIN the sheet stores as the number 7
R1 = {1: 110, 2: 90, 3: 90, 4: 100, 5: 100, 6: 105, 7: 60, 8: 120, 9: 120, 10: 120, 11: 130, 12: 135, 13: 150, 14: 180, 15: 75}
G1 = {1: 100, 2: 90, 3: 100, 4: 100, 5: 110, 6: 100, 7: 60, 8: 120, 9: 110, 10: 130, 11: 100, 12: 90, 13: 120, 14: 90, 15: 80}
R2 = {1: 125, 2: 115, 3: 120, 4: 120, 5: 120, 6: 125, 7: 110, 8: 130, 9: 118, 10: 122, 11: 120, 12: 128, 13: 135, 14: 140}   # Group 15 sits round 2 out
G2 = {n: 115 for n in R2}
errors = []


def check(cond, msg):
    if not cond:
        errors.append(msg)
        print("FAIL:", msg)


def profit(q, r):
    return (max(0.0, 210 - 0.5 * (q + r)) - 30) * q


def average(seats, n):
    others = [q for k, q in seats.items() if k != n]
    return sum(profit(seats[n], r) for r in others) / len(others)


def pounds(x):
    return "£{:,}".format(int(x + 0.5))


def one(x):          # one decimal, halves up, as the pages show it
    return "%.1f" % (int(x * 10 + 0.5 + 1e-9) / 10.0)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def main():
    dist = tempfile.mkdtemp(prefix="competitionlab_")
    seed = os.path.join(dist, "seed.json")
    for n in B1:
        PIN[n] = "%04d" % (1000 + n)
    json.dump({"marketlab_groups": [[CLS, "Group %d" % n, PIN[n], "", "2026-11-09T10:00:00Z"] for n in range(1, N + 1)] + [[CLS_B, "Group %d" % n, PIN[n], "", "2026-11-09T10:00:00Z"] for n in B1],
               "password": "Sesame-42"}, open(seed, "w"))
    srv = subprocess.Popen(["node", os.path.join(HERE, "pricing_server.js"), seed], stdout=subprocess.PIPE, text=True)
    info = json.loads(srv.stdout.readline())
    endpoint = "http://127.0.0.1:%d/exec" % info["port"]
    httpd = socketserver.TCPServer(("127.0.0.1", 0), lambda *a, **k: Quiet(*a, directory=dist, **k))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    app_url = "http://127.0.0.1:%d" % httpd.server_address[1]
    cfg = os.path.join(dist, "config.json")
    json.dump({"endpoint": "https://marketlab.invalid/exec", "token": "page-token", "admin_token": "admin-token-0123456789", "app_url": app_url,
               "classes": [CLS, "CM03AUT26B", "LIVE-TEST"], "pricing": {"endpoint": endpoint, "token": info["token"], "admin_token": info["admin_token"]}}, open(cfg, "w"))
    subprocess.check_call([sys.executable, os.path.join(ROOT, "build.py"), "--config", cfg, "--out", os.path.join(dist, "index.html")], stdout=subprocess.DEVNULL)
    for name in ("competition.html", "competition_instructor.html"):
        html = open(os.path.join(dist, name)).read()
        check(info["admin_token"] not in html and "admin-token-0123456789" not in html and "Sesame-42" not in html, name + " holds no admin token and no password")
        check("cournot" not in html.lower() and "nash" not in html.lower(), name + " does not name the model")
    check(info["token"] in open(os.path.join(dist, "competition.html")).read(), "the class page carries the pricing script's page token")

    def choose(n, seats, guess, cls=CLS):
        body = json.dumps({"token": info["token"], "action": "choose", "class": cls, "group": "Group %d" % n, "pin": PIN[n], "seats": seats, "guess": guess}).encode()
        return json.load(urllib.request.urlopen(urllib.request.Request(endpoint, data=body, headers={"Content-Type": "text/plain"})))

    def admin(params):
        q = "&".join("%s=%s" % (k, urllib.request.quote(str(v))) for k, v in dict(params, token=info["admin_token"]).items())
        return json.load(urllib.request.urlopen(endpoint + "?" + q))

    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()

            def fresh(width=1280, height=900):
                ctx = browser.new_context(viewport={"width": width, "height": height})
                pg = ctx.new_page()
                pg.on("pageerror", lambda e: errors.append("page error: %s" % e))
                return ctx, pg

            def poll(pg):       # what the page does every few seconds, now
                pg.evaluate("() => new Promise(done => CompetitionLabApp.load(false, done))")

            def sign_in(pg, n):
                pg.fill("#group-number", str(n)); pg.fill("#group-pin", PIN[n]); pg.click("#group-save")
                pg.wait_for_selector("#group-change")

            # ---- no class code / an unknown one
            ctx0, pg0 = fresh()
            pg0.goto(app_url + "/competition.html")
            check("has no class code" in pg0.inner_text("#group-panel") and pg0.locator("#group-panel a.button").count() == 2, "without a class code: the links to the term's classes (no test class)")
            pg0.goto(app_url + "/competition.html?class=cm03aut26a")
            pg0.wait_for_selector("#group-form")
            check("class=CM03AUT26A" in pg0.url, "a class code in lower case is put right in the address")
            ctx0.close()

            # ---- the instructor signs in; a class that has not started
            ctxi, ins = fresh(1400)
            ins.goto(app_url + "/competition_instructor.html")
            ins.fill("#pw", "wrong"); ins.click("#signin-btn"); ins.wait_for_selector("#signin-error:not([hidden])")
            check("Wrong password" in ins.inner_text("#signin-error"), "a wrong password is refused")
            ins.fill("#pw", "Sesame-42"); ins.click("#signin-btn"); ins.wait_for_selector("#view-run .steps")
            check("Now: Not open yet" in ins.inner_text("#view-run") and ins.locator("button[data-phase=r1open].primary").count() == 1, "the instructor page: not open yet, step 1 highlighted")
            check(ins.locator(".steps button").all_inner_texts() == ["1. Open the round", "2. Close the round", "3. Show the results", "4. Show the best replies"] and ins.input_value("#rounds") == "1", "a class starts with one round and four steps: %s" % ins.locator(".steps button").all_inner_texts())
            check("15 registered groups" in ins.inner_text("#class-bar"), "the class bar counts the registered groups: " + ins.inner_text("#class-bar"))
            check("120 each at £90" in ins.inner_text(".cheat") and "90 each at £120" in ins.inner_text(".cheat") and "135" in ins.inner_text(".cheat"), "the instructor's summary of the game: " + ins.inner_text(".cheat"))
            check("script version 7" in ins.inner_text("#footer-status"), "the script's version in the footer: " + ins.inner_text("#footer-status"))

            # ---- Group 1 signs in before the game opens
            ctx1, g1 = fresh()
            g1.goto(app_url + "/competition.html?class=" + CLS)
            sign_in(g1, 1)
            g1.wait_for_selector("#game")
            brief = g1.inner_text("#brief")
            check("Fare = £210 − 0.5 × (your seats + the rival's seats)" in brief and "Each passenger costs £30" in brief and "180-seat plane" in brief, "the brief gives the game's numbers: " + brief[:300])
            check("£210 − 0.5 × 140 = £140" in brief and "(£140 − £30) × 80 = £8,800" in brief, "and a worked example")
            check(g1.evaluate("document.getElementById('game').open") is True, "the brief is open before the game starts")
            check("There is one round" in brief and "two rounds" not in brief and "The round has not opened yet" in g1.inner_text("#status") and g1.locator("#choose-form").count() == 0, "before the start, one round: no form, the round has no number")
            # the instructor chooses two rounds for this class
            ins.select_option("#rounds", "2"); ins.wait_for_function("document.getElementById('run-msg') && (document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf('two rounds') >= 0")
            check(len(ins.locator(".steps button").all_inner_texts()) == 7 and ins.locator(".steps button").nth(1).inner_text() == "2. Close round 1" and ins.locator("button[data-phase=r1open].primary").count() == 1, "two rounds: seven steps: %s" % ins.locator(".steps button").all_inner_texts())
            poll(g1)
            check("There are two rounds" in g1.inner_text("#brief") and "highest total over the two rounds" in g1.inner_text("#brief") and "Round 1 has not opened yet" in g1.inner_text("#status"), "the class's pages now speak of two rounds")
            g1.screenshot(path=os.path.join(OUT, "01_student_before.png"), full_page=True)

            # ---- the projector before the start: the link and the QR code
            ctxp, prj = fresh(1500, 950)
            prj.goto(app_url + "/competition.html?class=" + CLS + "&projector=1")
            prj.wait_for_selector(".join svg")
            check("competition.html?class=" + CLS in prj.inner_text(".join .linkbox") and "http" not in prj.inner_text(".join .linkbox"), "the projector shows the link to join: " + prj.inner_text(".join .linkbox"))
            check(prj.locator("#group-panel").is_hidden(), "no sign-in panel on the projector")
            prj.screenshot(path=os.path.join(OUT, "02_projector_before.png"), full_page=True)

            # ---- round 1 opens
            ins.click("button[data-phase=r1open]"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf('round 1 is open') >= 0")
            check("Now: Round 1 is open" in ins.inner_text("#view-run") and ins.locator("button[data-phase=r1closed].primary").count() == 1, "round 1 open; step 2 highlighted")
            poll(g1); g1.wait_for_selector("#choose-form")
            check("Seats to sell in round 1 (0 to 180)" in g1.inner_text("#entry") and g1.inner_text("#choose") == "Send our choice", "the form for round 1")
            # a bad number is refused on the page, and what was typed stays
            g1.click("#seats"); g1.keyboard.type("200"); g1.click("#guess"); g1.keyboard.type("100"); g1.locator("#choose").click()
            g1.wait_for_selector("#choose-error")
            check("whole number from 0 to 180" in g1.inner_text("#choose-error") and g1.input_value("#seats") == "200" and g1.input_value("#guess") == "100", "seats above the plane's are refused and stay in the box")
            g1.fill("#seats", ""); g1.click("#seats"); g1.keyboard.type("95"); g1.locator("#choose").click()
            g1.wait_for_selector("#saved")
            check("95 seats" in g1.inner_text("#saved") and "expecting a typical rival to sell 100" in g1.inner_text("#saved") and g1.inner_text("#choose") == "Change our choice", "the choice is in: " + g1.inner_text("#saved"))
            # the other groups choose; Group 1 is typing a new number when the next poll arrives
            g1.fill("#seats", ""); g1.click("#seats"); g1.keyboard.type("11")
            for n in range(2, N + 1):
                check(choose(n, R1[n], G1[n]).get("ok") is True, "Group %d chooses in round 1" % n)
            poll(g1)
            check("15 teams have chosen so far" in g1.inner_text("#chosen"), "the page counts who has chosen: " + g1.inner_text("#chosen"))
            check(g1.input_value("#seats") == "11" and g1.evaluate("document.activeElement.id") == "seats", "what Group 1 was typing survives the poll, and the box keeps the cursor")
            g1.keyboard.type("0"); g1.locator("#choose").click()
            g1.wait_for_function("document.getElementById('saved') && /110 seats/.test(document.getElementById('saved').textContent)")
            check(g1.input_value("#seats") == "110", "Group 1 changes its choice to 110")
            page_text = g1.inner_text("body")
            check(g1.locator("#results").inner_text().strip() == "" and "Leaderboard" not in page_text, "no results while the round is open")
            got = json.loads(g1.evaluate("JSON.stringify(CompetitionLabApp.state.contest)"))
            check(got["rounds"] == {} and all("seats" not in json.dumps(v) for k, v in got.items() if k not in ("mine", "game")), "what the page holds has nobody else's seats: " + json.dumps(got)[:200])
            poll(prj)
            check("15 teams have chosen so far" in prj.inner_text("#chosen") and prj.locator("#chosen .chip").count() == 15 and prj.locator(".join svg").count() == 1, "the projector: fifteen teams have chosen, the link still up")
            prj.screenshot(path=os.path.join(OUT, "03_projector_round1_open.png"), full_page=True)
            g1.screenshot(path=os.path.join(OUT, "04_student_round1_open.png"), full_page=True)
            # the instructor sees the choices, folded away until asked for
            ins.click("#refresh"); ins.wait_for_function("document.getElementById('count-1').textContent.indexOf('15 teams') >= 0")
            check(ins.evaluate("document.getElementById('choices').open") is False and "Every registered group has chosen" in ins.inner_text("#waiting"), "the instructor: every group has chosen; the choices are folded away")
            ins.click("#choices summary")
            check(ins.locator("#choices-table tbody tr").count() == 15 and "110" in ins.locator("#choices-table tbody tr").first.inner_text(), "opened: fifteen rows, Group 1 with 110")

            # ---- round 1 closes; its results are held back until the instructor shows them
            ins.click("button[data-phase=r1closed]"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf('round 1 is closed') >= 0")
            check(ins.locator("button[data-phase=r1shown].primary").count() == 1, "round 1 closed; step 3 highlighted")
            poll(g1); poll(prj)
            check("Round 1 is closed. Its results come next." in g1.inner_text("#status") and g1.locator("#choose-form").count() == 0 and g1.locator("#result-views").count() == 0 and "round 1: 110 seats" in g1.inner_text("#my-choices"), "round 1 closed: no form, no results yet, the choice in words")
            held1 = json.loads(prj.evaluate("JSON.stringify(CompetitionLabApp.state.contest)"))
            check(held1["rounds"] == {} and "15 teams have chosen" in prj.inner_text("#chosen") and prj.locator(".join").count() == 0 and prj.locator("table.matrix").count() == 0, "the projector while round 1 is closed: who has chosen, nobody's seats, no link any more")
            check(choose(15, 100, 100).get("error") == "no round is open", "a late choice in round 1 is refused")
            ins.click("button[data-phase=r1shown]"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf('round 1 results') >= 0")
            poll(g1); g1.wait_for_selector("#result-views")
            check(g1.locator("#choose-form").count() == 0 and "round 1: 110 seats" in g1.inner_text("#my-choices"), "round 1 over: no form, the choice in words")
            check(g1.evaluate("document.getElementById('game').open") is False, "the brief folds away once there are results")
            a1 = average(R1, 1)
            order = sorted(R1, key=lambda n: -average(R1, n))
            m = g1.inner_text("#results .metrics")
            check(pounds(a1) in m and ("%d of 15" % (order.index(1) + 1)) in m and "%.1f" % (sum(R1.values()) / 15) in m, "Group 1's round 1: average %s, rank %d: %s" % (pounds(a1), order.index(1) + 1, m.replace("\n", " ")))
            rows = g1.locator("#results table.board tbody tr")
            check(rows.count() == 14 and "Group 7" in rows.first.inner_text() and pounds(profit(110, 60)) in rows.first.inner_text() and "£125" in rows.first.inner_text(), "its matches, the rival with the fewest seats first: " + rows.first.inner_text())
            check(pounds(a1) in g1.inner_text("#results tfoot"), "the average under its matches")
            g1.screenshot(path=os.path.join(OUT, "05_student_round1_matches.png"), full_page=True)
            g1.click("button[data-view=table]")
            check(g1.locator("table.matrix tbody tr").count() == 15 and g1.locator("table.matrix tr.me").count() == 1 and "Group 1" in g1.inner_text("table.matrix tr.me"), "the table of all matches, Group 1's row marked")
            g1.click("button[data-view=board]")
            first = g1.locator("#results table.board tbody tr").first.inner_text()
            check("Group %d" % order[0] in first and pounds(average(R1, order[0])) in first, "the leaderboard's first row: " + first)
            poll(prj); prj.wait_for_selector("table.matrix")
            check(prj.locator(".join").count() == 0 and prj.locator("button[data-view=mine]").count() == 0, "the projector: results instead of the link, no 'Your matches'")
            cell = prj.locator("table.matrix tbody tr").nth(0).locator("td.heat").first
            check("Group 7" in prj.locator("table.matrix tbody tr").nth(0).inner_text() and cell.inner_text() == "{:,}".format(int(profit(60, 75) + 0.5)), "its first row is the team with the fewest seats, its first cell the profit against the next: " + cell.inner_text())
            check(prj.evaluate("document.querySelector('.wrap').scrollWidth <= document.querySelector('.wrap').clientWidth + 1") and prj.evaluate("(() => { const w = document.querySelector('table.matrix').parentElement; return w.scrollWidth <= w.clientWidth + 1; })()"), "fifteen teams fit across the projector without scrolling")
            prj.screenshot(path=os.path.join(OUT, "06_projector_round1_table.png"), full_page=True)
            prj.click("button[data-view=seats]")
            check(prj.locator("svg.dots g.dot").count() == 15 and "average %.1f" % (sum(R1.values()) / 15) in prj.text_content("svg.dots") and "each:" not in prj.text_content("svg.dots"), "the seats chosen: fifteen dots, the average, no benchmark lines yet")
            prj.screenshot(path=os.path.join(OUT, "07_projector_round1_seats.png"), full_page=True)
            prj.click("button[data-view=board]")
            prj.screenshot(path=os.path.join(OUT, "08_projector_round1_board.png"), full_page=True)
            check(prj.locator("button[data-view=replies]").count() == 0 and "Best reply" not in prj.inner_text("body") and "guess" not in json.dumps(json.loads(prj.evaluate("JSON.stringify(CompetitionLabApp.state.contest)"))["rounds"]), "no best replies and no guesses before the debrief")

            # ---- round 2: round 1's results stay in view, round 2's choices stay hidden
            ins.click("button[data-phase=r2open]"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf('round 2 is open') >= 0")
            poll(g1); g1.wait_for_selector("#choose-form")
            check("Seats to sell in round 2" in g1.inner_text("#entry") and g1.input_value("#seats") == "" and g1.locator("#result-views").count() == 1, "round 2's form, empty, with round 1's results still below")
            # the first call gets no answer: the page sends the choice once more by itself
            state = {"dropped": 0, "stale": 0}

            def drop_first(route):
                if route.request.method == "POST" and not state["dropped"]:
                    state["dropped"] = 1
                    route.abort()
                else:
                    route.continue_()
            g1.route("**/exec", drop_first)
            g1.click("#seats"); g1.keyboard.type(str(R2[1])); g1.click("#guess"); g1.keyboard.type(str(G2[1])); g1.locator("#choose").click()
            g1.wait_for_selector("#saved")
            g1.unroute("**/exec")
            check(state["dropped"] == 1 and "%d seats" % R2[1] in g1.inner_text("#saved"), "a call that gets no answer is sent again, and the choice is in")
            # an answer from before the choice arrived (an older copy) does not take the choice off the page

            def older_copy(route):
                if "action=contest" in route.request.url and not state["stale"]:
                    state["stale"] = 1
                    resp = route.fetch()
                    body = resp.json()
                    body["contest"]["mine"] = [m for m in body["contest"]["mine"] if m["round"] == 1]
                    route.fulfill(response=resp, json=body)
                else:
                    route.continue_()
            g1.route("**/exec?*", older_copy)
            poll(g1)
            g1.unroute("**/exec?*")
            check(state["stale"] == 1 and g1.locator("#saved").count() == 1 and g1.input_value("#seats") == str(R2[1]), "an older copy of the class does not take the group's choice off its page")
            for n in range(2, 12):
                choose(n, R2[n], G2[n])
            poll(prj)
            check("11 teams have chosen so far" in prj.inner_text("#chosen") and prj.locator("#waiting .chip").count() == 4 and "12" in prj.inner_text("#waiting") and "15" in prj.inner_text("#waiting"), "the projector: eleven have chosen, four of round 1's teams still to choose: " + prj.inner_text("#waiting"))
            prj.click("button[data-view=table]")
            prj.screenshot(path=os.path.join(OUT, "09_projector_round2_open.png"), full_page=True)
            for n in range(12, 15):
                choose(n, R2[n], G2[n])
            # a second laptop of Group 1 finds the group's choice
            ctx1b, g1b = fresh()
            g1b.goto(app_url + "/competition.html?class=" + CLS); sign_in(g1b, 1); g1b.wait_for_selector("#saved")
            check(g1b.input_value("#seats") == str(R2[1]) and "Change our choice" == g1b.inner_text("#choose"), "a second laptop of Group 1 sees the group's choice for round 2")
            ctx1b.close()
            ins.click("button[data-phase=r2closed]"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf('round 2 is closed') >= 0")
            poll(g1); poll(prj)
            check("Round 2 is closed" in g1.inner_text("#status") and g1.locator("#choose-form").count() == 0 and "round 2: %d seats" % R2[1] in g1.inner_text("#my-choices"), "round 2 closed: no form")
            check(g1.locator(".round-pick").count() == 0 and "14 teams have chosen" in prj.inner_text("#chosen") and prj.locator("#waiting").count() == 0, "round 2's results are not out: no choice of round, fourteen have chosen")
            held = json.loads(prj.evaluate("JSON.stringify(CompetitionLabApp.state.contest)"))
            check(list(held["rounds"].keys()) == ["1"], "the pages hold round 1 only while round 2's results are held back")
            check(choose(15, 100, 100).get("error") == "no round is open", "a late choice in round 2 is refused")

            # ---- round 2's results
            ins.click("button[data-phase=r2shown]"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf('round 2 results') >= 0")
            poll(g1); poll(prj); g1.wait_for_selector(".round-pick")
            a2 = average(R2, 1)
            check(g1.locator(".round-pick button.active").inner_text() == "Round 2" and pounds(a2) in g1.inner_text("#results .metrics") and "of 14" in g1.inner_text("#results .metrics"), "round 2 comes to the front: Group 1's average " + pounds(a2))
            g1.click("button[data-round='1']")
            check(pounds(a1) in g1.inner_text("#results .metrics"), "and round 1 is one click away")
            g1.click("button[data-view=board]")
            total = lambda n: average(R1, n) + (average(R2, n) if n in R2 else 0)
            best = max(R1, key=total)
            first = g1.locator("#results table.board tbody tr").first.inner_text()
            check(g1.locator(".round-pick button.active").inner_text() == "Both rounds" and "Group %d" % best in first and pounds(total(best)) in first, "the leaderboard over both rounds: " + first.replace("\t", " "))
            last = g1.locator("#results table.board tbody tr").last.inner_text()
            check("Group 15" in last and "–" in last, "a team that sat round 2 out is last, with a dash: " + last.replace("\t", " "))
            g1.screenshot(path=os.path.join(OUT, "10_student_both_rounds.png"), full_page=True)
            prj.click("button[data-view=seats]")
            check(prj.locator("svg.dots g.dot").count() == 29, "the seats chosen in both rounds: 15 + 14 dots")
            prj.screenshot(path=os.path.join(OUT, "11_projector_seats_both.png"), full_page=True)
            prj.click("button[data-view=board]")
            prj.screenshot(path=os.path.join(OUT, "12_projector_board_both.png"), full_page=True)
            prj.click("button[data-view=table]")
            check(prj.locator(".round-pick button.active").inner_text() == "Round 2" and prj.locator("table.matrix tbody tr").count() == 14, "the table of round 2's matches: fourteen teams")
            prj.screenshot(path=os.path.join(OUT, "13_projector_round2_table.png"), full_page=True)

            # ---- the debrief
            ins.click("button[data-phase=theory]"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf('debrief') >= 0")
            poll(prj); prj.wait_for_selector("button[data-view=replies].active")
            check(prj.locator("#results svg.guesses circle.team").count() == 14 and prj.locator("#results svg.guesses circle").count() == 15 and "180 − 0.5 × the guess" in prj.inner_text("#results"), "the debrief comes to the front: fourteen teams' guesses and the 120-against-120 point")
            prj.screenshot(path=os.path.join(OUT, "14_projector_best_replies_r2.png"), full_page=True)
            prj.click("button[data-round='1']")
            check(prj.locator("#results svg.guesses circle.team").count() == 15, "round 1's guesses: fifteen teams")
            prj.screenshot(path=os.path.join(OUT, "15_projector_best_replies_r1.png"), full_page=True)
            prj.click("button[data-view=seats]")
            check("90 each: the largest joint profit" in prj.text_content("svg.dots") and "120 each: best replies to each other" in prj.text_content("svg.dots"), "the seats view gains the two benchmarks")
            check(prj.locator("h2").all_inner_texts() == ["Results of both rounds"], "one heading on the projector in the debrief: %s" % prj.locator("h2").all_inner_texts())
            prj.screenshot(path=os.path.join(OUT, "16_projector_seats_debrief.png"), full_page=True)
            prj.click("button[data-view=board]"); prj.click("button[data-round='1']")
            others = (sum(R1.values()) - R1[14]) / 14.0
            row14 = [r for r in prj.locator("#results table.board tbody tr").all_inner_texts() if r.startswith("%d\tGroup 14" % (order.index(14) + 1)) or "Group 14" in r][0]
            check(one(others) in row14 and row14.rstrip().endswith("%d" % int(180 - 0.5 * others + 0.5)), "the round's leaderboard gains the others' average and the best reply: " + row14.replace("\t", " "))
            prj.screenshot(path=os.path.join(OUT, "17_projector_board_debrief.png"), full_page=True)
            poll(g1); g1.click("button[data-view=mine]"); g1.click("button[data-round='1']"); g1.wait_for_selector("#my-reply")
            o1 = (sum(R1.values()) - R1[1]) / 14.0
            check("%.1f seats on average" % o1 in g1.inner_text("#my-reply") and ("%d seats" % int(180 - 0.5 * o1 + 0.5)) in g1.inner_text("#my-reply"), "Group 1 is told its best reply in round 1: " + g1.inner_text("#my-reply"))
            g1.screenshot(path=os.path.join(OUT, "18_student_debrief.png"), full_page=True)

            # ---- a phone
            ctxm, ph = fresh(390, 800)
            ph.goto(app_url + "/competition.html?class=" + CLS); sign_in(ph, 2); ph.wait_for_selector("#result-views")
            wide = ph.evaluate("""() => Array.from(document.querySelectorAll('body *')).filter(e => { const r = e.getBoundingClientRect(); return r.right > window.innerWidth + 1 && !e.closest('.wide'); }).slice(0, 6).map(e => e.tagName + '.' + e.className + '#' + e.id)""")
            check(ph.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "on a phone the page does not scroll sideways (sticking out: %s)" % wide)
            ph.screenshot(path=os.path.join(OUT, "19_phone.png"), full_page=True)
            ctxm.close()

            # ---- a browser that signed in on the Pricing Laboratory page is signed in here
            ctxs, st = fresh()
            st.goto(app_url + "/competition.html?class=" + CLS)
            st.evaluate("localStorage.setItem('pricinglab:%s:last', JSON.stringify({number: 3, pin: '%s', names: 'Cy, Di'}))" % (CLS, PIN[3]))
            st.reload(); st.wait_for_selector("#group-change")
            check("Group 3" in st.inner_text("#group-panel") and "Cy, Di" in st.inner_text("#group-panel"), "the group remembered by the Pricing Laboratory page is used")
            st.wait_for_selector("#result-views")
            check("round 1: 90 seats" in st.inner_text("#my-choices"), "and it sees its own choices")
            # a remembered PIN that is no longer right
            st.evaluate("localStorage.setItem('competitionlab:%s:last', JSON.stringify({number: 3, pin: '9999', names: ''}))" % CLS)
            st.reload(); st.wait_for_selector("#entry .error")
            check("does not have Group 3 with this PIN" in st.inner_text("#entry"), "a remembered PIN that is wrong is said to be wrong")
            ctxs.close()

            # ---- the instructor: the CSV, removing a group, starting over
            ins.click("#refresh"); ins.wait_for_function("document.getElementById('count-2').textContent.indexOf('14 teams') >= 0")
            if not ins.evaluate("document.getElementById('choices').open"):
                ins.click("#choices summary")
            with ins.expect_download() as dl:
                ins.click("#csv-choices")
            text = open(dl.value.path(), encoding="utf-8", newline="").read()
            lines = text.strip().split("\r\n")
            check(len(lines) == 30 and lines[0].startswith("class,round,group,seats,guess,average profit") and ("%s,1,Group 1,110,100,%s," % (CLS, ("%.2f" % a1).rstrip("0").rstrip("."))) in text, "the CSV: 29 choices, Group 1's round 1 in it: " + lines[1])
            ins.screenshot(path=os.path.join(OUT, "20_instructor.png"), full_page=True)
            ins.once("dialog", lambda d: d.accept())
            ins.click("button[data-remove='Group 14']"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf('removed') >= 0")
            check(ins.locator("#choices-table tbody tr").count() == 14 and len(admin({"action": "contest", "class": CLS})["contest"]["choices"]) == 27, "Group 14's two choices removed")
            ins.once("dialog", lambda d: d.accept())
            ins.click("#reset-all"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf('back to the start') >= 0")
            check("Now: Not open yet" in ins.inner_text("#view-run") and admin({"action": "contest", "class": CLS})["contest"]["choices"] == [], "start over: no choices, not open yet")
            ins.click("button[data-view=setup]")
            check("competition.html?class=" + CLS in ins.inner_text("#view-setup") and ins.locator("#view-setup svg.qr").count() == 1, "the link and the QR code")
            check(ins.get_attribute("#projector-open", "href").endswith("competition.html?class=%s&projector=1" % CLS), "the projector link")
            # the password is remembered for the session, also by the Pricing Laboratory's instructor page
            check(ins.evaluate("sessionStorage.getItem('pricinglab:instructor:cred')") == "Sesame-42", "the sign-in is shared with the Pricing Laboratory's instructor page")

            # ---- a class that plays one round (what a class starts with): Groups 16 to 20 of class B
            ins.click("button[data-view=run]"); ins.select_option("#class-pick", CLS_B)
            ins.wait_for_function("/(^|[^0-9])5 registered groups/.test(document.getElementById('class-bar').textContent)")
            check(ins.input_value("#rounds") == "1" and len(ins.locator(".steps button").all_inner_texts()) == 4, "class B: one round, four steps")
            ctxb1, b16 = fresh()
            b16.goto(app_url + "/competition.html?class=" + CLS_B); sign_in(b16, 16); b16.wait_for_selector("#game")
            ctxbp, bpr = fresh(1500, 950)
            bpr.goto(app_url + "/competition.html?class=" + CLS_B + "&projector=1"); bpr.wait_for_selector(".join svg")
            check("There is one round" in bpr.inner_text("#brief") and "The team with the highest score wins" in bpr.inner_text("#brief") and bpr.locator("#status h2").inner_text().startswith("The round"), "class B's projector: one round, a round without a number")
            ins.click("button[data-phase=r1open]"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf(': open') >= 0")
            check("Now: Open" in ins.inner_text("#view-run") and "The round is open" in ins.inner_text("#waiting") and ins.locator("#count-2").count() == 0, "the instructor: the round is open; no second round in sight")
            poll(b16); b16.wait_for_selector("#choose-form")
            check("Seats to sell (0 to 180)" in b16.inner_text("#entry") and "round 1" not in b16.inner_text("#entry").lower(), "the form speaks of no round number: " + b16.inner_text("#entry")[:60])
            b16.click("#seats"); b16.keyboard.type(str(B1[16])); b16.click("#guess"); b16.keyboard.type(str(GB[16])); b16.locator("#choose").click()
            b16.wait_for_selector("#saved")
            check("Your choice is in: %d seats" % B1[16] in b16.inner_text("#saved"), "the choice is in: " + b16.inner_text("#saved"))
            for n in (17, 18, 19, 20):
                check(choose(n, B1[n], GB[n], CLS_B).get("ok") is True, "Group %d chooses in class B" % n)
            poll(bpr)
            check("5 teams have chosen so far" in bpr.inner_text("#chosen"), "class B's projector counts five")
            bpr.screenshot(path=os.path.join(OUT, "21_one_round_projector_open.png"), full_page=True)
            ins.click("button[data-phase=r1closed]"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf(': closed') >= 0")
            poll(b16); poll(bpr)
            check("The round is closed. The results come next." in b16.inner_text("#status") and ("Your choice: %d seats" % B1[16]) in b16.inner_text("#my-choices") and b16.locator("#result-views").count() == 0, "closed: the results are held back (for after the break): " + b16.inner_text("#my-choices"))
            check(json.loads(bpr.evaluate("JSON.stringify(CompetitionLabApp.state.contest)"))["rounds"] == {} and bpr.locator("#status h2").inner_text() == "The round Closed", "the projector holds nobody's seats: " + bpr.locator("#status h2").inner_text())
            bpr.screenshot(path=os.path.join(OUT, "22_one_round_projector_closed.png"), full_page=True)
            ins.click("button[data-phase=r1shown]"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf(': results') >= 0")
            check(ins.locator("button[data-phase=theory].primary").count() == 1, "after the results the next step is the debrief")
            poll(b16); poll(bpr); b16.wait_for_selector("#result-views")
            ab = average(B1, 16)
            check(b16.locator("h2").all_inner_texts() == ["Results"] and b16.locator(".round-pick").count() == 0 and pounds(ab) in b16.inner_text("#results .metrics") and "of 5" in b16.inner_text("#results .metrics"), "one round: the results, no choice of round, Group 16's average " + pounds(ab))
            check(bpr.locator("table.matrix tbody tr").count() == 5 and bpr.locator("h2").all_inner_texts() == ["Results"], "the projector: the table of five teams under one heading")
            bpr.click("button[data-view=board]")
            check("Round" not in bpr.inner_text("#results") and "Total" not in bpr.inner_text("#results") and bpr.locator("#results table.board tbody tr").count() == 5, "the leaderboard of one round: no round numbers, no total")
            bpr.screenshot(path=os.path.join(OUT, "23_one_round_projector_board.png"), full_page=True)
            ins.click("button[data-phase=theory]"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf('debrief') >= 0")
            poll(bpr); bpr.wait_for_selector("button[data-view=replies].active")
            check(bpr.locator("#results svg.guesses circle.team").count() == 5 and bpr.locator(".round-pick").count() == 0 and "Round 2" not in bpr.inner_text("body") and bpr.locator("h2").all_inner_texts() == ["Results"], "the debrief of one round: five teams, nothing about a second round")
            bpr.click("button[data-view=seats]")
            check("The class" in bpr.text_content("svg.dots") and "Round 1" not in bpr.text_content("svg.dots") and bpr.locator("svg.dots g.dot").count() == 5, "the dots: one row, 'The class'")
            bpr.screenshot(path=os.path.join(OUT, "24_one_round_projector_debrief_seats.png"), full_page=True)
            ins.screenshot(path=os.path.join(OUT, "25_one_round_instructor.png"), full_page=True)
            # in the room, a second round after all
            ins.select_option("#rounds", "2"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf('two rounds') >= 0")
            ins.click("button[data-phase=r2open]"); ins.wait_for_function("(document.getElementById('run-msg') || {textContent: ''}).textContent.indexOf('round 2 is open') >= 0")
            poll(b16); b16.wait_for_selector("#choose-form")
            check("Seats to sell in round 2" in b16.inner_text("#entry") and "There are two rounds" in b16.text_content("#brief") and b16.locator("h2").all_inner_texts() == ["Round 2 Round 2 is open", "Round 1 results"], "a second round decided in the room: round 2's form, round 1's results below: %s" % b16.locator("h2").all_inner_texts())
            ctxb1.close(); ctxbp.close()

            # ---- an older script (version 5) is recognised by both pages
            # what version 5 answers to action=contest: without a group "group and class required"; with a group and
            # its PIN the sign-in's answer; to the instructor the records
            def old_script(route):
                u = route.request.url
                if "action=contest" in u:
                    body = {"ok": True, "records": []} if "Sesame-42" in u else ({"ok": True, "status": "ok", "names": "", "records": [], "challenge": {"phase": "setup", "told": None}} if "group=" in u else {"ok": False, "error": "group and class required"})
                    body["version"] = "5 (14 Nov 2026)"
                    route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(body))
                else:
                    route.continue_()
            ctxo, old = fresh()
            old.route("**/exec*", old_script)
            old.goto(app_url + "/competition.html?class=" + CLS + "&projector=1")
            old.wait_for_selector("#brief .error")
            check("older version" in old.inner_text("#brief"), "the projector says the script is an older version")
            old.goto(app_url + "/competition.html?class=" + CLS)
            old.wait_for_selector("#brief .error")
            check("older version" in old.inner_text("#brief"), "the class page says the script is an older version, before a group signs in")
            sign_in(old, 5)
            old.wait_for_selector("#brief .error")
            check("older version" in old.inner_text("#brief") and old.locator("#choose-form").count() == 0, "and after")
            old.goto(app_url + "/competition_instructor.html")
            old.fill("#pw", "Sesame-42"); old.click("#signin-btn"); old.wait_for_selector("#old-script")
            check("version 5" in old.inner_text("#old-script") and "needs version 7" in old.inner_text("#old-script") and old.locator(".steps").count() == 0, "the instructor page says which version answered and offers no steps")
            ctxo.close()
            ctxb, bad = fresh()
            bad.route("**/exec*", lambda route: route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps({"ok": False, "error": "bad token", "version": "6 (19 Nov 2026)"})))
            bad.goto(app_url + "/competition.html?class=" + CLS)
            bad.wait_for_selector("#brief .error")
            check("refused this page (bad token)" in bad.inner_text("#brief"), "a refusal by the class record is shown")
            ctxb.close()
            browser.close()
    finally:
        srv.terminate()
        httpd.shutdown()
    print("%d failure(s)" % len(errors) if errors else "browser check of the Competition Laboratory: all checks pass")
    print("screenshots in", OUT)
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()

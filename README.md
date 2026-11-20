# Marketplace Laboratory (single-file edition)

The class and exam version of the Marketplace Laboratory: two HTML files, no
server, no installation. Students open the class link (GitHub Pages) or the
downloaded file; the instructor opens `instructor.html` next to it; everything
is computed in the browser and the only moving part is the Apps Script attached
to the class Google Sheet (`backend/`).

* `src/engine.js` — the market engine, a line-by-line port of the Python
  engine in `../app` (`tests/gen_cases.py` + `tests/check_engine.js` compare the
  two on hundreds of random cases; run both after any engine change).
* `src/questions.js` — the lab-book sections (the twelve questions and "Your
  own experiments"), shared by both pages; must match `ASSIGNMENT` in
  `../app/scenarios.py` (`../app/tests/test_questions.py` checks it).
* `src/book.js` — the lab-book table (pinned columns beside their baselines,
  with each value's change), shared by both pages.
* `src/chart.js` — SVG charts; `src/app.js` — the class page (group panel,
  Laboratory, Externalities and Lab book tabs, local storage, save queue;
  `?projector=1` is projector mode: no group, pins allowed, nothing sent;
  `calculator: true` in the config is the exam calculator: Laboratory and
  Externalities only, nothing stored, with `src/calculator.html` as the shell
  and its own text on how exam notation becomes rows); `src/style.css`,
  `src/index.html`.
* `src/qr.js` — QR codes for the class link (`tests/check_qr.py` compares the
  modules with segno's); `src/instructor.js`, `src/instructor.html`,
  `src/instructor.css` — the instructor page: sign in with the instructor
  password (or the admin token), then Overview, By experiment and One group
  over the class record, the set-up panel (class link and QR, new classes,
  registered groups and reset) and the projector button.
* `build.py [--config config.json] [--out path]` — inlines everything into
  `docs/index.html` and `docs/instructor.html`. Each page gets only the config
  keys it needs (the class page: endpoint and page token; the instructor page:
  endpoint and `app_url`); the admin token is never inlined. Without a config
  the class page is the offline edition and the instructor page says it needs
  an endpoint.
* `tests/browser_page.py` — Playwright check of the class page over `file://`
  and `http://`; `tests/browser_instructor.py` — the instructor page and
  projector mode against an in-memory copy of the script's rules.

Links: `?class=<code>` stamps the class; `#state=<base64url JSON>` loads a
recorded experiment; `&projector=1` is projector mode (the instructor page's
links carry both).

## The Pricing Laboratory

A second pair of pages in the same build, for the monopoly session: one firm
sets the price. `docs/pricing.html?class=<code>` (students; `&projector=1`
for the projector) and `docs/pricing_instructor.html`. Same look, same group
number and PIN as the Marketplace Laboratory, but a script and Google Sheet
of its own (`backend/Pricing.gs`, see `backend/README.md`), so the Marketplace
record is never touched while an assignment runs on it.

* **Challenge.** Each group is a consulting team running six flights on a
  new route: told the plane's seats, the cost per passenger and the trial
  flights (seats sold and fare), it chooses **how many seats to sell** on
  each flight, and the fare is the highest at which that many people buy,
  on a demand it cannot see (linear, hidden in the script, different per
  class and per route). The slides argue in quantities (MR = MC, and Cournot
  later), so the game does too. Every flight counts, scored against the
  trial flight; live leaderboards on the projector. The instructor opens
  the challenge, closes it and reveals the demand (the profit against the
  seats sold, with every flight on it). There is no second round (demand up
  40% and demand doubled are a class question on the slides).
* **Mocha.** Pricing on the class's own Session 1 bids (`src/mocha_data.js`,
  written by `tools/mocha_data.py` from the auction sheet, amounts only; this
  year's three streams, no earlier year). The tab computes the price by four
  methods and nothing else (there is no price of one's own to try: the user,
  14 November 2026): (1) brute force, every price tried; (2) the mid-point
  rule, half-way between the choke price and the cost, with the highest bid
  counted for the choke price (`midpointPricing` in the core); (3) one
  regression, a straight line fitted to the demand schedule, where MR = MC
  is the mid-point rule again with the line's choke price; (4) a segmented
  regression, two lines split at a price (the best-fitting split to start
  with, and the user can move it). A table of the four on the actual bids
  heads the results in every view. Each method has a view: the demand with
  what the method uses drawn on it (the choke price, the line, the two
  lines) and three short steps (what it starts from, the price that gives,
  the result); the brute-force view charts the profit at each whole-pound
  price with the four prices marked. The best price is a wide ring, so it
  shows around a method's price that lands on it. The
  Bids list ends with a made-up demand that bends (240 buyers: above about
  40 a pound off the price brings 1 more buyer, below it 5 more, with a
  rounded bend; `bendBids` in the core). One regression cuts across the bend
  and earns 87% of the best; the segmented regression follows the demand and
  finds the best, and any split from 32 to 56 gives 99% or more. Two earlier examples did
  not serve: two groups of buyers ("not the point", the user) and an
  exponential demand (one line is already good there unless the tail is
  long, and then the two lines hug the axis and depend on the split). Nothing of the Mocha
  tab is remembered between visits: it always opens on the class's own
  bids with only the bids at the cap left out (a remembered "ignore bids
  above 49" twice made the cap box seem dead). A method's price is charged to the nearest pound, the bids
  being in whole pounds (to the penny, 30.21 would lose everyone who bid
  30). The bids at the most the auction accepted (50) are left out unless
  a box is unticked: a pile sits at the maximum whatever the maximum is, so
  those bids say "at any price", not what the student would pay (the user's
  decision, 14 November 2026); how many bids count is always in view. Also: other bids to ignore, and one price for
  the three streams against a price per stream. No demand can be typed in:
  nothing on these pages answers an exam question.
* **No lab book** (removed 14 November 2026): nothing is pinned or answered
  on these pages, and the only things they send to the script are group
  registrations and flights. Work on an assignment is handed in on Canvas.
  The script still accepts lab-book records, unused.
* `src/pricing_core.js` — the arithmetic and the SVG chart, shared by both
  pages; `src/pricing.js`, `src/pricing.html`, `src/pricing.css` — the class
  page; `src/pricing_instructor.js`, `src/pricing_instructor.html` — the
  instructor page (challenge settings and phases, leaderboard, links and QR).

    python3 tests/gen_cases.py && node tests/check_engine.js
    python3 tests/check_qr.py
    node tests/check_backend.js && node tests/check_pricing_backend.js
    node tests/check_pricing_core.js
    python3 build.py --config config.json
    python3 tests/browser_page.py /tmp/shots
    python3 tests/browser_instructor.py /tmp/shots_instructor
    python3 tests/browser_classes.py
    python3 tests/browser_pricing.py /tmp/shots_pricing

## The Competition Laboratory

A third pair of pages in the same build, for the oligopoly session: two
airlines on one route, competing in seats. `docs/competition.html?class=<code>`
(students; `&projector=1` for the projector) and
`docs/competition_instructor.html`. They use the Pricing Laboratory's script
(version 7 or later), its Google Sheet, its tokens and its instructor
password, and the same group numbers and PINs. Nothing on the pages or in
their addresses names the model: the game is played before the lecture.

* **The game.** Each group runs an airline; one other airline flies the same
  route, and each has one 180-seat plane. Fare = 210 − 0.5 × (the two
  airlines' seats), a passenger costs 30 (the numbers are `CONTEST_GAME` in
  the script, the same as on the slides; they are told to the students, so
  nothing here is hidden). A group sends the seats it will sell and its guess
  of a typical rival's seats (the guess does not count). Its choice plays a
  separate match against **every other group of its class**, and its score
  for a round is its profit averaged over those matches. One round or two:
  the instructor chooses for the class on the instructor page (one unless
  he chooses two, and he can add the second round in the room); the highest
  score, or the highest total over two rounds, wins.
* **The instructor's steps** (each sets a phase in the script). One round:
  open the round; close it; show the results; show the best replies. Two
  rounds: open, close and show round 1; open, close and show round 2; show
  the best replies. Closing a round keeps its choices hidden (so the results
  can wait until after a break): they go to every page only when its results
  are shown, and the guesses only with the best replies. While a round is
  open a group may change its choice (the last one counts) and the pages
  show who has chosen, never what.
* **What the pages show.** Your matches (a signed-in group: each rival, the
  fare, both profits), All matches (a row per team, a column per rival,
  shaded by profit, with the average and the rank), Seats chosen (a dot per
  team, a row per round), Leaderboard (a round, or both), and in the
  debrief Best replies (each team's guess against its choice, with the line
  of best replies) plus two benchmark lines on the dots and each team's best
  reply to what the others chose. The projector page shows the link and a QR
  code until round 1 closes.
* **Files.** `src/competition_core.js` (the arithmetic, the tables and the
  charts), `src/competition.js` (class page and projector),
  `src/competition_instructor.js`, `src/competition.css`. There is no
  calculator on the page: nothing takes a demand or a rival's seats and
  returns a profit or a best reply.

To test:

    node tests/check_competition_core.js      # the arithmetic against numbers worked by hand
    node tests/check_competition_backend.js   # the script's part, in a node vm against fake sheets
    python3 tests/browser_competition.py      # a class of fifteen plays both rounds in a browser

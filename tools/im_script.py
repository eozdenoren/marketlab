"""Writes the Integrated Module script with a market in it.

    python3 tools/im_script.py --market backend/im_example_market.json
        puts the made-up example market into the public template, backend/IM.gs

    python3 tools/im_script.py --market /path/to/im_market.json --config config.json --out backend/IM.local.gs
        writes the private copy to deploy: the class's market and the real tokens (the "im" section of the config)

The class's market is private. This tool refuses to write a market that is not the example into a file of this
repository unless the file's name ends in .local.gs (those are in .gitignore)."""
import json, os, re, sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMPLATE = os.path.join(HERE, "backend", "IM.gs")
BEGIN, END = "/*MARKET-BEGIN*/", "/*MARKET-END*/"


def arg(name, default=None):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


def main():
    market_path = arg("--market"); out = os.path.abspath(arg("--out", TEMPLATE)); cfg_path = arg("--config")
    if not market_path: sys.exit(__doc__)
    market = json.load(open(market_path))
    example = "example" in str(market.get("note", "")).lower()
    if not example and out.startswith(HERE + os.sep) and not out.endswith(".local.gs"):
        sys.exit("refused: only the example market may go into a public file (%s)" % out)
    src = open(TEMPLATE, encoding="utf-8").read()
    a, b = src.index(BEGIN), src.index(END)
    src = src[:a] + BEGIN + "\nvar CLASS_MARKET = " + json.dumps(market, separators=(",", ":")) + ";\n" + src[b:]
    # every rehearsal class (a code containing TEST) works on the made-up example, in every copy
    test = json.load(open(os.path.join(HERE, "backend", "im_example_market.json")))
    assert "example" in str(test.get("note", "")).lower()
    a, b = src.index("/*TEST-MARKET-BEGIN*/"), src.index("/*TEST-MARKET-END*/")
    src = src[:a] + "/*TEST-MARKET-BEGIN*/\nvar TEST_MARKET = " + json.dumps(test, separators=(",", ":")) + ";\n" + src[b:]
    if cfg_path:
        cfg = (json.load(open(cfg_path)).get("im") or {})
        if not cfg.get("token") or not cfg.get("admin_token"): sys.exit('the config needs an "im" section with a token and an admin_token')
        src, n1 = re.subn(r'var TOKEN = "[^"]*";', lambda m: 'var TOKEN = %s;' % json.dumps(cfg["token"]), src, count=1)
        src, n2 = re.subn(r'var ADMIN_TOKEN = "[^"]*";', lambda m: 'var ADMIN_TOKEN = %s;' % json.dumps(cfg["admin_token"]), src, count=1)
        assert n1 == 1 and n2 == 1, "the template's token lines were not found"
    elif out != TEMPLATE:
        sys.exit("a copy other than the template needs --config (its tokens)")
    open(out, "w", encoding="utf-8").write(src)
    print("wrote %s (%.0f KB): %s market, %d passengers, %d teams' waves, %s tokens" %
          (out, len(src) / 1024, "the example" if example else "the class's", market["n"], len(market["lima"]["waves"]), "real" if cfg_path else "placeholder"))


if __name__ == "__main__":
    main()
